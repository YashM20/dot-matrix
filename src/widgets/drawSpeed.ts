/**
 * This device's Canvas draw speed (#794): a short Path2D squircle probe (~0.6 ms at 1x, ~2.5 ms at 4x a read; no
 * OffscreenCanvas flush), read up to three times a session, read by the strip-banded first draws (`../components/bandsLoader.ts`) and by warm-ups that only
 * pay off on a slow device. Kept apart from both, so a widget can ask without importing component code.
 */
import { addDotShape } from '../engine/renderer/canvasRenderer'

/** Minimum measured Path2D squircle speed (ms per 1,000 dots) to ever band (1x CI ~0.6-1.0, 4x ~2.0-4.0). */
export const MIN_SLOW_MS_PER_1K = 1.5

/**
 * Reads the probe takes at most, and the gap (ms) between two that a later ask adds. One read is 2 to 3 ms at 4x, and
 * on CI it came in fast in about one 4x load in four: pond-maple then drew in one 100 to 150 ms task and
 * pond-waterfall skipped its warm-up (#794). The probe keeps its slowest read, takes two before it trusts a fast one,
 * and stops at the first slow one.
 */
const READS = 3, READ_GAP_MS = 4
let cachedMsPer1k: number | null = null, reads = 0, lastRead = -Infinity, fastOnce: boolean | null = null

/** One read of the main-thread Path2D squircle build cost (ms per 1,000 dots), without flushing Skia. */
function measureDrawMsPer1k(): number {
  if (typeof OffscreenCanvas === 'undefined' || typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function' || typeof Path2D === 'undefined') return 0
  const trace = (n: number) => {
    const p = new Path2D()
    for (let i = 0; i < n; i++) addDotShape(p, (i & 31) * 8 + 4, (i >> 5) * 8 + 4, 3.2, 'squircle', 2.5, false)
  }
  trace(64)
  const t0 = performance.now()
  trace(768)
  return (performance.now() - t0) / 0.768
}

/** This device's Path2D squircle build cost (ms per 1,000 dots), its slowest read (0: no probe here, as in Node). */
export function drawMsPer1k(): number {
  for (;;) {
    const ms = cachedMsPer1k
    if (ms !== null && (ms === 0 || ms >= MIN_SLOW_MS_PER_1K || reads >= READS)) return ms
    if (ms !== null && reads >= 2 && performance.now() - lastRead < READ_GAP_MS) return ms
    const read = measureDrawMsPer1k()
    reads++
    lastRead = performance.now()
    cachedMsPer1k = Math.max(ms ?? 0, read)
  }
}

/** Set the probe's reading (null: probe again on the next ask). For checks, which have no Canvas to probe. */
export const seedDrawSpeed = (ms: number | null): void => { cachedMsPer1k = ms; reads = ms === null ? 0 : READS; fastOnce = null }

/**
 * Under this the probe reads a clearly 1x-class device (CI reads 0.6 to 1.0 at 1x). It sits below the slow line on
 * purpose: at 4x CPU the short probe sometimes reads fast, 1.0 to 1.5, and a card that skipped its warm-up there would
 * paint in one long task again.
 */
export const FAST_MS_PER_1K = 1
/**
 * A 1x-class device: the probe ran and came in under `FAST_MS_PER_1K`. A warm-up in slices costs such a device a
 * render pass and the slices' task hops, more than the long task it would save (pond-waterfall, #794). Answered once
 * a session: a later, slower read must not send a card that already drew back to a warm-up.
 */
export const fastDraw = (): boolean => {
  if (fastOnce === null) { const ms = drawMsPer1k(); fastOnce = ms > 0 && ms < FAST_MS_PER_1K }
  return fastOnce
}
