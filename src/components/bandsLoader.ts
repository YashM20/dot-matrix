/**
 * Lazy loader and Canvas draw-speed gate for strip-banded first draws (`../engine/renderer/canvasBands.ts`, #794).
 * Kept out of first load: a one-time 512-dot OffscreenCanvas probe measures real Path2D + Skia flush speed on this
 * device the first time a dense card arrives. Fast (1x-class) devices skip both the lazy chunk download and
 * OffscreenCanvas strips, drawing directly from the sampled `DotBuffer` in one pass.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import type { DotInstance } from '../engine/types'

/** Minimum dot count before a static Canvas still considers strip-banded rasterization. */
export const BAND_DRAW_DOTS = 2500
/** Minimum measured Canvas draw+flush cost (ms per 1,000 dots) to ever band (1x CI ~1.5-2.5, 4x ~6-10). */
export const MIN_SLOW_MS_PER_1K = 3.8
/** Predicted single-task Canvas draw+flush time (ms) above which a dense first frame splits into strips. */
export const BAND_DRAW_MS = 42

const PROBE_DOTS = 512
const PROBE_FILLS = 4

export type BandsModule = typeof import('../engine/renderer/canvasBands')
let mod: BandsModule | null = null, loading: Promise<BandsModule | null> | null = null
let cachedMsPer1k: number | null = null
const staticBuffers = new WeakMap<DotInstance[], DotBuffer>()

/** The strip drawer module once loaded, else null (never imported eagerly into first load). */
export const canvasBands = (): BandsModule | null => mod

/** Start fetching the strip drawer chunk once and return its promise. */
export function loadCanvasBands(): Promise<BandsModule | null> {
  return (loading ??= import('../engine/renderer/canvasBands').then(m => (mod = m), () => { loading = null; return null }))
}

/**
 * Measure steady-state Path2D + Skia fill + transferToImageBitmap cost (ms per 1,000 dots) once per session.
 * Warm-up fills 64 dots first so one-time OffscreenCanvas backing allocation does not inflate 1x timings.
 */
function measureDrawMsPer1k(): number {
  if (typeof OffscreenCanvas === 'undefined' || typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function' || typeof Path2D === 'undefined') return 0
  const c = new OffscreenCanvas(256, 128), ctx = c.getContext('2d')
  if (!ctx) return 0
  const run = (total: number, fills: number) => {
    const per = total / fills, r = 3.2, k = r * 0.552
    for (let f = 0; f < fills; f++) {
      const p = new Path2D()
      for (let i = 0; i < per; i++) {
        const idx = f * per + i, x = (idx & 31) * 8 + 4, y = (idx >> 5) * 8 + 4
        p.moveTo(x, y - r)
        p.bezierCurveTo(x + k, y - r, x + r, y - k, x + r, y)
        p.bezierCurveTo(x + r, y + k, x + k, y + r, x, y + r)
        p.bezierCurveTo(x - k, y + r, x - r, y + k, x - r, y)
        p.bezierCurveTo(x - r, y - k, x - k, y - r, x, y - r)
      }
      ctx.globalAlpha = 0.25 + f * 0.25; ctx.fillStyle = '#000'; ctx.fill(p)
    }
    ctx.globalAlpha = 1
    c.transferToImageBitmap().close()
  }
  run(64, 1)
  const t0 = performance.now()
  run(PROBE_DOTS, PROBE_FILLS)
  return (performance.now() - t0) / (PROBE_DOTS / 1000)
}

/** Cached ms per 1,000 dots for Canvas Path2D + Skia flush on this device (0 when OffscreenCanvas is unavailable). */
export function drawMsPer1k(): number {
  if (cachedMsPer1k === null) cachedMsPer1k = measureDrawMsPer1k()
  return cachedMsPer1k
}

/** Pure rule: true when `dots` dots at `msPer1k` ms/1k dots would exceed `BAND_DRAW_MS` on a slow device. */
export function isSlowDraw(msPer1k: number, dots: number): boolean {
  return dots >= BAND_DRAW_DOTS && msPer1k >= MIN_SLOW_MS_PER_1K && msPer1k * (dots / 1000) >= BAND_DRAW_MS
}

/** True when a card with `dots` dots should split its first Canvas draw into horizontal strips on this device. */
export function willBand(dots: number): boolean {
  return dots >= BAND_DRAW_DOTS && isSlowDraw(drawMsPer1k(), dots)
}

/** Probe speed once and preload the lazy strip drawer chunk only when `dots` will band on this device. */
export function maybeLoadCanvasBands(dots: number): Promise<BandsModule | null> | null {
  return willBand(dots) ? loadCanvasBands() : null
}

/** Attach a banded static sample's `DotBuffer` to its `DotInstance[]` so `useStaticFrames` draws from typed arrays. */
export function noteStaticBuffer(dots: DotInstance[], buf: DotBuffer): void {
  staticBuffers.set(dots, buf)
}

/** Sampled `DotBuffer` for `dots` if it came from a banded static sample. */
export const staticBufferOf = (dots: DotInstance[]): DotBuffer | undefined => staticBuffers.get(dots)
