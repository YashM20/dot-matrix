import type { DotBuffer } from '../buffer/dotBuffer'
import { addDotShape, type PathSink } from './canvasRenderer'
import { easedRoundness, squircleExponent } from './shapePath'
import { shapeExt } from './ext'
import { axisTransform, splitFill, SPLIT_CHUNK, SPLIT_MIN } from './canvasSplit'

/** Opacity buckets per fill (same 1/1000 bucketing as `renderCanvas`). */
const STEPS = 1000
type Ctx = Pick<CanvasRenderingContext2D, 'fill' | 'globalAlpha' | 'fillStyle'> & { getTransform?: () => DOMMatrix2DInit }
/** Fill key per dot (−1 = not drawn), reused across frames. */
let keys = new Int32Array(0)

/**
 * Draw a `DotBuffer` straight from its arrays: one `Path2D` and one `fill()` per (tone, opacity step),
 * with an integer key per dot (no string or object per dot) and open sub-paths (fill closes them). Pixel-identical batching to `renderCanvas`
 * (a quantized UI card is tones × quantize steps fills, ≤ 30). Returns the number of fills.
 * On a squares frame (its channels present) a fill of `SPLIT_MIN` dots or more is cut into fills of about `split`
 * dots whose device pixels never meet, the same pixels drawn faster (src/engine/renderer/canvasSplit.ts, #434);
 * `split` 0 keeps one fill. It needs the canvas's transform (`getTransform`, no rotation), else one fill.
 * `makePath` is injectable for headless counting.
 */
export function renderCanvasBuffer(ctx: Ctx, buf: DotBuffer, makePath: () => PathSink & Path2D = () => new Path2D(), split = SPLIT_CHUNK): number {
  const { x, y, r, opacity, tone, shape } = buf, ext = buf.join && shapeExt.bufferDot
  const n = shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2, pitch = shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
  // squares channels (absent on classic frames): the hook draws joined cells and per-dot roundness
  const trace = (p: PathSink, i: number) => { if (!(ext && ext(p, buf, i))) addDotShape(p, x[i], y[i], r[i], shape, r[i] > pitch ? squircleExponent(easedRoundness(buf.roundness!, r[i], pitch)) : n, false) }
  // a box about each dot that holds its outline, for the split: the squares hook's, or the plain dot's (its radius)
  const half = ext && shapeExt.bufferHalf, halfOf = (i: number, out: Float64Array) => { if (half) half(buf, i, out); else out[0] = out[1] = r[i] }
  if (keys.length < buf.n) keys = new Int32Array(Math.max(buf.n, keys.length * 2))
  // fills in the order their first dot comes (as `renderCanvas`), with their dot counts
  const count = new Map<number, number>()
  for (let i = 0; i < buf.n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) { keys[i] = -1; continue }
    const key = tone[i] * (STEPS + 1) + Math.round(Math.min(1, oi) * STEPS)
    keys[i] = key; count.set(key, (count.get(key) ?? 0) + 1)
  }
  const m = split > 0 && buf.join ? axisTransform(ctx) : undefined
  const one = new Map<number, PathSink & Path2D>(), cut = new Map<number, { idx: Int32Array; n: number }>()
  for (const [key, c] of count) if (m && c >= SPLIT_MIN) cut.set(key, { idx: new Int32Array(c), n: 0 }); else one.set(key, makePath())
  for (let i = 0; i < buf.n; i++) {
    const key = keys[i]
    if (key < 0) continue
    const p = one.get(key)
    if (p) trace(p, i)
    else { const g = cut.get(key)!; g.idx[g.n++] = i }
  }
  let fills = 0
  for (const key of count.keys()) {
    const g = cut.get(key), paths = g ? splitFill(g.idx, g.n, x, y, halfOf, trace, m!, makePath, split) : [one.get(key)!]
    ctx.globalAlpha = (key % (STEPS + 1)) / STEPS
    ctx.fillStyle = buf.palette[Math.floor(key / (STEPS + 1))]
    for (const p of paths) ctx.fill(p)
    fills += paths.length
  }
  ctx.globalAlpha = 1
  return fills
}
