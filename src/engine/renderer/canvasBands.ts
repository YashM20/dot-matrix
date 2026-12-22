/**
 * Strip-banded Canvas rasterizer (#794): splits a dense card's first draw (static `DotInstance[]` or live `DotBuffer`)
 * into disjoint integer device-pixel horizontal strips, each traced, filled and flushed onto an `OffscreenCanvas` via
 * `transferToImageBitmap()` in its own macrotask, then blits all finished strip bitmaps onto the visible canvas at once.
 *
 * Strips are sized by cost (#794): the frame is cut into `FINE_BANDS` bands, and each strip takes as many as fit
 * `STRIP_MS` at the cost per dot the strips before it took (the first one goes by the Path2D probe). A colour picture
 * of full-size dots costs about four times a grey card per dot, so a dot count alone put pond-maple's strips over the
 * long-task line. The rows left once they fit one strip are drawn in the blit itself, straight onto the visible canvas
 * and clipped to them: one bitmap fewer, and the card shows a strip sooner.
 *
 * Pixel identity: every device pixel `(px, py)` belongs to exactly one strip `[py0, py1)` with an integer vertical
 * translation `-py0` (the last one: a clip to whole device rows), every dot whose outline box (plus 1 device px for
 * AA) overlaps the strip is included in its original dot order, and every `(color, opacity step)` group fills in its
 * global first-seen order across the frame. So no band seams are possible, no partial frame is ever shown on the
 * visible canvas, and both path building and Chromium's Skia rasterization split cleanly across short tasks.
 */
import type { DotBuffer } from '../buffer/dotBuffer'
import type { DotInstance } from '../types'
import { addDot, addDotShape, type PathSink } from './canvasRenderer'
import { easedRoundness, squircleExponent } from './shapePath'
import { shapeExt } from './ext'

/** Fine bands a frame is cut into: a strip is a run of them, as many as its measured cost allows. */
export const FINE_BANDS = 32
/** Main-thread time (ms) one strip aims at, under the 50 ms long-task line with room for an estimate that runs low. */
export const STRIP_MS = 36
/**
 * The first strip's cost guess, ms per 1,000 dots as a multiple of the Path2D build probe (`bandsLoader.ts`): the
 * probe times path building only, a strip also fills and flushes (a full-size colour picture, pond-maple, came to 4x).
 * Without a probe the first strip takes `FIRST_DOTS`. Later strips go by what the strips before them took.
 */
export const PRIOR_X = 4, FIRST_DOTS = 2000
/** A strip of fewer dots doesn't time the card: its fixed costs would read as costly dots (the label row's strip). */
const MIN_COST_DOTS = 500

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

/** Minimal target context for the final whole-frame blit: the strips' bitmaps, then the rows left, clipped to them. */
export interface BlitCtx<B = ImageBitmap> extends StripCtx {
  clearRect(x: number, y: number, w: number, h: number): void
  drawImage(image: B, dx: number, dy: number): void
  save(): void
  restore(): void
  beginPath(): void
  rect(x: number, y: number, w: number, h: number): void
  clip(): void
}

export interface BandDrawer<B = ImageBitmap> {
  readonly bw: number
  readonly bh: number
  readonly scale: number
  /** Strips rasterized so far (the rows left at blit time are drawn in the blit). */
  readonly strips: number
  readonly dots: number
  /**
   * Trace, fill and snapshot the next horizontal strip. Returns true while rows are left; false, without drawing, once
   * they fit one strip (the blit draws them, in its own task).
   */
  step(): boolean
  /**
   * Blit every rasterized strip onto `ctx` and draw the rows left straight onto it, clipped to them, in one pass;
   * release all bitmaps. Returns total fills issued.
   */
  blit(ctx: BlitCtx<B>): number
  /** Release any held bitmaps without blitting (on cancel, resize or unmount). */
  dispose(): void
}

export interface BandFactories<B = ImageBitmap> {
  makeSurface: (w: number, h: number) => StripSurface<B>
  makePath?: () => PathSink & Path2D
  closeBitmap: (b: B) => void
  /** The clock strips are timed with (a test drives its own). */
  now?: () => number
}

