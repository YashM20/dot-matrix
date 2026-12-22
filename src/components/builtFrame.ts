/** MEASURE ONLY (#794, option b): the card page's first frame from its HTML (scripts/site/built-frame.ts), once. */
import { createDotBuffer, paletteOf, type DotBuffer } from '../engine/buffer/dotBuffer'
import type { DotStyle, ThemeTokens } from '../engine/types'

export function builtFirst(id: string | undefined, cols: number, rows: number, theme: ThemeTokens): { buf: DotBuffer; text: (string | undefined)[] } | null {
  const el = typeof document !== 'undefined' ? document.getElementById('dot-ff') : null
  if (!el || !id) return null
  el.remove()
  const d = el.dataset
  if (d.card !== id || Number(d.cols) !== cols || Number(d.rows) !== rows) return null
  const bin = atob(el.textContent ?? ''), n = Number(d.n), bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const dx = new Uint16Array(bytes.buffer, 0, n), dy = new Uint16Array(bytes.buffer, 2 * n, n)
  const buf = createDotBuffer(Math.max(16, n))
  let x = 0, y = 0
  for (let i = 0; i < n; i++) {
    x = (x + dx[i]) & 0xffff; y = (y + dy[i]) & 0xffff
    buf.x[i] = x / 16; buf.y[i] = y / 16; buf.r[i] = bytes[4 * n + i] / 64; buf.opacity[i] = bytes[5 * n + i] / 255; buf.tone[i] = bytes[6 * n + i]
  }
  buf.n = n; buf.palette = paletteOf(theme)
  buf.shape = (d.shape || undefined) as DotStyle['shape']; buf.roundness = d.round ? Number(d.round) : undefined; buf.pitch = d.pitch ? Number(d.pitch) : undefined
  return { buf, text: (JSON.parse(d.text ?? '[]') as (string | null)[]).map(s => s ?? undefined) }
}
