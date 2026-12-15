import type { CellBounds, DotStyle, GridConfig, Layer } from '../types'
import { reserve, type DotBuffer } from '../buffer/dotBuffer'
import { samplerExt } from './ext'

/** Frame tokens attached to a `Layer[]` so partial sampling only reuses a matching previous buffer (#750). */
export interface DirtyStamp { from: number; to: number }
const stamps = new WeakMap<Layer[], DirtyStamp>()

/** Tag `layers` with the frame token it diffs against (`from`) and the token to stamp on the output buffer (`to`). */
export function stampDirty(layers: Layer[], from: number, to: number): Layer[] {
  stamps.set(layers, { from, to })
  return layers
}
export const dirtyStamp = (layers: Layer[]): DirtyStamp | undefined => stamps.get(layers)

/**
 * Union of every layer's `dirty` card-cell box clipped to `grid`.
 * - `undefined`: at least one layer gave no hint (must sample the whole grid).
 * - `null`: every layer said `dirty: null` (or the clipped union is empty — nothing changed).
 * - `[c0, r0, c1, r1]`: inclusive card-cell box to re-sample.
 */
export function dirtyWindow(layers: Layer[], grid: GridConfig): CellBounds | null | undefined {
  if (!layers.length) return undefined
  let c0 = grid.cols, r0 = grid.rows, c1 = -1, r1 = -1
  for (let i = 0; i < layers.length; i++) {
    const d = layers[i].dirty
    if (d === undefined) return undefined
    if (d === null) continue
    const a = Math.max(0, Math.floor(d[0])), b = Math.max(0, Math.floor(d[1]))
    const c = Math.min(grid.cols - 1, Math.ceil(d[2])), e = Math.min(grid.rows - 1, Math.ceil(d[3]))
    if (a > c || b > e) continue
    if (a < c0) c0 = a
    if (b < r0) r0 = b
    if (c > c1) c1 = c
    if (e > r1) r1 = e
  }
  return c0 <= c1 && r0 <= r1 ? [c0, r0, c1, r1] : null
}

/** Whether two `DotStyle` objects match on every field. */
export function sameStyle(a: DotStyle | undefined, b: DotStyle): boolean {
  if (!a) return false
  if (a === b) return true
  return (
    a.shape === b.shape &&
    a.sizeMin === b.sizeMin &&
    a.sizeMax === b.sizeMax &&
    a.sizeCurve === b.sizeCurve &&
    a.cornerRoundness === b.cornerRoundness &&
    a.opacityMode === b.opacityMode &&
    a.jitter === b.jitter &&
    a.quantizeSteps === b.quantizeSteps &&
    a.gap === b.gap
  )
}

/** Whether two frame palettes resolve every tone index to the exact same colour string. */
export function samePalette(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Bulk-copy dots `src[from..to)` onto the end of `dst` (including squares channels when present). */
export function copyDotRange(src: DotBuffer, from: number, to: number, dst: DotBuffer): void {
  const count = to - from
  if (count <= 0) return
  const at = dst.n
  reserve(dst, at + count)
  dst.x.set(src.x.subarray(from, to), at)
  dst.y.set(src.y.subarray(from, to), at)
  dst.r.set(src.r.subarray(from, to), at)
  dst.opacity.set(src.opacity.subarray(from, to), at)
  dst.tone.set(src.tone.subarray(from, to), at)
  if (src.join) {
    if (!dst.join) samplerExt.grow?.(dst, 0)
    if (dst.join) {
      dst.aspect!.set(src.aspect!.subarray(from, to), at)
      dst.join.set(src.join.subarray(from, to), at)
      dst.form!.set(src.form!.subarray(from, to), at)
    }
  }
  dst.n = at + count
}

/** Binary search in `buf.y[start..buf.n)` for the first index with `y >= yMin` (base dots are sorted by row). */
export function firstRowAt(buf: DotBuffer, start: number, yMin: number): number {
  let lo = start, hi = buf.n
  const y = buf.y
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (y[mid] < yMin) lo = mid + 1
    else hi = mid
  }
  return lo
}
