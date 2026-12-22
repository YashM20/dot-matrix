/**
 * Strip-banded Canvas rasterizer (#794): splits a dense card's first draw (static `DotInstance[]` or live `DotBuffer`)
 * into disjoint integer device-pixel horizontal strips, each traced, filled and flushed onto an `OffscreenCanvas` via
 * `transferToImageBitmap()` in its own macrotask, then blits all finished strip bitmaps onto the visible canvas at once.
 *
 * Pixel identity: every device pixel `(px, py)` belongs to exactly one strip `[py0, py1)` with an integer vertical
 * translation `-py0`, every dot whose outline box (plus 1 device px for AA) overlaps the strip is included in its
 * original dot order, and every `(color, opacity step)` group fills in its global first-seen order across the frame.
 * So no band seams are possible, no partial frame is ever shown on the visible canvas, and both path building and
 * Chromium's Skia rasterization split cleanly across short tasks.
 */
import type { DotBuffer } from '../buffer/dotBuffer'
import type { DotInstance } from '../types'
import { addDot, addDotShape, type PathSink } from './canvasRenderer'
import { easedRoundness, squircleExponent } from './shapePath'
import { shapeExt } from './ext'

/** Target visible dots per horizontal strip (fewer, taller strips cut snapshot/overlap cost while staying under 50 ms at 4x). */
export const STRIP_DOTS = 4500
/** Upper bound on horizontal strips per frame. */
export const MAX_STRIPS = 4

const STEPS = 1000

function bufferTracer(buf: DotBuffer): { trace: (p: PathSink, i: number) => void; halfY: (i: number) => number } {
  const ext = (buf.join && shapeExt.bufferDot) || undefined, half = ext && shapeExt.bufferHalf
  const n = buf.shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2
  const pitch = buf.shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
  const box = new Float64Array(2)
  return {
    trace(p, i) {
      const ri = buf.r[i]
      if (!(ext && ext(p, buf, i))) addDotShape(p, buf.x[i], buf.y[i], ri, buf.shape, ri > pitch ? squircleExponent(easedRoundness(buf.roundness!, ri, pitch)) : n, false)
    },
    halfY(i) {
      if (!half) return buf.r[i]
      half(buf, i, box)
      return box[1]
    },
  }
}

/** Minimal 2D context surface a strip needs (real `OffscreenCanvasRenderingContext2D`, or a headless test mock). */
export interface StripCtx {
  globalAlpha: number
  fillStyle: string | CanvasGradient | CanvasPattern
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  fill(path: Path2D): void
}

/** Minimal offscreen strip target (real `OffscreenCanvas`, or a headless test mock). */
export interface StripSurface<B = ImageBitmap> {
  width: number
  height: number
  getContext(id: '2d'): StripCtx | null
  transferToImageBitmap(): B
}

/** Minimal target context for the final whole-frame blit. */
export interface BlitCtx<B = ImageBitmap> {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  clearRect(x: number, y: number, w: number, h: number): void
  drawImage(image: B, dx: number, dy: number): void
}

export interface BandDrawer<B = ImageBitmap> {
  readonly bw: number
  readonly bh: number
  readonly scale: number
  readonly strips: number
  readonly dots: number
  /** Trace, fill and snapshot the next horizontal strip. Returns true while more strips remain. */
  step(): boolean
  /** Blit every rasterized strip onto `ctx` in one pass and release all bitmaps. Returns total fills issued. */
  blit(ctx: BlitCtx<B>): number
  /** Release any held bitmaps without blitting (on cancel, resize or unmount). */
  dispose(): void
}

export interface BandFactories<B = ImageBitmap> {
  makeSurface: (w: number, h: number) => StripSurface<B>
  makePath?: () => PathSink & Path2D
  closeBitmap: (b: B) => void
}

const defaultSurface = (w: number, h: number): StripSurface<ImageBitmap> => {
  const c = new OffscreenCanvas(w, h)
  return {
    get width() { return c.width }, set width(v: number) { c.width = v },
    get height() { return c.height }, set height(v: number) { c.height = v },
    getContext: () => c.getContext('2d'),
    transferToImageBitmap: () => c.transferToImageBitmap(),
  }
}
const defaultPath = (): PathSink & Path2D => new Path2D()
const defaultClose = (b: ImageBitmap) => b.close()
const DEFAULT_FACTORIES: BandFactories<ImageBitmap> = { makeSurface: defaultSurface, makePath: defaultPath, closeBitmap: defaultClose }

