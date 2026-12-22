/**
 * A card's first frame in the sample worker, primed (#794, the `workerfirst` flag). Most of a card's cold first sample
 * is V8 compiling the sampler and the card's own fields the first time they run (#884). A card page asks the worker to
 * load its card's board as the page opens (`client.ts` `primeWorker`); the worker then samples one pure frame of the
 * card here, while the main thread is still loading the page, so the card's first real request runs code that is
 * already compiled. Pure (`pureDraw`): a card with state of its own draws it as it stands and changes nothing, so the
 * frames after it are the frames the card would draw without it.
 *
 * Plain module: Node checks it (scripts/verify/worker-first.ts), where there is no `OffscreenCanvas` to draw on.
 */
import { createDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import { sampleLayersInto } from '../engine/sampler/gridSampler'
import { renderCanvasBuffer } from '../engine/renderer/canvasBuffer'
import { dot480 } from '../engine/theme/tokens'
import { withChrome } from '../widgets/chrome'
import { registeredPreset } from '../widgets/registry'

/** Sample one pure frame of preset `id` at t = 0 on its own grid, style and data; null for a card this worker lacks. Never throws. */
export function primeFrame(id: string): DotBuffer | null {
  const p = registeredPreset(id)
  if (!p) return null
  try {
    const layers = withChrome(p)({ t: 0, frame: 0, data: { ...(p.defaults ?? {}) }, grid: p.grid, pure: true })
    const buf = createDotBuffer(p.grid.cols * p.grid.rows)
    sampleLayersInto(layers, p.grid, p.style, dot480, buf)
    return buf
  } catch {
    // a card that can't draw its pure frame here still answers its real requests (or fails them, as before)
    return null
  }
}

/** Sample card `id` once and, where there is an `OffscreenCanvas`, draw it on a small one: warm sampler, field and renderer code. */
export function primeCard(id: string): void {
  const buf = primeFrame(id)
  if (!buf || typeof OffscreenCanvas === 'undefined') return
  try {
    const ctx = new OffscreenCanvas(64, 64).getContext('2d')
    if (ctx) renderCanvasBuffer(ctx, buf)
  } catch { /* a warm-up only */ }
}
