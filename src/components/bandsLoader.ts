/**
 * Lazy loader and Canvas draw-speed gate for strip-banded first draws (`./bandDraw.ts`, the engine's
 * `renderer/canvasBands.ts` and the static blit, #794).
 * The drawer stays out of first load. The draw-speed probe (`../widgets/drawSpeed.ts`) measures real main-thread path
 * speed once per session: fast (1x-class) devices skip both the lazy chunk download and OffscreenCanvas strips, drawing
 * directly from the sampled `DotBuffer` in one pass.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import { drawMsPer1k, MIN_SLOW_MS_PER_1K } from '../widgets/drawSpeed'
import type { DotInstance } from '../engine/types'

/** Minimum dot count before a static Canvas still considers strip-banded rasterization. */
export const BAND_DRAW_DOTS = 2500
/** Predicted Path2D build time (ms; ~2x total with Skia fill flush) above which a dense first frame splits into strips. */
export const BAND_DRAW_MS = 12
/** The probe (`../widgets/drawSpeed.ts`): the strip drawer sizes its first strip by it. */
export { drawMsPer1k, MIN_SLOW_MS_PER_1K }

export type BandsModule = typeof import('./bandDraw')
let mod: BandsModule | null = null, loading: Promise<BandsModule | null> | null = null
const staticBuffers = new WeakMap<DotInstance[], DotBuffer>()

/** The strip drawer module once loaded, else null (never imported eagerly into first load). */
export const canvasBands = (): BandsModule | null => mod

/** Start fetching the strip drawer chunk once and return its promise. */
export const loadCanvasBands = (): Promise<BandsModule | null> =>
  (loading ??= import('./bandDraw').then(m => (mod = m), () => { loading = null; return null }))

/** Pure rule: true when `dots` dots at `msPer1k` ms/1k dots would exceed `BAND_DRAW_MS` on a slow device. */
export const isSlowDraw = (msPer1k: number, dots: number): boolean =>
  dots >= BAND_DRAW_DOTS && msPer1k >= MIN_SLOW_MS_PER_1K && msPer1k * (dots / 1000) >= BAND_DRAW_MS

/**
 * Sampling time (ms) of a first frame past which it draws in strips even when the probe read fast (#794). The probe
 * takes 2 to 3 ms, and at 4x CPU on a fast runner it read under `MIN_SLOW_MS_PER_1K` in about one load in four:
 * pond-maple then drew its 17,000 colour dots in one 80 to 130 ms task. Its sampling, tens of ms of the same frame,
 * read 20 to 25 ms at 1x and 80 to 96 ms at 4x on the same runners.
 */
export const SLOW_SAMPLE_MS = 40
/** Pure rule: a frame of `dots` dots whose sampling took `ms` draws in strips, whatever the probe read. */
export const slowSample = (ms: number, dots: number): boolean => dots >= BAND_DRAW_DOTS && ms >= SLOW_SAMPLE_MS

/** True when a card with `dots` dots should split its first Canvas draw into horizontal strips on this device. */
export const willBand = (dots: number): boolean => dots >= BAND_DRAW_DOTS && isSlowDraw(drawMsPer1k(), dots)

/** Probe speed once and preload the lazy strip drawer chunk only when `dots` will band on this device. */
export const maybeLoadCanvasBands = (dots: number): Promise<BandsModule | null> | null =>
  willBand(dots) ? loadCanvasBands() : null

/** Attach a banded static sample's `DotBuffer` to its `DotInstance[]` so `useStaticFrames` draws from typed arrays. */
export const noteStaticBuffer = (dots: DotInstance[], buf: DotBuffer): void => { staticBuffers.set(dots, buf) }

/** Sampled `DotBuffer` for `dots` if it came from a banded static sample. */
export const staticBufferOf = (dots: DotInstance[]): DotBuffer | undefined => staticBuffers.get(dots)