/** True when this environment supports `OffscreenCanvas.transferToImageBitmap()`. */
export function canBandOffscreen(): boolean {
  return typeof OffscreenCanvas !== 'undefined' && typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function'
}

/** Number of horizontal strips for `dots` dots on a canvas `bh` device pixels tall. */
export function stripCount(dots: number, bh: number): number {
  if (bh < 2 || dots <= 0) return 0
  return Math.min(bh, MAX_STRIPS, Math.max(2, Math.ceil(dots / STRIP_DOTS)))
}

/**
 * Exact integer device-pixel Y boundaries `[ys[0]=0, ..., ys[k]=bh]` dividing `[0, bh)` into `k` disjoint strips.
 * Strips `0..k-2` share identical height `Math.floor(bh / k)` so the single reused `OffscreenCanvas` avoids
 * destroying and reallocating its backing store between strips.
 */
export function stripBounds(bh: number, k: number): Int32Array {
  const ys = new Int32Array(k + 1)
  const base = Math.floor(bh / k)
  for (let s = 0; s < k; s++) ys[s] = s * base
  ys[k] = bh
  return ys
}

/** Logical half-height of one `DotInstance` (matches `src/engine/squares/canvas.ts` `canvasDot` / `bufferHalf`). */
function dotHalfY(d: DotInstance): number {
  const hs = d.r * (d.aspect ?? 1)
  if (d.join !== undefined && d.joint) return Math.max(hs, d.joint.hy - d.joint.seam / 2)
  if (d.rot && hs === d.r) return d.r * Math.SQRT2
  return hs
}

function buildDrawer<B>(
  bw: number, bh: number, scale: number, k: number,
  slotColor: readonly string[], slotAlpha: readonly number[],
  buckets: readonly number[][], dotSlot: Int32Array, visible: number,
  traceAt: (p: PathSink, i: number) => void,
  factories: BandFactories<B>,
): BandDrawer<B> {
  const { makeSurface, closeBitmap } = factories
  const makePath = factories.makePath ?? defaultPath
  const ys = stripBounds(bh, k)
  const numSlots = slotColor.length
  const bitmaps: (B | null)[] = new Array<B | null>(k).fill(null)
  let surface: StripSurface<B> | null = null
  let cur = 0, totalFills = 0, disposed = false

  return {
    bw, bh, scale, strips: k, dots: visible,
    step() {
      if (disposed || cur >= k) return false
      const py0 = ys[cur], py1 = ys[cur + 1], sh = py1 - py0
      const list = buckets[cur]
      if (sh > 0 && list.length > 0) {
        if (!surface) surface = makeSurface(bw, sh)
        else if (surface.width !== bw || surface.height !== sh) { surface.width = bw; surface.height = sh }
        const ctx = surface.getContext('2d')
        if (ctx) {
          ctx.setTransform(scale, 0, 0, scale, 0, -py0)
          const paths: ((PathSink & Path2D) | undefined)[] = new Array(numSlots)
          for (let j = 0; j < list.length; j++) {
            const idx = list[j], slot = dotSlot[idx]
            const p = paths[slot] ?? (paths[slot] = makePath())
            traceAt(p, idx)
          }
          for (let s = 0; s < numSlots; s++) {
            const p = paths[s]
            if (!p) continue
            ctx.globalAlpha = slotAlpha[s]
            ctx.fillStyle = slotColor[s]
            ctx.fill(p)
            totalFills++
          }
          ctx.globalAlpha = 1
          bitmaps[cur] = surface.transferToImageBitmap()
        }
      }
      cur++
      return cur < k
    },
    blit(ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, bw, bh)
      for (let s = 0; s < k; s++) {
        const b = bitmaps[s]
        if (!b) continue
        ctx.drawImage(b, 0, ys[s])
        closeBitmap(b)
        bitmaps[s] = null
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      surface = null
      return totalFills
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (let s = 0; s < k; s++) {
        const b = bitmaps[s]
        if (b) { closeBitmap(b); bitmaps[s] = null }
      }
      surface = null
    },
  }
}

/** Place dot `i` into every strip bucket `[0..k)` whose device-pixel Y range `[ys[s], ys[s+1])` its outline touches. */
function bucketDot(i: number, y: number, hy: number, scale: number, bh: number, k: number, base: number, buckets: number[][]): void {
  const top = Math.floor((y - hy) * scale) - 1, bot = Math.ceil((y + hy) * scale) + 1
  if (bot < 0 || top >= bh) return
  const y0 = top < 0 ? 0 : top, y1 = bot >= bh ? bh - 1 : bot
  const s0 = Math.min(k - 1, Math.floor(y0 / base)), s1 = Math.min(k - 1, Math.floor(y1 / base))
  for (let s = s0; s <= s1; s++) buckets[s].push(i)
}

