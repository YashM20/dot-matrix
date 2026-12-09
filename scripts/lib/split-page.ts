/**
 * Browser side of the split fill checks (#434), bundled into scripts/lib/squares-page.ts: the split against one fill
 * per group in this browser's pixels, and where a difference comes from.
 */
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { renderCanvasBuffer } from '../../src/engine/renderer/canvasBuffer'
import { SPLIT_CHUNK } from '../../src/engine/renderer/canvasSplit'
import { dot480 as theme } from '../../src/engine/theme/tokens'
import { tokensOf } from '../../src/site/theme/tokens'
import { widgetById, withChrome } from '../../src/widgets'

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  return { c, ctx: c.getContext('2d', { willReadFrequently: true })! }
}
const size = (id: string) => { const p = widgetById(id)!, pitch = p.grid.pitch ?? theme.gridPx; return { p, w: p.grid.cols * pitch, h: p.grid.rows * pitch } }

/**
 * Card `id` at each time in `ts`, at canvas `scale`, drawn with the split and with one fill per group on two canvases;
 * pixels that differ (any channel), the largest step, and the fills each way. `scheme`: the site's default accent in
 * the dark theme (`dot480`, its surface under the card) or the light one (`light_signal`). `inset`: the card stays dark
 * on a light page (`inset: 'dark'`, src/site/theme/polarity.ts), so its light row is never on screen.
 */
export function split(id: string, ts: number[], scale: number, scheme: 'dark' | 'light' = 'dark') {
  const { p, w, h } = size(id), W = Math.round(w * scale), H = Math.round(h * scale), A = canvas(W, H), B = canvas(W, H)
  const tk = scheme === 'light' ? tokensOf('light', 'signal') : theme
  let changed = 0, max = 0, one = 0, cut = 0, over3 = 0
  for (const t of ts) {
    const buf = sampleLayersInto(withChrome(p)({ t, data: { ...p.defaults } }), p.grid, p.style, tk)
    for (const S of [A, B]) { S.ctx.setTransform(1, 0, 0, 1, 0, 0); S.ctx.fillStyle = tk.surface; S.ctx.fillRect(0, 0, W, H); S.ctx.setTransform(scale, 0, 0, scale, 0, 0) }
    one += renderCanvasBuffer(A.ctx, buf, undefined, 0); cut += renderCanvasBuffer(B.ctx, buf, undefined, SPLIT_CHUNK)
    const a = A.ctx.getImageData(0, 0, W, H).data, b = B.ctx.getImageData(0, 0, W, H).data
    for (let i = 0; i < a.length; i += 4) {
      const m = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]))
      if (m) { changed++; if (m > max) max = m; if (m > 3) over3++ }
    }
  }
  return { id, scale, scheme, inset: p.inset === 'dark', changed, over3, max, one, cut }
}

/**
 * Where a split's pixels differ (diagnostics): each group that split, its one path and its split paths drawn in white at
 * alpha 1 on a clear canvas (coverage only). Per group: pixels two split paths both reach (as Chrome draws them), and
 * the coverage steps between the one path and the split paths, at pixels one split path reaches and at shared ones.
 */
export function why(id: string, t: number, scale: number, chunk = SPLIT_CHUNK) {
  const { p, w, h } = size(id), W = Math.round(w * scale), H = Math.round(h * scale), S = canvas(W, H)
  const buf = sampleLayersInto(withChrome(p)({ t, data: { ...p.defaults } }), p.grid, p.style, theme)
  type Fill = { key: string; path: Path2D }
  const record = (split: number) => {
    const fills: Fill[] = [], rec = { globalAlpha: 1, fillStyle: '' as string | CanvasGradient | CanvasPattern, fill(path: Path2D) { fills.push({ key: `${String(rec.fillStyle)}|${rec.globalAlpha}`, path }) }, getTransform: () => new DOMMatrix([scale, 0, 0, scale, 0, 0]) }
    renderCanvasBuffer(rec as never, buf, undefined, split)
    return fills
  }
  const draw = (paths: Path2D[]) => {
    S.ctx.setTransform(1, 0, 0, 1, 0, 0); S.ctx.clearRect(0, 0, W, H); S.ctx.setTransform(scale, 0, 0, scale, 0, 0); S.ctx.fillStyle = '#fff'
    for (const q of paths) S.ctx.fill(q)
    return S.ctx.getImageData(0, 0, W, H).data
  }
  const ones = record(0), cuts = record(chunk), out: Record<string, unknown>[] = []
  for (const o of ones) {
    const parts = cuts.filter(c => c.key === o.key).map(c => c.path)
    if (parts.length < 2) continue
    const reach = new Uint8Array(W * H)
    for (const q of parts) { const a = draw([q]); for (let i = 0; i < reach.length; i++) if (a[i * 4 + 3]) reach[i]++ }
    const a = draw([o.path]), b = draw(parts)
    let shared = 0, diffOne = 0, diffShared = 0, diffNone = 0, max = 0
    const at: string[] = []
    for (let i = 0; i < reach.length; i++) {
      if (reach[i] > 1) shared++
      const d = Math.abs(a[i * 4 + 3] - b[i * 4 + 3])
      if (!d) continue
      max = Math.max(max, d)
      if (reach[i] > 1) diffShared++; else if (reach[i] === 1) diffOne++; else diffNone++
      if (at.length < 6) at.push(`${i % W},${Math.floor(i / W)}:${a[i * 4 + 3]}/${b[i * 4 + 3]}`)
    }
    out.push({ key: o.key, paths: parts.length, shared, diffOne, diffShared, diffNone, max, at: at.join(' ') })
  }
  return { id, t, scale, chunk, groups: out }
}
