import { reserve, type DotBuffer } from '../buffer/dotBuffer'
import { samplerExt } from '../sampler/ext'
import type { DotInstance } from '../types'
import type { Mask } from './masks'

export interface RevealOptions {
  /** 0 = nothing shown, 1 = everything shown. */
  p: number
  mask: Mask
  /** Card grid the mask is evaluated on (dots are mapped to their cell by position). */
  cols: number; rows: number; pitch: number
  /** Width of the bright scan front, in mask units (0 = none). */
  edge?: number
  /** `exit` hides dots in mask order instead of showing them. */
  exit?: boolean
}

/**
 * Buffer-level reveal: applies a mask threshold to already-sampled dots, so it costs ~0.1 ms per
 * card and needs no change to any preset — every card can enter and exit. Dots on the scan front
 * flash to full opacity (keeping their colour, so the accent stays the accent).
 */
export function revealDots(dots: DotInstance[], o: RevealOptions): DotInstance[] {
  if (o.p >= 1 && !o.exit) return dots
  if (o.p <= 0) return o.exit ? dots : []
  const out: DotInstance[] = [], edge = o.edge ?? 0
  for (const d of dots) {
    const col = Math.min(o.cols - 1, Math.max(0, Math.floor(d.x / o.pitch))), row = Math.min(o.rows - 1, Math.max(0, Math.floor(d.y / o.pitch)))
    const m = o.mask(col, row, o.cols, o.rows)
    // enter: shown once the front has passed (m < p). exit: hidden once it has passed.
    const front = o.exit ? m - o.p : o.p - m
    if (o.exit ? m < o.p : m >= o.p) continue
    out.push(edge > 0 && front >= 0 && front < edge ? { ...d, opacity: Math.max(d.opacity, .92) } : d)
  }
  return out
}

/** In-place reveal on a `DotBuffer`, matching `revealDots` without allocating `DotInstance` objects. */
export function revealBuffer(buf: DotBuffer, o: RevealOptions): DotBuffer {
  if (o.p >= 1 && !o.exit) return buf
  if (o.p <= 0) {
    if (!o.exit) { buf.n = 0; buf.baseStart = undefined; buf.dirtyId = undefined }
    return buf
  }
  const { x, y, r, opacity, tone, aspect, join, form } = buf
  const edge = o.edge ?? 0, maxC = o.cols - 1, maxR = o.rows - 1
  let w = 0
  for (let i = 0; i < buf.n; i++) {
    const col = Math.min(maxC, Math.max(0, Math.floor(x[i] / o.pitch)))
    const row = Math.min(maxR, Math.max(0, Math.floor(y[i] / o.pitch)))
    const m = o.mask(col, row, o.cols, o.rows)
    if (o.exit ? m < o.p : m >= o.p) continue
    const front = o.exit ? m - o.p : o.p - m
    const op = edge > 0 && front >= 0 && front < edge ? Math.max(opacity[i], .92) : opacity[i]
    if (w !== i) {
      x[w] = x[i]; y[w] = y[i]; r[w] = r[i]; tone[w] = tone[i]
      if (aspect) aspect[w] = aspect[i]
      if (join) join[w] = join[i]
      if (form) form[w] = form[i]
    }
    opacity[w++] = op
  }
  buf.n = w; buf.baseStart = undefined; buf.dirtyId = undefined
  return buf
}

/**
 * `revealBuffer` on a copy: `out` gets `buf`'s frame through the mask and `buf` stays whole, its dirty token and base
 * index kept. A card that enters on the main thread masks its frame again each reveal frame, so its next frame can
 * sample only what changed against `buf`, or nothing at all when the frame is the same (#794).
 */
export function revealInto(buf: DotBuffer, out: DotBuffer, o: RevealOptions): DotBuffer {
  const n = buf.n
  out.n = 0
  reserve(out, n)
  out.x.set(buf.x.subarray(0, n)); out.y.set(buf.y.subarray(0, n)); out.r.set(buf.r.subarray(0, n))
  out.opacity.set(buf.opacity.subarray(0, n)); out.tone.set(buf.tone.subarray(0, n))
  if (buf.join) {
    if (!out.join) samplerExt.grow?.(out, 0)
    if (out.join) { out.aspect!.set(buf.aspect!.subarray(0, n)); out.join.set(buf.join.subarray(0, n)); out.form!.set(buf.form!.subarray(0, n)) }
  } else out.ext = out.aspect = out.join = out.form = undefined
  out.n = n; out.palette = buf.palette; out.shape = buf.shape; out.roundness = buf.roundness; out.pitch = buf.pitch; out.joints = buf.joints
  out.cols = buf.cols; out.rows = buf.rows; out.style = buf.style
  return revealBuffer(out, o)
}

/**
 * Buffer-level change transition: the old frame's dots give way to the new frame's dots cell by
 * cell in mask order (each cell flips exactly once). Works across any change — data, minute tick,
 * a different preset — with no knowledge of the layers that produced either frame.
 */
export function transitionDots(prev: DotInstance[], next: DotInstance[], o: Omit<RevealOptions, 'exit'>): DotInstance[] {
  if (o.p >= 1) return next
  if (o.p <= 0) return prev
  return [...revealDots(prev, { ...o, exit: true, edge: 0 }), ...revealDots(next, o)]
}
