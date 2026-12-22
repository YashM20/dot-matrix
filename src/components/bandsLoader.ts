/**
 * Lazy loader and Canvas draw-speed gate for strip-banded first draws (`./bandDraw.ts`, the engine's
 * `renderer/canvasBands.ts` and the static blit, #794).
 * Kept out of first load: a one-time Path2D squircle probe (~0.6 ms at 1x, ~2.5 ms at 4x; no OffscreenCanvas flush)
 * measures real main-thread path speed once per session. Fast (1x-class) devices skip both the lazy chunk download
 * and OffscreenCanvas strips, drawing directly from the sampled `DotBuffer` in one pass.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import { addDotShape } from '../engine/renderer/canvasRenderer'
import type { DotInstance } from '../engine/types'

/** Minimum dot count before a static Canvas still considers strip-banded rasterization. */
export const BAND_DRAW_DOTS = 2500
/** Minimum measured Path2D squircle speed (ms per 1,000 dots) to ever band (1x CI ~0.6-1.0, 4x ~2.0-4.0). */
export const MIN_SLOW_MS_PER_1K = 1.5
/** Predicted Path2D build time (ms; ~2x total with Skia fill flush) above which a dense first frame splits into strips. */
export const BAND_DRAW_MS = 12

export type BandsModule = typeof import('./bandDraw')
let mod: BandsModule | null = null, loading: Promise<BandsModule | null> | null = null
let cachedMsPer1k: number | null = null
const staticBuffers = new WeakMap<DotInstance[], DotBuffer>()

/** The strip drawer module once loaded, else null (never imported eagerly into first load). */
export const canvasBands = (): BandsModule | null => mod

/** Start fetching the strip drawer chunk once and return its promise. */
export const loadCanvasBands = (): Promise<BandsModule | null> =>
  (loading ??= import('./bandDraw').then(m => (mod = m), () => { loading = null; return null }))

/** Measure main-thread Path2D squircle build cost (ms per 1,000 dots) once per session, without flushing Skia. */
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

/** Pure rule: true when `dots` dots at `msPer1k` ms/1k dots would exceed `BAND_DRAW_MS` on a slow device. */
export const isSlowDraw = (msPer1k: number, dots: number): boolean =>
  dots >= BAND_DRAW_DOTS && msPer1k >= MIN_SLOW_MS_PER_1K && msPer1k * (dots / 1000) >= BAND_DRAW_MS

/** This device's Path2D squircle build cost (ms per 1,000 dots), probed once; the strip drawer sizes its first strip by it. */
export const drawMsPer1k = (): number => (cachedMsPer1k ??= measureDrawMsPer1k())

/** True when a card with `dots` dots should split its first Canvas draw into horizontal strips on this device. */
export const willBand = (dots: number): boolean => dots >= BAND_DRAW_DOTS && isSlowDraw(drawMsPer1k(), dots)

/** Probe speed once and preload the lazy strip drawer chunk only when `dots` will band on this device. */
export const maybeLoadCanvasBands = (dots: number): Promise<BandsModule | null> | null =>
  willBand(dots) ? loadCanvasBands() : null

/** Attach a banded static sample's `DotBuffer` to its `DotInstance[]` so `useStaticFrames` draws from typed arrays. */
export const noteStaticBuffer = (dots: DotInstance[], buf: DotBuffer): void => { staticBuffers.set(dots, buf) }

/** Sampled `DotBuffer` for `dots` if it came from a banded static sample. */
export const staticBufferOf = (dots: DotInstance[]): DotBuffer | undefined => staticBuffers.get(dots)