/** How a drawer sizes its strips (`msPer1k`: the Path2D build probe, see `PRIOR_X`) and what it draws with (tests). */
export interface BandOptions<B = ImageBitmap> {
  msPer1k?: number
  factories?: BandFactories<B>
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

/**
 * Exact integer device-pixel Y boundaries `[ys[0]=0, ..., ys[k]=bh]` dividing `[0, bh)` into `k` disjoint bands,
 * `0..k-2` all `Math.floor(bh / k)` tall. A strip is a run of whole bands, so its edges are integer rows too.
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
  buckets: readonly number[][], own: Int32Array, dotSlot: Int32Array, visible: number,
  traceAt: (p: PathSink, i: number) => void,
  msPer1k: number | undefined, factories: BandFactories<B>,
): BandDrawer<B> {
  const { makeSurface, closeBitmap } = factories
  const makePath = factories.makePath ?? defaultPath, now = factories.now ?? (() => performance.now())
  const ys = stripBounds(bh, k)
  const numSlots = slotColor.length
  const bitmaps: B[] = [], tops: number[] = []
  // cost per dot: the probe's guess (or FIRST_DOTS in STRIP_MS) until a strip has been timed
  let perDot = msPer1k && msPer1k > 0 ? msPer1k * PRIOR_X / 1000 : STRIP_MS / FIRST_DOTS
  const seen = new Int32Array(dotSlot.length)
  let surface: StripSurface<B> | null = null
  let cur = 0, mark = 0, totalFills = 0, disposed = false

  /** Bands `[cur, end)`: as many as fit `STRIP_MS` at the cost so far, one at least (a dot counts once: in its first band, or the strip's). */
  const span = () => {
    let end = cur + 1, est = buckets[cur].length
    while (end < k && (est + own[end]) * perDot <= STRIP_MS) est += own[end++]
    return end
  }
  /** The rows left fit one strip. */
  const restFits = () => {
    let est = buckets[cur].length
    for (let b = cur + 1; b < k; b++) est += own[b]
    return est * perDot <= STRIP_MS
  }
  /** The dots of bands `[a, b)`, each once, in frame order. */
  const gather = (a: number, b: number) => {
    mark++
    let n = 0
    for (let s = a; s < b; s++) n += buckets[s].length
    const list = new Int32Array(n)
    n = 0
    for (let s = a; s < b; s++) for (const i of buckets[s]) if (seen[i] !== mark) { seen[i] = mark; list[n++] = i }
    return list.subarray(0, n).sort()
  }
  /** Trace `list` by fill group and fill the groups in the frame's first-seen order. */
  const fillOn = (ctx: StripCtx, list: Int32Array) => {
    const paths: ((PathSink & Path2D) | undefined)[] = new Array(numSlots)
    for (let j = 0; j < list.length; j++) {
      const idx = list[j], slot = dotSlot[idx]
      traceAt(paths[slot] ?? (paths[slot] = makePath()), idx)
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
  }

  return {
    bw, bh, scale, dots: visible,
    get strips() { return bitmaps.length },
    step() {
      while (cur < k && !buckets[cur].length) cur++
      if (disposed || cur >= k || restFits()) return false
      const t0 = now(), end = span(), py0 = ys[cur], sh = ys[end] - py0, list = gather(cur, end)
      if (sh > 0) {
        if (!surface) surface = makeSurface(bw, sh)
        else if (surface.width !== bw || surface.height !== sh) { surface.width = bw; surface.height = sh }
        const ctx = surface.getContext('2d')
        if (ctx) {
          ctx.setTransform(scale, 0, 0, scale, 0, -py0)
          fillOn(ctx, list)
          bitmaps.push(surface.transferToImageBitmap()); tops.push(py0)
        }
      }
      cur = end
      if (list.length >= MIN_COST_DOTS) perDot = (now() - t0) / list.length
      while (cur < k && !buckets[cur].length) cur++
      // rows left, a strip's worth or the blit's: either way in a task of their own
      return cur < k
    },
    blit(ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, bw, bh)
      for (let s = 0; s < bitmaps.length; s++) { ctx.drawImage(bitmaps[s], 0, tops[s]); closeBitmap(bitmaps[s]) }
      bitmaps.length = 0
      if (cur < k && !disposed) {
        // the rows no strip took, straight onto the card's canvas: clipped to whole device rows, as a strip's own canvas cuts them
        const py0 = ys[cur]
        ctx.save()
        if (py0 > 0) { ctx.beginPath(); ctx.rect(0, py0, bw, bh - py0); ctx.clip() }
        ctx.setTransform(scale, 0, 0, scale, 0, 0)
        fillOn(ctx, gather(cur, k))
        ctx.restore()
        cur = k
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      surface = null
      return totalFills
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const b of bitmaps) closeBitmap(b)
      bitmaps.length = 0
      surface = null
    },
  }
}

