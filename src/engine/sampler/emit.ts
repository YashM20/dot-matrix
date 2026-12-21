/** Where the sampler's dots go (gridSampler.ts): the sink (a `DotInstance[]` or a `DotBuffer`), one dot's size, jitter and squares channels, and a composite's join / form pass. */
import type { DotInstance, DotStyle, JointGeom, Layer } from '../types'
import { mulberry32 } from './jitter'
import { coverExponent, squareLike } from './cover'
import { easedRoundness } from '../renderer/shapePath'
import { samplerExt, type JoinFrame } from './ext'
import { pushDot, type DotBuffer } from '../buffer/dotBuffer'

/**
 * Where emitted dots go: a `DotInstance[]` (the classic API) or a struct-of-arrays `DotBuffer`.
 * One object shape for both (a branch, not a virtual call, keeps `emit` monomorphic). `tone` is a
 * `TONE` index; the array path resolves it through `palette`, or uses `fixed` when set.
 */
export interface Sink {
  dots: DotInstance[] | null; buf: DotBuffer | null; palette: readonly string[]; fixed: string | undefined; shape: DotStyle['shape']; roundness: number | undefined
  /** Card pitch (px) and whether the style is square-like (the `{grid.gap}` clamp); the frame's joint table once a join pass ran. */
  pitch: number; square: boolean; joints: JointGeom[] | null
}
export const sinkOf = (dots: DotInstance[] | null, buf: DotBuffer | null, palette: readonly string[], style: DotStyle, pitch: number): Sink =>
  ({ dots, buf, palette, fixed: undefined, shape: style.shape, roundness: style.cornerRoundness, pitch, square: squareLike(coverExponent(style.shape, style.cornerRoundness)), joints: null })
/** Packed join of a plain dot, and the form code of a dot drawn with the frame style (`DotBuffer.join` / `.form`). */
export const NO_JOIN = 0xFFFF, NO_FORM = 15

/**
 * One dot. `scale` = the lattice factor (kx on a rect lattice); `ky` > 0 makes it a rect cell (squares Q2): its half
 * height and `aspect` come from the squares hook (`samplerExt.rect`); `axis` 'x' / 'y' (a bar / line) is solid.
 * `value` is the shown one (`shown`): every caller has it already, for its visibility test.
 */
export function emit(out: Sink, value: number, tone: number, x: number, y: number, seed: number, style: DotStyle, scale = 1, join = NO_JOIN, form = NO_FORM, ky = 0, axis?: 'x' | 'y'): void {
  const eased = style.sizeCurve ? style.sizeCurve(value) : value
  let jx = x, jy = y
  // same arithmetic as `applyJitter`, without the tuple
  if (style.jitter) { const amount = style.jitter * scale, random = mulberry32(seed); jx = x + (random() - .5) * amount; jy = y + (random() - .5) * amount }
  let r = (style.sizeMin + (style.sizeMax - style.sizeMin) * eased) * scale, aspect = 1
  const opacity = style.opacityMode === 'constant' || axis ? 1 : value, f = form & 15, sq = style.gap !== undefined && (f === NO_FORM ? out.square : f >= 4)
  // {grid.gap}: a square-like dot keeps gap·P of grout to its neighbour (roundness step ≥ 4 ⇔ n ≥ 8)
  if (sq) r = Math.min(r, (1 - style.gap!) * scale * out.pitch / 2)
  // rect cells, and form dots (a shapeOf dot keeps the style's ink): the squares hook
  if ((ky || form !== NO_FORM) && samplerExt.rect) [r, aspect] = samplerExt.rect(r, scale, ky, axis, sq ? style.gap! : 0, out.pitch, form, out)
  // squares channels (only once `installSquares()` has run): the join / form / aspect hooks write them
  const ext = join !== NO_JOIN || form !== NO_FORM || aspect !== 1
  if (out.buf) {
    pushDot(out.buf, jx, jy, r, opacity, tone)
    if (ext) samplerExt.push?.(out.buf, out.buf.n - 1, join, form, aspect)
    return
  }
  // a squircle dot bigger than a pitch eases toward a circle (`easedRoundness`)
  const roundness = out.shape === 'squircle' && out.roundness && r > out.pitch && join === NO_JOIN ? easedRoundness(out.roundness, r, out.pitch) : out.roundness
  const d: DotInstance = { x: jx, y: jy, r, opacity, color: out.fixed ?? out.palette[tone], shape: out.shape, roundness }
  if (ext) samplerExt.stamp?.(d, join, form, out.joints, aspect)
  out.dots!.push(d)
}
/** The frame's joint table (created by the first join pass; a buffer frame keeps it on the buffer). */
const jointsOf = (out: Sink): JointGeom[] => (out.joints ??= out.buf ? (out.buf.joints = []) : [])
/** The join / form pass for one composite (`samplerExt.join`, installed by src/engine/squares), or null: no join or form layer, or not installed. */
export function joinPass(out: Sink, layers: Layer[], best: Float32Array, owner: Uint32Array, win: [number, number, number, number], us: Float64Array, vs: Float64Array,
  covered: Uint8Array | null, style: DotStyle, h: number, ox: number, oy: number, hy = h): JoinFrame | null {
  const pass = samplerExt.join
  return pass && layers.some(l => l.join || l.shapeOf || l.rotation || l.motif) ? pass({ layers, best, owner, win, us, vs, covered, style, h, hy, ox, oy, joints: jointsOf(out) }) : null
}
