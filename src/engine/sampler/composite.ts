/** The max-value composite of a layer group over a cell window (gridSampler.ts), its reused scratch arrays, and a cell's tone and the frame palette with layer inks. */
import type { GridConfig, Layer, ThemeTokens } from '../types'
import { paletteOf, toneIndex } from '../buffer/dotBuffer'
import { safe, step, withCell, type Window, windowOf, centres } from './cells'

/**
 * Zeroed per-call buffers. The outermost `sampleLayers` call reuses one set (each composite is
 * consumed before the next starts), so a board mount doesn't allocate ~200 KB of typed arrays per
 * card; a nested call (a field that samples) gets fresh arrays.
 */
export const scratch = (() => {
  let depth = 0, best = new Float32Array(0), owner = new Uint32Array(0), covered = new Uint8Array(0)
  return {
    enter() { depth++ }, leave() { depth-- }, top: () => depth === 1,
    best(n: number) { if (depth !== 1) return new Float32Array(n); if (best.length < n) best = new Float32Array(n); const a = best.subarray(0, n); a.fill(0); return a },
    owner(n: number) { if (depth !== 1) return new Uint32Array(n); if (owner.length < n) owner = new Uint32Array(n); const a = owner.subarray(0, n); a.fill(0); return a },
    covered(n: number) { if (depth !== 1) return new Uint8Array(n); if (covered.length < n) covered = new Uint8Array(n); const a = covered.subarray(0, n); a.fill(0); return a },
  }
})()

/**
 * Max-value composite of `layers` over a grid, in layer order (later layers win ties).
 * Layers whose field carries `bounds` only visit those cells. The result covers `win` only
 * (index `(r - win[1]) * width + (c - win[0])`); every cell outside it is 0. `owner` holds the
 * winning layer's index + 1 (0 = no layer lit the cell); `toneOf` reads its tone.
 */
export function composite(layers: Layer[], grid: GridConfig, win: Window = [0, 0, grid.cols - 1, grid.rows - 1]): { best: Float32Array; owner: Uint32Array } {
  const { cols, rows } = grid, [wc0, wr0, wc1, wr1] = win, width = Math.max(0, wc1 - wc0 + 1), n = width * Math.max(0, wr1 - wr0 + 1)
  const best = scratch.best(n), owner = scratch.owner(n), us = centres(cols), vs = centres(rows)
  for (let l = 0; l < layers.length; l++) {
    const g = layers[l].field, f = withCell(g, step(cols), step(rows)), [lc0, lr0, lc1, lr1] = windowOf(g, cols, rows), cells = g.cells
    const c0 = Math.max(wc0, lc0), r0 = Math.max(wr0, lr0), c1 = Math.min(wc1, lc1), r1 = Math.min(wr1, lr1)
    if (c0 > c1 || r0 > r1) continue
    // Per cell, a number in (0, 1] is its own `safe(x)`: no call for the common case. A card's first frame runs these
    // loops before the engine has optimized them, where each call costs (#794). Only a positive value is written, so a
    // value `safe` takes to 0 (not a number, NaN, 0 or less) is skipped at once; above 1 it still goes through `safe`
    // a raster on this very grid (`Field.cells`): read its cells, the values the field would return
    if (cells && cells.cols === cols && cells.rows === rows) {
      const D = cells.data, M = cells.mask
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const k = r * cols + c, x = M && M[k] < 0 ? 0 : D[k]
        if (!(typeof x === 'number' && x > 0)) continue
        const value = x <= 1 ? x : safe(x), i = (r - wr0) * width + (c - wc0)
        if (value > 0 && value >= best[i]) { best[i] = value; owner[i] = l + 1 }
      }
      continue
    }
    // a field that fills a whole row at once (`Field.evalRow`, the IR's row evaluator): same values, one call per row
    const R = !g.footprint && g.evalRow, out = R && new Float64Array(Math.max(0, c1 - c0 + 1))
    for (let r = r0; r <= r1; r++) {
      if (R) R(us, c0, c1, vs[r], out as Float64Array)
      const v = vs[r]
      for (let c = c0; c <= c1; c++) {
        const x = R ? (out as Float64Array)[c - c0] : f(us[c], v)
        if (!(typeof x === 'number' && x > 0)) continue
        const value = x <= 1 ? x : safe(x), i = (r - wr0) * width + (c - wc0)
        if (value > 0 && value >= best[i]) { best[i] = value; owner[i] = l + 1 }
      }
    }
  }
  return { best, owner }
}
/** Where each inked layer's colours start in the frame palette (`Layer.inks`), or null on a frame without inks. */
export type Inks = Map<Layer, number> | null
/** Palette index of the cell's dot: the winning layer's ink when it has one, else its tone (`toneIndex`). */
export function toneAt(layers: Layer[], owner: number, value: number, u: number, v: number, inks: Inks, ci: number, cols: number, rows: number): number {
  if (!owner) return toneIndex(undefined, value)
  const l = layers[owner - 1], cells = l.field.cells, hit = !!(cells && cells.cols === cols && cells.rows === rows)
  const at = inks ? inks.get(l) : undefined
  if (at !== undefined) {
    const k = hit && cells!.inks ? cells!.inks[ci] : l.inkOf!(value, u, v)
    if (k >= 0 && k < l.inks!.length && at + k < 256) return at + k
  }
  if (hit && cells!.tones) { const ct = cells!.tones[ci]; return ct >= 0 ? ct : toneIndex(undefined, value) }
  return toneIndex(l.toneOf ? l.toneOf(value, u, v) : l.tone, value)
}
/** Each frame palette made for a theme, by the ink lists it appends (a card hands back the same lists every frame). */
const inkPalettes = new WeakMap<readonly string[], { lists: (readonly string[])[]; palette: readonly string[] }[]>()
/**
 * The frame's palette and ink offsets: the theme's tones (`paletteOf`), then the colours of each inked layer in layer
 * order (layers sharing one `inks` array share its entries). Without inked layers: the theme's palette and no offsets.
 */
export function framePalette(theme: ThemeTokens, layers: Layer[]): { palette: readonly string[]; inks: Inks } {
  const base = paletteOf(theme)
  let inks: Inks = null, lists: (readonly string[])[] | undefined
  for (const l of layers) {
    if (!l.inks || !l.inkOf) continue
    inks ??= new Map(); lists ??= []
    let i = lists.indexOf(l.inks)
    if (i < 0) { i = lists.length; lists.push(l.inks) }
    let at = base.length
    for (let k = 0; k < i; k++) at += lists[k].length
    inks.set(l, at)
  }
  if (!lists) return { palette: base, inks }
  const made = inkPalettes.get(base) ?? []
  let hit = made.find(m => m.lists.length === lists!.length && m.lists.every((x, i) => x === lists![i]))
  if (!hit) { hit = { lists, palette: [...base, ...lists.flat()] }; made.push(hit); if (made.length > 8) made.shift(); inkPalettes.set(base, made) }
  return { palette: hit.palette, inks }
}