/**
 * Place dot `i` into every band bucket `[0..k)` whose device-pixel Y range `[ys[s], ys[s+1])` its outline touches,
 * and count it in `own` for the first of them.
 */
function bucketDot(i: number, y: number, hy: number, scale: number, bh: number, k: number, base: number, buckets: number[][], own: Int32Array): void {
  const top = Math.floor((y - hy) * scale) - 1, bot = Math.ceil((y + hy) * scale) + 1
  if (bot < 0 || top >= bh) return
  const y0 = top < 0 ? 0 : top, y1 = bot >= bh ? bh - 1 : bot
  const s0 = Math.min(k - 1, Math.floor(y0 / base)), s1 = Math.min(k - 1, Math.floor(y1 / base))
  own[s0]++
  for (let s = s0; s <= s1; s++) buckets[s].push(i)
}

/** The fine bands of a canvas `bh` device pixels tall: `FINE_BANDS`, or one a row on a very short one. */
const bandsFor = (bh: number) => Math.min(FINE_BANDS, bh)
/** No `factories`: the browser's `OffscreenCanvas` (where there is none, null: the caller draws at once). */
const factoriesOf = <B>(o: BandOptions<B>) => {
  if (o.factories) return o.factories
  // cast: without test factories B is its default, ImageBitmap, which is what the browser's factories make
  return canBandOffscreen() ? DEFAULT_FACTORIES as unknown as BandFactories<B> : null
}

/**
 * Strip-banded drawer for a static `DotInstance[]` frame (`useStaticFrames.ts`). Returns `null` if the canvas is too
 * small, has no dots or `OffscreenCanvas` is unavailable (caller draws synchronously via `renderCanvas`).
 */
export function createDotsBandDrawer<B = ImageBitmap>(dots: readonly DotInstance[], bw: number, bh: number, scale: number, o: BandOptions<B> = {}): BandDrawer<B> | null {
  const factories = factoriesOf(o)
  if (bw < 1 || bh < 2 || !(scale > 0) || !factories || !dots.length) return null
  const n = dots.length
  const k = bandsFor(bh)
  const base = Math.floor(bh / k)
  const buckets: number[][] = Array.from({ length: k }, () => []), own = new Int32Array(k)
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
    bucketDot(i, d.y, dotHalfY(d), scale, bh, k, base, buckets, own)
  }
  return buildDrawer(bw, bh, scale, k, slotColor, slotAlpha, buckets, own, dotSlot, visible, (p, i) => addDot(p, dots[i]), o.msPer1k, factories)
}

/**
 * Strip-banded drawer for a `DotBuffer` frame (`firstFrame.ts` / `useLiveFrames.ts`). Returns `null` if the canvas is
 * too small, has no dots or `OffscreenCanvas` is unavailable.
 */
export function createBufferBandDrawer<B = ImageBitmap>(buf: DotBuffer, bw: number, bh: number, scale: number, o: BandOptions<B> = {}): BandDrawer<B> | null {
  const factories = factoriesOf(o)
  if (bw < 1 || bh < 2 || !(scale > 0) || !factories || !buf.n) return null
  const n = buf.n
  const k = bandsFor(bh)
  const base = Math.floor(bh / k)
  const buckets: number[][] = Array.from({ length: k }, () => []), own = new Int32Array(k)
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
    bucketDot(i, y[i], halfY(i), scale, bh, k, base, buckets, own)
  }
  return buildDrawer(bw, bh, scale, k, slotColor, slotAlpha, buckets, own, dotSlot, visible, trace, o.msPer1k, factories)
}
