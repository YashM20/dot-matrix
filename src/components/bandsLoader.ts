/**
 * Lazy loader and speed gate for strip-banded Canvas first draws (`../engine/renderer/canvasBands.ts`, #794).
 * Kept out of first load: the strip drawer chunk loads only when a dense card starts sampling, in parallel with
 * its row-band sample so it is ready before the draw begins. Fast (1x-class) devices skip OffscreenCanvas strips
 * altogether and draw directly from the sampled `DotBuffer` in one pass.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import type { DotInstance } from '../engine/types'

/** Minimum dot count before a static Canvas still considers strip-banded rasterization. */
export const BAND_DRAW_DOTS = 2500
/**
 * Active sampling cost (ms per 1,000 sampled dots) above which a device is treated as slow (4x-class) and dense
 * Canvas first draws split into strips. On CI runners: 1x measures ~1.2 to 2.0 ms/1k dots; 4x measures ~4.6 to 14 ms/1k.
 */
export const SLOW_MS_PER_1K = 3.2

type BandsModule = typeof import('../engine/renderer/canvasBands')
let mod: BandsModule | null = null, loading: Promise<void> | null = null
let lastSlow = false

export interface StaticBufferMeta {
  buf: DotBuffer
  slow: boolean
}
const staticMeta = new WeakMap<DotInstance[], StaticBufferMeta>()

/** The strip drawer module once loaded, else null (never imported eagerly into first load). */
export const canvasBands = (): BandsModule | null => mod

/** Start fetching the strip drawer chunk once (called while a dense card samples so it lands before draw). */
export function loadCanvasBands(): void {
  loading ??= import('../engine/renderer/canvasBands').then(m => { mod = m }, () => { loading = null })
}

/** True when `sampleMs` active ms for `dots` sampled dots indicates a slow (4x-class) CPU where one fill would block. */
export function isSlowSample(sampleMs: number, dots: number): boolean {
  return dots >= BAND_DRAW_DOTS && sampleMs / (dots / 1000) >= SLOW_MS_PER_1K
}

/** Record a card's measured sampling speed and return whether this draw should band into strips. */
export function noteSampleSpeed(sampleMs: number, dots: number): boolean {
  const slow = isSlowSample(sampleMs, dots)
  if (dots >= BAND_DRAW_DOTS) lastSlow = slow
  return slow
}

/** Last measured device speed class (false until a dense sample measures slow). */
export const deviceSlow = (): boolean => lastSlow

/** Attach the sampled `DotBuffer` and measured speed class to its `DotInstance[]` so `useStaticFrames` draws from typed arrays. */
export function noteStaticBuffer(dots: DotInstance[], buf: DotBuffer, slow: boolean): void {
  staticMeta.set(dots, { buf, slow })
}

/** Sampled `DotBuffer` and speed class for `dots` if it came from a banded static sample. */
export const staticBufferOf = (dots: DotInstance[]): StaticBufferMeta | undefined => staticMeta.get(dots)
