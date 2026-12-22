/**
 * Lazy loader and Canvas draw-speed gate for strip-banded first draws (`../engine/renderer/canvasBands.ts`, #794).
 * Kept out of first load: a one-time 512-dot OffscreenCanvas probe measures real Path2D + Skia flush speed on this
 * device the first time a dense card arrives. Fast (1x-class) devices skip both the lazy chunk download and
 * OffscreenCanvas strips, drawing directly from the sampled `DotBuffer` in one pass.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import { addDotShape } from '../engine/renderer/canvasRenderer'
import type { DotInstance } from '../engine/types'

/** Minimum dot count before a static Canvas still considers strip-banded rasterization. */
export const BAND_DRAW_DOTS = 2500
/** Minimum measured Canvas draw+flush cost (ms per 1,000 dots) to ever band (1x CI ~1.5-2.5, 4x ~6-10). */
export const MIN_SLOW_MS_PER_1K = 3.8
/** Predicted single-task Canvas draw+flush time (ms) above which a dense first frame splits into strips. */
export const BAND_DRAW_MS = 42

export type BandsModule = typeof import('../engine/renderer/canvasBands')
let mod: BandsModule | null = null, loading: Promise<BandsModule | null> | null = null
let cachedMsPer1k: number | null = null
const staticBuffers = new WeakMap<DotInstance[], DotBuffer>()

/** The strip drawer module once loaded, else null (never imported eagerly into first load). */
export const canvasBands = (): BandsModule | null => mod

/** Start fetching the strip drawer chunk once and return its promise. */
export const loadCanvasBands = (): Promise<BandsModule | null> =>
  (loading ??= import('../engine/renderer/canvasBands').then(m => (mod = m), () => { loading = null; return null }))

/** Measure steady-state Path2D + Skia fill + transferToImageBitmap cost (ms per 1,000 dots) once per session. */
function measureDrawMsPer1k(): number {
  if (typeof OffscreenCanvas === 'undefined' || typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function' || typeof Path2D === 'undefined') return 0
  const c = new OffscreenCanvas(256, 128), ctx = c.getContext('2d')
  if (!ctx) return 0
  const run = (total: number, fills: number) => {
    const per = total / fills
    for (let f = 0; f < fills; f++) {
      const p = new Path2D()
      for (let i = 0; i < per; i++) {
        const idx = f * per + i
        addDotShape(p, (idx & 31) * 8 + 4, (idx >> 5) * 8 + 4, 3.2, 'squircle', 2.5, false)
      }
      ctx.globalAlpha = 0.25 + f * 0.25; ctx.fillStyle = '#000'; ctx.fill(p)
    }
    ctx.globalAlpha = 1
    c.transferToImageBitmap().close()
  }
  run(64, 1)
  const t0 = performance.now()
  run(512, 4)
  return (performance.now() - t0) / 0.512
}

/** Pure rule: true when `dots` dots at `msPer1k` ms/1k dots would exceed `BAND_DRAW_MS` on a slow device. */
export const isSlowDraw = (msPer1k: number, dots: number): boolean =>
  dots >= BAND_DRAW_DOTS && msPer1k >= MIN_SLOW_MS_PER_1K && msPer1k * (dots / 1000) >= BAND_DRAW_MS

/** True when a card with `dots` dots should split its first Canvas draw into horizontal strips on this device. */
export const willBand = (dots: number): boolean =>
  dots >= BAND_DRAW_DOTS && isSlowDraw((cachedMsPer1k ??= measureDrawMsPer1k()), dots)

/** Probe speed once and preload the lazy strip drawer chunk only when `dots` will band on this device. */
export const maybeLoadCanvasBands = (dots: number): Promise<BandsModule | null> | null =>
  willBand(dots) ? loadCanvasBands() : null

/** Attach a banded static sample's `DotBuffer` to its `DotInstance[]` so `useStaticFrames` draws from typed arrays. */
export const noteStaticBuffer = (dots: DotInstance[], buf: DotBuffer): void => { staticBuffers.set(dots, buf) }

/** Sampled `DotBuffer` for `dots` if it came from a banded static sample. */
export const staticBufferOf = (dots: DotInstance[]): DotBuffer | undefined => staticBuffers.get(dots)
