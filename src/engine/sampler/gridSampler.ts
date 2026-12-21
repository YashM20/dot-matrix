/**
 * The grid sampler: Field → cells → dots. One frame's layers are composited per cell (the brightest layer wins and
 * decides the colour), lattice groups and explicit sites first, then the card cells they leave uncovered. The parts:
 * tone.ts (colour by value), cells.ts (cell geometry, windows), composite.ts (the composite, tones, the palette),
 * emit.ts (one dot into the sink), sites.ts (the site table) and steps.ts (the passes in row bands).
 */
import type { DotInstance, DotStyle, Field, GridConfig, Layer, ThemeTokens } from '../types'
import { keepDots, keepInto, repeatDots, repeatInto } from './repeat'
import { copyDotRange, dirtyStamp, dirtyWindow, samePalette, sameStyle } from './dirty'
import { acquireDotBuffer, type DotBuffer } from '../buffer/dotBuffer'
import { colorFor, type ColorFor } from './tone'
import { safe, cellU, step, withCell, shown, type Window } from './cells'
import { type Sink, sinkOf, NO_JOIN, NO_FORM, emit } from './emit'
import { scratch, type Inks, framePalette } from './composite'
import { sampleSteps } from './steps'

export { colorFor, toneColor, type ColorFor } from './tone'
export { cellU, factors, latticeGrid } from './cells'

export function sampleField(field: Field, grid: GridConfig, style: DotStyle, theme: ThemeTokens, colorForFn: ColorFor = colorFor): DotInstance[] {
  const pitch = grid.pitch ?? theme.gridPx, out = sinkOf([], null, [], style, pitch), f = withCell(field, step(grid.cols), step(grid.rows))
  for (let row = 0; row < grid.rows; row++) for (let col = 0; col < grid.cols; col++) {
    const value = safe(f(cellU(col, grid.cols), cellU(row, grid.rows)))
    out.fixed = colorForFn(value, theme)
    emit(out, shown(value, style), 0, (col + .5) * pitch, (row + .5) * pitch, row * grid.cols + col, style)
  }
  return out.dots!
}

/**
 * Sample several layers onto one grid. Per cell the layer with the highest value wins
 * and decides the colour; later layers win ties so an accent layer can sit on top of a track.
 * Layers with a `lattice` are sampled first on their own coarser lattice (bigger dots); card
 * cells under a lit lattice dot are left empty so the two pitches never overlap.
 */
export function sampleLayers(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens): DotInstance[] {
  // a card frame that did not change (repeat.ts): the dots it drew last time
  const again = repeatDots(layers, grid, style, theme)
  if (again) return again
  const { palette, inks } = framePalette(theme, layers), out = sinkOf([], null, palette, style, grid.pitch ?? theme.gridPx)
  scratch.enter()
  try { sampleLayersOnce(out, layers, grid, style, theme, inks) } finally { scratch.leave() }
  keepDots(layers, grid, style, theme, out.dots!)
  return out.dots!
}

/**
 * `sampleLayers` into a struct-of-arrays `DotBuffer` (reset, grown as needed; a pooled one when omitted):
 * the same dots in the same order, with no object per dot. `toDots(buf)` gives the `DotInstance[]` back
 * (float32-rounded). Shape, roundness and palette are stamped from `style` / `theme`.
 * When `prev` (a compatible previous frame's buffer) is given and every layer supplies `Layer.dirty`, only the dirty
 * card-cell window is re-sampled and base dots outside it are copied straight from `prev` (#750).
 */
export function sampleLayersInto(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, buf: DotBuffer = acquireDotBuffer(grid.cols * grid.rows), prev?: DotBuffer): DotBuffer {
  const { palette, inks } = framePalette(theme, layers), pitch = grid.pitch ?? theme.gridPx, st = dirtyStamp(layers)
  buf.n = 0; buf.palette = palette; buf.shape = style.shape; buf.roundness = style.cornerRoundness; buf.pitch = pitch; buf.joints = undefined
  buf.cols = grid.cols; buf.rows = grid.rows; buf.baseStart = undefined; buf.dirtyId = undefined; buf.style = { ...style }
  // a buffer that carried squares channels before: back to "plain dot, frame style" for every slot
  if (buf.join) { buf.join.fill(NO_JOIN); buf.form!.fill(NO_FORM); buf.aspect!.fill(0) }
  if (repeatInto(layers, grid, style, theme, buf)) { buf.dirtyId = st?.to; return buf }
  let partial: { prev: DotBuffer; dwin: Window } | undefined
  if (
    prev && prev !== buf && prev.baseStart !== undefined && !style.jitter && !prev.join &&
    prev.cols === grid.cols && prev.rows === grid.rows && prev.pitch === pitch &&
    sameStyle(prev.style, style) &&
    samePalette(prev.palette, palette) && (!st || prev.dirtyId === st.from)
  ) {
    const dwin = dirtyWindow(layers, grid)
    if (dwin === null) {
      copyDotRange(prev, 0, prev.n, buf)
      buf.baseStart = prev.baseStart; buf.dirtyId = st?.to
      keepInto(layers, grid, style, theme, buf)
      return buf
    }
    if (dwin && (dwin[2] - dwin[0] + 1) * (dwin[3] - dwin[1] + 1) < grid.cols * grid.rows * 0.65) partial = { prev, dwin }
  }
  scratch.enter()
  try { sampleLayersOnce(sinkOf(null, buf, buf.palette, style, pitch), layers, grid, style, theme, inks, partial) } finally { scratch.leave() }
  buf.dirtyId = st?.to
  keepInto(layers, grid, style, theme, buf)
  return buf
}

/**
 * `sampleLayersInto` in row bands (#794): each `step(rows)` samples about `rows` more rows and is true while rows
 * remain. When it returns false, `buf` holds the frame `sampleLayersInto(layers, grid, style, theme, buf)` gives, dot
 * for dot (and the frame is kept for `repeatInto`, as there). Steps may run in separate tasks: the stepper keeps its
 * own covered-cell mask, so other frames may be sampled in between, but `buf` and the fields `layers` read must stay
 * as they are until it is done.
 */
export function sampleLayersSteps(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, buf: DotBuffer): (rows: number) => boolean {
  const { palette, inks } = framePalette(theme, layers), pitch = grid.pitch ?? theme.gridPx, st = dirtyStamp(layers)
  buf.n = 0; buf.palette = palette; buf.shape = style.shape; buf.roundness = style.cornerRoundness; buf.pitch = pitch; buf.joints = undefined
  buf.cols = grid.cols; buf.rows = grid.rows; buf.baseStart = undefined; buf.dirtyId = undefined; buf.style = { ...style }
  if (buf.join) { buf.join.fill(NO_JOIN); buf.form!.fill(NO_FORM); buf.aspect!.fill(0) }
  if (repeatInto(layers, grid, style, theme, buf)) { buf.dirtyId = st?.to; return () => false }
  let step: ((rows: number) => boolean) | null = sampleSteps(sinkOf(null, buf, palette, style, pitch), layers, grid, style, theme, inks, undefined, true)
  return rows => {
    if (!step) return false
    scratch.enter()
    try { if (step(rows)) return true } finally { scratch.leave() }
    step = null; buf.dirtyId = st?.to
    keepInto(layers, grid, style, theme, buf)
    return false
  }
}

function sampleLayersOnce(dots: Sink, layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, inks: Inks, partial?: { prev: DotBuffer; dwin: Window }): void {
  const step = sampleSteps(dots, layers, grid, style, theme, inks, partial, false)
  while (step(Infinity));
}
