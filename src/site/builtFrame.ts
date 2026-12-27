/**
 * A card page's first frame, shipped in its HTML (#794, the `builtframe` flag, off by default). Most of a live card's
 * first frame on a cold page is V8 compiling the sampler and the card's own fields the first time they run (#884).
 * On a fresh card page the master clock starts at 0, so the card's first live frame is its frame at t = 0, which the
 * build can sample once: `scripts/site/built-frame.ts` writes those dots into the page, and the card draws them
 * instead of sampling (src/components/useLiveFrames.ts). The card still builds its layers for that frame, so its state,
 * its text and its GPU test are what they always were; only the sampling is skipped.
 *
 * The frame goes in a `<script type="application/octet-stream">` (never run): the dots' x, y, r and opacity as float32
 * planes, each split into its four byte planes so the page's compression finds the runs, then the tone bytes, base64.
 * The page draws it only for the card, grid, style, data and layer text it was sampled for (`frameKey`), once: the
 * text is where a card shows what the build can't see, such as a saved best score.
 * Plain module: the build, the page and Node checks (scripts/verify/built-frame.ts) share it.
 */
import { createDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import type { DotStyle, GridConfig } from '../engine/types'

/** The element a card page carries its card's first frame in. */
export const BUILT_FRAME_ID = 'dot-ff'

/** A short hash (FNV-1a, 32 bits) of the frame's layer text, each layer's `field.text` in order. */
function textHash(text: readonly (string | undefined)[]): string {
  let h = 0x811c9dc5
  const s = JSON.stringify(text)
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** What a frame was sampled for: the grid and pitch, the style's plain fields, the data (keys sorted) and the layer text. */
export function frameKey(grid: GridConfig, pitch: number, style: DotStyle, data: Record<string, number>, text: readonly (string | undefined)[]): string {
  const { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap } = style
  const d = Object.keys(data).sort().map(k => [k, data[k]])
  return JSON.stringify([grid.cols, grid.rows, pitch, shape, sizeMin, sizeMax, cornerRoundness ?? null, opacityMode ?? null, jitter ?? null, quantizeSteps ?? null, gap ?? null, d, textHash(text)])
}

const PLANES = 4

/** A frame's dots as base64: four float32 planes split into byte planes, then the tones. */
export function encodeFrame(buf: DotBuffer): string {
  const n = buf.n, out = new Uint8Array((4 * PLANES + 1) * n)
  ;[buf.x, buf.y, buf.r, buf.opacity].forEach((plane, p) => {
    const b = new Uint8Array(plane.buffer, plane.byteOffset, 4 * n)
    for (let k = 0; k < 4; k++) for (let i = 0, o = (4 * p + k) * n; i < n; i++) out[o + i] = b[4 * i + k]
  })
  out.set(buf.tone.subarray(0, n), 4 * PLANES * n)
  let s = ''
  for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000))
  return btoa(s)
}

/** The dots of `encodeFrame`'s output (`n` of them) in a new buffer; null when the data is not `n` dots long. */
export function decodeFrame(b64: string, n: number): DotBuffer | null {
  let s: string
  try { s = atob(b64) } catch { return null }
  if (!(n > 0) || s.length !== (4 * PLANES + 1) * n) return null
  const buf = createDotBuffer(n)
  ;[buf.x, buf.y, buf.r, buf.opacity].forEach((plane, p) => {
    const b = new Uint8Array(plane.buffer, plane.byteOffset, 4 * n)
    for (let k = 0; k < 4; k++) for (let i = 0, o = (4 * p + k) * n; i < n; i++) b[4 * i + k] = s.charCodeAt(o + i)
  })
  for (let i = 0, o = 4 * PLANES * n; i < n; i++) buf.tone[i] = s.charCodeAt(o + i)
  buf.n = n
  return buf
}

/**
 * The page's built frame of card `id` if it was sampled for `key`, else null. Read once: the element goes either way,
 * so a later card (or the next page) never draws it. The caller sets what the sampler would (palette, shape, pitch).
 */
export function takeBuiltFrame(id: string | undefined, key: string): DotBuffer | null {
  const el = typeof document !== 'undefined' ? document.getElementById(BUILT_FRAME_ID) : null
  if (!el) return null
  el.remove()
  const d = el.dataset
  return id && d.card === id && d.key === key ? decodeFrame(el.textContent ?? '', Number(d.n)) : null
}
