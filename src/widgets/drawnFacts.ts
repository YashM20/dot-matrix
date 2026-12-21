/**
 * What a card's default frame shows (t = 0, its defaults, a pure draw), read off one draw and sample (#651): the dots
 * lit, the layers and their kinds, the words drawn, whether a layer needs the GPU. `meta.ts` `sampleWidget` adds the
 * authored half (tags, the renderer rule). Its own small module so the sampling worker can read a card's facts without
 * the blurbs: the card page asks the worker for a time-of-day card's facts, so that draw stays off the main thread (#794).
 */
import type { GridConfig, Layer, ThemeTokens } from '../engine/types'
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import { createDotBuffer } from '../engine/buffer/dotBuffer'
import { sampleLayersInto } from '../engine/sampler/gridSampler'
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import { withChrome } from './chrome'
import type { WidgetPreset } from './types'

export interface DrawnFacts {
  dots: number; layerCount: number
  /** Each layer's kind (`text`, `sites`, a generator name, …), first appearance first. */
  layers: string[]
  /** Lowercase words over two letters drawn on the card, first appearance first. */
  words: string[]
  gpu: boolean
}

/** The grid a card's facts are sampled on: its own, at the theme's pitch unless it sets one. */
export const factsGrid = (p: WidgetPreset, theme: ThemeTokens): GridConfig => ({ ...p.grid, pitch: p.grid.pitch ?? theme.gridPx })

/** The default frame at t = 0, as a pure draw (it moves no card state). */
const drawDefault = (p: WidgetPreset, grid: GridConfig): Layer[] => withChrome(p)({ t: 0, frame: 0, data: { ...p.defaults }, grid, pure: true })
/** `drawDefault`, or no layers for a card that cannot draw headless. */
export function defaultFrame(p: WidgetPreset, grid: GridConfig): Layer[] {
  try { return drawDefault(p, grid) } catch { return [] }
}

const layerKind = (l: Layer): string => {
  const f = l.field as typeof l.field & { gpu?: unknown }, from = f.from
  return f.gpu ? 'gpu' : from && 'ir' in from ? 'ir' : f.text ? 'text' : from && 'gen' in from ? from.gen : l.sites ? 'sites' : l.lattice ? 'lattice' : 'field'
}

/** The facts of `layers` with `dots` of them lit. */
export function drawnFacts(layers: readonly Layer[], dots: number): DrawnFacts {
  const words = new Set<string>()
  for (const l of layers) for (const w of (l.field.text ?? '').toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 2) words.add(w)
  return { dots, layerCount: layers.length, layers: [...new Set(layers.map(layerKind))], words: [...words], gpu: hasGPULayers(layers as Layer[]) }
}

/** Dots in `buf` that show (some opacity and some size), as `sampleWidget` counts them. */
export function litIn(buf: DotBuffer): number {
  let n = 0
  for (let i = 0; i < buf.n; i++) if (buf.opacity[i] > 0 && buf.r[i] > 0) n++
  return n
}

/**
 * One card's facts in one go: the draw, then the sample into a buffer (the sampling worker's path). `strict`: a draw
 * that throws throws here too (a card that keeps its state on the main thread refuses the worker), so the page samples
 * it itself instead of showing a card with nothing drawn.
 */
export function factsFor(p: WidgetPreset, theme: ThemeTokens, strict = false): DrawnFacts {
  const grid = factsGrid(p, theme), layers = strict ? drawDefault(p, grid) : defaultFrame(p, grid)
  let dots = 0
  try { dots = litIn(sampleLayersInto(layers, grid, p.style, theme, createDotBuffer(grid.cols * grid.rows))) } catch { /* as sampleWidget: no dots */ }
  return drawnFacts(layers, dots)
}