/**
 * Strip-banded drawer for a static `DotInstance[]` frame (`useStaticFrames.ts`). Returns `null` if the canvas is too
 * small, has too few dots or `OffscreenCanvas` is unavailable (caller draws synchronously via `renderCanvas`).
 */
export function createDotsBandDrawer(dots: readonly DotInstance[], bw: number, bh: number, scale: number): BandDrawer<ImageBitmap> | null
export function createDotsBandDrawer<B>(dots: readonly DotInstance[], bw: number, bh: number, scale: number, factories: BandFactories<B>): BandDrawer<B> | null
export function createDotsBandDrawer(dots: readonly DotInstance[], bw: number, bh: number, scale: number, factories?: BandFactories<ImageBitmap>): BandDrawer<ImageBitmap> | null {
  if (bw < 1 || bh < 2 || !(scale > 0)) return null
  if (!factories && !canBandOffscreen()) return null
  const n = dots.length
  const k = stripCount(n, bh)
  if (k < 2) return null
  const base = Math.floor(bh / k)
  const buckets: number[][] = Array.from({ length: k }, () => [])
  const byColor = new Map<string, number[]>(), slotColor: string[] = [], slotAlpha: number[] = []
  const dotSlot = new Int32Array(n)
  let visible = 0
  for (let i = 0; i < n; i++) {
    const d = dots[i]
    if (!(d.r > 0) || !(d.opacity > 0)) continue
    const step = Math.round((d.opacity < 1 ? d.opacity : 1) * STEPS)
    let steps = byColor.get(d.color)
    if (!steps) byColor.set(d.color, (steps = []))
    let slot = steps[step]
    if (slot === undefined) {
      slot = steps[step] = slotColor.length
      slotColor.push(d.color)
      slotAlpha.push(step / STEPS)
    }
    dotSlot[i] = slot
    visible++
    bucketDot(i, d.y, dotHalfY(d), scale, bh, k, base, buckets)
  }
  return buildDrawer(bw, bh, scale, k, slotColor, slotAlpha, buckets, dotSlot, visible, (p, i) => addDot(p, dots[i]), factories ?? DEFAULT_FACTORIES)
}

/**
 * Strip-banded drawer for a `DotBuffer` frame (`firstFrame.ts` / `useLiveFrames.ts`). Returns `null` if the canvas is
 * too small, has too few dots or `OffscreenCanvas` is unavailable.
 */
export function createBufferBandDrawer(buf: DotBuffer, bw: number, bh: number, scale: number): BandDrawer<ImageBitmap> | null
export function createBufferBandDrawer<B>(buf: DotBuffer, bw: number, bh: number, scale: number, factories: BandFactories<B>): BandDrawer<B> | null
export function createBufferBandDrawer(buf: DotBuffer, bw: number, bh: number, scale: number, factories?: BandFactories<ImageBitmap>): BandDrawer<ImageBitmap> | null {
  if (bw < 1 || bh < 2 || !(scale > 0)) return null
  if (!factories && !canBandOffscreen()) return null
  const n = buf.n
  const k = stripCount(n, bh)
  if (k < 2) return null
  const base = Math.floor(bh / k)
  const buckets: number[][] = Array.from({ length: k }, () => [])
  const slotOf = new Map<number, number>(), slotColor: string[] = [], slotAlpha: number[] = []
  const dotSlot = new Int32Array(n)
  const { trace, halfY } = bufferTracer(buf)
  const { y, r, opacity, tone, palette } = buf
  let visible = 0
  for (let i = 0; i < n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) continue
    const step = Math.round((oi < 1 ? oi : 1) * STEPS)
    const key = tone[i] * (STEPS + 1) + step
    let slot = slotOf.get(key)
    if (slot === undefined) {
      slot = slotColor.length
      slotOf.set(key, slot)
      slotColor.push(palette[tone[i]])
      slotAlpha.push(step / STEPS)
    }
    dotSlot[i] = slot
    visible++
    bucketDot(i, y[i], halfY(i), scale, bh, k, base, buckets)
  }
  return buildDrawer(bw, bh, scale, k, slotColor, slotAlpha, buckets, dotSlot, visible, trace, factories ?? DEFAULT_FACTORIES)
}
