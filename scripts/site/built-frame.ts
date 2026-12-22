/**
 * MEASURE ONLY (#794, option b): a card page carries its card's first live frame (t = 0) in its HTML, for the four
 * pages perf-ab times. Planes: x and y in 1/16 px as u16 deltas, r in 1/64 px (u8), opacity (u8), tone (u8), base64.
 */
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import { withChrome } from '../../src/widgets/chrome'
import type { WidgetPreset } from '../../src/widgets/types'

const CARDS = new Set(['home-clock', 'light-torch', 'level-03', 'fr-flame'])

export function builtFrameHead(p: WidgetPreset): string | null {
  if (!CARDS.has(p.id) || p.narrow) return null
  const layers = withChrome(p)({ t: 0, frame: 0, data: { ...(p.defaults ?? {}) }, grid: p.grid })
  const buf = sampleLayersInto(layers, p.grid, p.style, dot480), n = buf.n
  const bytes = new Uint8Array(7 * n), dx = new Uint16Array(bytes.buffer, 0, n), dy = new Uint16Array(bytes.buffer, 2 * n, n)
  let px = 0, py = 0
  for (let i = 0; i < n; i++) {
    const x = Math.round(buf.x[i] * 16), y = Math.round(buf.y[i] * 16)
    dx[i] = (x - px) & 0xffff; dy[i] = (y - py) & 0xffff; px = x; py = y
    bytes[4 * n + i] = Math.min(255, Math.round(buf.r[i] * 64)); bytes[5 * n + i] = Math.round(buf.opacity[i] * 255); bytes[6 * n + i] = buf.tone[i]
  }
  const text = JSON.stringify(layers.map(l => l.field.text ?? null)).replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;')
  return `<script type="application/octet-stream" id="dot-ff" data-card="${p.id}" data-n="${n}" data-cols="${p.grid.cols}" data-rows="${p.grid.rows}" data-shape="${buf.shape ?? ''}" data-round="${buf.roundness ?? ''}" data-pitch="${buf.pitch ?? ''}" data-text='${text}'>${Buffer.from(bytes).toString('base64')}</script>`
}
