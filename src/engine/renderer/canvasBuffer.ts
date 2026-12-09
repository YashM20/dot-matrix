import type { DotBuffer } from '../buffer/dotBuffer'
import { addDotShape, type PathSink } from './canvasRenderer'
import { easedRoundness, squircleExponent } from './shapePath'
import { shapeExt } from './ext'
import { axisTransform, splitFill, SPLIT_DEFAULT, SPLIT_MIN } from './canvasSplit'

/** Opacity buckets per fill (same 1/1000 bucketing as `renderCanvas`). */
const STEPS = 1000
type Ctx = Pick<CanvasRenderingContext2D, 'fill' | 'globalAlpha' | 'fillStyle'> & { getTransform?: () => DOMMatrix2DInit }
type MakePath = () => PathSink & Path2D
const newPath: MakePath = () => new Path2D()

/**
 * Draw a `DotBuffer` straight from its arrays: one `Path2D` and one `fill()` per (tone, opacity step),
 * with an integer key per dot (no string or object per dot) and open sub-paths (fill closes them). Pixel-identical batching to `renderCanvas`
 * (a quantized UI card is tones × quantize steps fills, ≤ 30). Returns the number of fills.
 * `split` > 0 (off by default, `SPLIT_DEFAULT`): on a squares frame, cut a fill of `SPLIT_MIN` dots or more into fills
 * of about `split` dots whose device pixels never meet (src/engine/renderer/canvasSplit.ts, #434). It needs the
 * canvas's transform (`getTransform`, no rotation), else one fill. `makePath` is injectable for headless counting.
 */
export function renderCanvasBuffer(ctx: Ctx, buf: DotBuffer, makePath: MakePath = newPath, split = SPLIT_DEFAULT): number {
  // (a squares frame whose outline hook came without its box hook draws one fill: a box from the radius alone could miss a joined seam)
  const m = split > 0 && buf.join && (!shapeExt.bufferDot || shapeExt.bufferHalf) ? axisTransform(ctx, transform) : undefined
  if (m) return renderSplit(ctx, buf, makePath, split, m)
  const groups = new Map<number, PathSink & Path2D>(), { x, y, r, opacity, tone, shape } = buf, ext = buf.join && shapeExt.bufferDot
  const n = shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2, pitch = shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
  for (let i = 0; i < buf.n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) continue
    const key = tone[i] * (STEPS + 1) + Math.round(Math.min(1, oi) * STEPS)
    let path = groups.get(key)
    if (!path) groups.set(key, (path = makePath()))
    // squares channels (absent on classic frames): the hook draws joined cells and per-dot roundness
    if (!(ext && ext(path, buf, i))) addDotShape(path, x[i], y[i], ri, shape, ri > pitch ? squircleExponent(easedRoundness(buf.roundness!, ri, pitch)) : n, false)
  }
  for (const [key, path] of groups) {
    ctx.globalAlpha = (key % (STEPS + 1)) / STEPS
    ctx.fillStyle = buf.palette[Math.floor(key / (STEPS + 1))]
    ctx.fill(path)
  }
  ctx.globalAlpha = 1
  return groups.size
}

// `renderSplit`'s scratch, grown as needed and reused across frames (#434): no map, array or closure a frame, only paths
/** Per dot: its fill slot (−1 = not drawn). `members`: the dots of the fills that split, slot by slot, in dot order. */
let slotOfDot = new Int32Array(0), members = new Int32Array(0)
/** Per fill key: its slot this frame (−1 = none). */
let slotOfKey = new Int32Array(0)
/** Per slot (in the order its first dot comes): its key, dot count, end in `members` once filled, and its one path if it doesn't split. */
const slotKey: number[] = [], slotCount: number[] = [], slotEnd: number[] = [], onePath: ((PathSink & Path2D) | undefined)[] = [], cutPaths: (PathSink & Path2D)[] = []
let slots = 0
const transform: number[] = []
// the frame being drawn, for `traceDot` and `halfOfDot` (set and cleared by `renderSplit`)
let fb: DotBuffer | undefined, fExt: typeof shapeExt.bufferDot, fHalf: typeof shapeExt.bufferHalf, fN = 2, fPitch = Infinity
function traceDot(p: PathSink, i: number): void {
  const b = fb!, ri = b.r[i]
  if (!(fExt && fExt(p, b, i))) addDotShape(p, b.x[i], b.y[i], ri, b.shape, ri > fPitch ? squircleExponent(easedRoundness(b.roundness!, ri, fPitch)) : fN, false)
}
/** A box about each dot that holds its outline: the squares hook's, or the plain dot's (its radius). */
function halfOfDot(i: number, out: Float64Array): void {
  if (fHalf) fHalf(fb!, i, out); else out[0] = out[1] = fb!.r[i]
}

/** `renderCanvasBuffer` with big fills split (`m`: the canvas's scale and offset); same fill order, same sub-paths. */
function renderSplit(ctx: Ctx, buf: DotBuffer, makePath: MakePath, split: number, m: readonly number[]): number {
  const { r, opacity, tone, shape } = buf
  fb = buf; fExt = (buf.join && shapeExt.bufferDot) || undefined; fHalf = fExt && shapeExt.bufferHalf
  fN = shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2; fPitch = shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
  if (slotOfDot.length < buf.n) { const c = Math.max(buf.n, slotOfDot.length * 2); slotOfDot = new Int32Array(c); members = new Int32Array(c) }
  for (let s = 0; s < slots; s++) slotOfKey[slotKey[s]] = -1
  slots = 0
  // fills in the order their first dot comes (as above), with their dot counts
  for (let i = 0; i < buf.n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) { slotOfDot[i] = -1; continue }
    const key = tone[i] * (STEPS + 1) + Math.round(Math.min(1, oi) * STEPS)
    if (key >= slotOfKey.length) { const old = slotOfKey; slotOfKey = new Int32Array(Math.max(key + 1, old.length * 2)).fill(-1); slotOfKey.set(old) }
    let s = slotOfKey[key]
    if (s < 0) { s = slotOfKey[key] = slots++; slotKey[s] = key; slotCount[s] = 0 }
    slotCount[s]++; slotOfDot[i] = s
  }
  // a big fill's dots go to its run of `members`; a small fill gets its path, traced in dot order
  for (let s = 0, at = 0; s < slots; s++) {
    if (slotCount[s] >= SPLIT_MIN) { slotEnd[s] = at; at += slotCount[s]; onePath[s] = undefined } else onePath[s] = makePath()
  }
  for (let i = 0; i < buf.n; i++) {
    const s = slotOfDot[i]
    if (s < 0) continue
    const p = onePath[s]
    if (p) traceDot(p, i); else members[slotEnd[s]++] = i
  }
  let fills = 0
  for (let s = 0; s < slots; s++) {
    const key = slotKey[s], p = onePath[s]
    if (!p) splitFill(members, slotEnd[s] - slotCount[s], slotCount[s], buf.x, buf.y, halfOfDot, traceDot, m, makePath, split, cutPaths)
    ctx.globalAlpha = (key % (STEPS + 1)) / STEPS
    ctx.fillStyle = buf.palette[Math.floor(key / (STEPS + 1))]
    if (p) { ctx.fill(p); fills++; onePath[s] = undefined; continue }
    for (let k = 0; k < cutPaths.length; k++) ctx.fill(cutPaths[k])
    fills += cutPaths.length; cutPaths.fill(undefined!)
  }
  ctx.globalAlpha = 1
  fb = fExt = fHalf = undefined
  return fills
}
