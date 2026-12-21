/**
 * Camera frame → exposure-normalised luma raster (shared by the main-thread fallback in `camera.ts`
 * and the sampling worker in `src/workers/cameraFrames.ts` so both paths produce identical luma).
 * Cover-crops the source to the card's box aspect, optionally mirrors horizontally, computes Rec.709
 * luma, and normalises with a smoothed 2nd–98th percentile stretch and median-targeting gamma.
 */
import type { CellBounds, GridConfig } from '../engine/types'
import { createRaster, type Raster } from '../engine/raster'

export type LumaSource = HTMLVideoElement | VideoFrame | ImageBitmap
export type LumaContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const BINS = 64
/** Auto-exposure smoothing per frame (0..1): low = no pumping when someone walks past. */
const AE_RATE = .12

export interface LumaExtractor {
  readonly raster: Raster
  readonly w: number
  readonly h: number
  /** Normalise raw RGBA (`w × h × 4`) into `raster` with smoothed auto-exposure. */
  pushRgba(px: Uint8ClampedArray | Uint8Array): void
  /** Draw `src` (`vw × vh`) into `ctx`, cover-cropped and mirrored, then normalise into `raster`. */
  push(src: LumaSource, vw: number, vh: number, ctx: LumaContext2D): void
  /** Reset exposure smoothing (next push primes immediately). */
  reset(): void
}

/** Cover-crop and draw `src` (`vw × vh`) into `ctx` (`w × h`), optionally mirrored, and read RGBA pixels. */
export function drawSourceRgba(ctx: LumaContext2D, src: LumaSource, vw: number, vh: number, w: number, h: number, mirror: boolean): Uint8ClampedArray {
  const aspect = w / h, sw = Math.min(vw, vh * aspect), sh = sw / aspect
  ctx.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0)
  ctx.drawImage(src, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h)
  return ctx.getImageData(0, 0, w, h).data
}

/** Stateful auto-exposure luma extractor writing into one reusable `Raster` on `grid`. */
export function createLumaExtractor(grid: GridConfig, box: CellBounds = [0, 0, grid.cols - 1, grid.rows - 1], mirror = true): LumaExtractor {
  const [c0, r0, c1, r1] = box, w = c1 - c0 + 1, h = r1 - r0 + 1
  const raster = createRaster(grid, 'card', box)
  let lo = 0, hi = 1, gamma = 1, primed = false
  const hist = new Uint32Array(BINS), luma = new Float32Array(w * h)

  const pushRgba = (px: Uint8ClampedArray | Uint8Array): void => {
    hist.fill(0)
    for (let i = 0, j = 0; i < luma.length; i++, j += 4) {
      const l = (.2126 * px[j] + .7152 * px[j + 1] + .0722 * px[j + 2]) / 255
      luma[i] = l; hist[Math.min(BINS - 1, (l * BINS) | 0)]++
    }
    // auto-exposure: percentiles from the histogram, eased over frames
    const at = (p: number) => { let n = 0; const goal = p * luma.length; for (let b = 0; b < BINS; b++) { n += hist[b]; if (n >= goal) return (b + .5) / BINS } return 1 }
    const pLo = at(.02), pHi = Math.max(pLo + .08, at(.98)), med = Math.min(.95, Math.max(.05, (at(.5) - pLo) / (pHi - pLo)))
    const g1 = Math.min(1.6, Math.max(.6, Math.log(.45) / Math.log(med))), k = primed ? AE_RATE : 1
    lo += (pLo - lo) * k; hi += (pHi - hi) * k; gamma += (g1 - gamma) * k; primed = true
    const span = 1 / Math.max(.08, hi - lo), d = raster.data, cols = grid.cols
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = (luma[y * w + x] - lo) * span
      d[(r0 + y) * cols + c0 + x] = v <= 0 ? 0 : v >= 1 ? 1 : v ** gamma
    }
  }

  return {
    raster, w, h, pushRgba,
    push(src, vw, vh, ctx) { pushRgba(drawSourceRgba(ctx, src, vw, vh, w, h, mirror)) },
    reset() { lo = 0; hi = 1; gamma = 1; primed = false },
  }
}
