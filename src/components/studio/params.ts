/**
 * Layer parameters a binding can drive (E4, #18, editor document v4). A binding's `key` is either a data key (`k`, read
 * by code layers, spec layers and presets as `data.k`) or a layer parameter, written `@<layer id>.<param>`. The `@`
 * keeps the two apart: a data key is an IR identifier, so it never starts with `@`.
 *
 * Only plain numbers that keep the card on its grid are offered: a sites layer's centre, radius, start and sweep, and
 * a text layer's column and row. Positions bind in whole cells (`WHOLE`), so dots and glyph pixels stay on the grid.
 * Bound values reach the compile through the frame's data (`sampleCard` merges them in), so the layer reads them per
 * frame and every path (the canvas, the sample worker, exports) draws the same picture for the same inputs.
 */
import type { Binding, StudioCard, StudioLayer } from './doc'

export const LAYER_PARAMS = { sites: ['cx', 'cy', 'r', 'start', 'sweep'], text: ['col', 'row'] } as const
const WHOLE = new Set(['cx', 'cy', 'col', 'row'])
type Bindable = keyof typeof LAYER_PARAMS

export const paramKey = (layer: string, param: string) => `@${layer}.${param}`
export const isParamKey = (key: string) => key.startsWith('@')
/** The layer and parameter a `@layer.param` key names, or undefined for a data key. */
export function paramOf(key: string): { layer: string; param: string } | undefined {
  if (!isParamKey(key)) return undefined
  const i = key.lastIndexOf('.')
  return i > 1 && i < key.length - 1 ? { layer: key.slice(1, i), param: key.slice(i + 1) } : undefined
}
/** The parameters of a layer a binding may drive (none for other kinds). */
export const paramsOf = (l: StudioLayer): readonly string[] => (l.kind in LAYER_PARAMS ? LAYER_PARAMS[l.kind as Bindable] : [])
/** A source binding drives a value each frame (a slider binding only sets a range). */
export const drives = (b: Binding) => b.kind === 'source' && !!b.source

/** The parameters of `l` that bindings drive, as `[param, key]` pairs; empty when none (the layer then compiles once). */
export function boundParams(card: Pick<StudioCard, 'bindings'>, l: StudioLayer): [string, string][] {
  const ps = paramsOf(l)
  if (!ps.length || !card.bindings?.length) return []
  const out: [string, string][] = []
  for (const b of card.bindings) {
    const at = drives(b) ? paramOf(b.key) : undefined
    if (at && at.layer === l.id && ps.includes(at.param)) out.push([at.param, b.key])
  }
  return out
}
/** `params` with every bound one read from `data` (positions rounded to whole cells); `params` itself when none is set. */
export function paramsAt<T extends object>(params: T, bound: [string, string][], data: Readonly<Record<string, unknown>>): T {
  let out: T | undefined
  for (const [p, key] of bound) {
    const v = data[key]
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    ;(out ??= { ...params } as T)[p as keyof T] = (WHOLE.has(p) ? Math.round(v) : v) as T[keyof T]
  }
  return out ?? params
}
