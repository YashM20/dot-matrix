import type { DotBuffer } from '../buffer/dotBuffer'
import type { JointGeom } from '../types'
import { addDotShape, type PathSink } from './canvasRenderer'
import { easedRoundness, squircleExponent } from './shapePath'
import { shapeExt } from './ext'
import { axisTransform, splitFill, SPLIT_DEFAULT, SPLIT_MIN } from './canvasSplit'

/** Opacity buckets per fill (same 1/1000 bucketing as `renderCanvas`). */
const STEPS = 1000
type Ctx = Pick<CanvasRenderingContext2D, 'fill' | 'globalAlpha' | 'fillStyle'> & { getTransform?: () => DOMMatrix2DInit }
export type DirtyCtx = Ctx & Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'setTransform' | 'beginPath' | 'rect' | 'clip' | 'clearRect'>
export type DirtyRect = readonly [number, number, number, number]
type MakePath = () => PathSink & Path2D
const newPath: MakePath = () => new Path2D()
const tmpHalf = new Float64Array(2)

/** Per buffer: first-seen fill-key order from its last render, to verify shared-key draw order on dirty updates. */
const drawnOrder = new WeakMap<DotBuffer, number[]>()

function sameRelativeOrder(prevOrder: readonly number[]): boolean {
  let last = -1
  for (let i = 0; i < prevOrder.length; i++) {
    const k = prevOrder[i], pos = k < slotOfKey.length ? slotOfKey[k] : -1
    if (pos < 0) continue
    if (pos < last) return false
    last = pos
  }
  return true
}

function recordOrder(buf: DotBuffer): void {
  const order = new Array<number>(slots)
  for (let s = 0; s < slots; s++) order[s] = slotKey[s]
  drawnOrder.set(buf, order)
}

/**
 * Draw a `DotBuffer` straight from its arrays: one `Path2D` and one `fill()` per (tone, opacity step),
 * with an integer key per dot (no string or object per dot) and open sub-paths (fill closes them). Pixel-identical batching to `renderCanvas`
 * (a quantized UI card is tones × quantize steps fills, ≤ 30). Returns the number of fills.
 * `split` > 0 (off by default, `SPLIT_DEFAULT`): on a squares frame, cut a fill of `SPLIT_MIN` dots or more into fills
 * of about `split` dots whose device pixels never meet (src/engine/renderer/canvasSplit.ts, #434). It needs the
 * canvas's transform (`getTransform`, no rotation), else one fill. `makePath` is injectable for headless counting.
 * `clip`: optional logical-px rectangle `[x0, y0, x1, y1]`; only dots whose outline box overlaps it are traced, while
 * slot draw order stays identical to a full draw (#750). When `prevOrder` is supplied and shared keys changed draw
 * order, aborts before issuing any fill and returns `-1` so the caller can fall back to a full redraw.
 */
export function renderCanvasBuffer(ctx: Ctx, buf: DotBuffer, makePath: MakePath = newPath, split = SPLIT_DEFAULT, clip?: DirtyRect, prevOrder?: readonly number[]): number {
  // (a squares frame whose outline hook came without its box hook draws one fill: a box from the radius alone could miss a joined seam)
  const m = split > 0 && buf.join && (!shapeExt.bufferDot || shapeExt.bufferHalf) ? axisTransform(ctx, transform) : undefined
  if (m) return renderSplit(ctx, buf, makePath, split, m, clip, prevOrder)
  const { x, y, r, opacity, tone } = buf
  setupTrace(buf)
  for (let s = 0; s < slots; s++) slotOfKey[slotKey[s]] = -1
  slots = 0
  const cx0 = clip ? clip[0] : 0, cy0 = clip ? clip[1] : 0, cx1 = clip ? clip[2] : 0, cy1 = clip ? clip[3] : 0
  for (let i = 0; i < buf.n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) continue
    const key = tone[i] * (STEPS + 1) + Math.round((oi < 1 ? oi : 1) * STEPS)
    if (key >= slotOfKey.length) growKeys(key)
    let s = slotOfKey[key]
    if (s < 0) { s = slotOfKey[key] = slots++; slotKey[s] = key; onePath[s] = undefined }
    if (clip) {
      let hx = ri, hy = ri
      if (fHalf) { fHalf(buf, i, tmpHalf); hx = tmpHalf[0]; hy = tmpHalf[1] }
      const xi = x[i], yi = y[i]
      if (xi + hx < cx0 || xi - hx > cx1 || yi + hy < cy0 || yi - hy > cy1) continue
    }
    traceDot((onePath[s] ??= makePath()), i)
  }
  fb = fExt = fHalf = undefined
  if (prevOrder && !sameRelativeOrder(prevOrder)) {
    for (let s = 0; s < slots; s++) onePath[s] = undefined
    return -1
  }
  recordOrder(buf)
  let fills = 0
  for (let s = 0; s < slots; s++) {
    const p = onePath[s]
    if (!p) continue
    const key = slotKey[s]
    ctx.globalAlpha = (key % (STEPS + 1)) / STEPS
    ctx.fillStyle = buf.palette[Math.floor(key / (STEPS + 1))]
    ctx.fill(p)
    onePath[s] = undefined
    fills++
  }
  ctx.globalAlpha = 1
  return fills
}

/**
 * `renderCanvasBuffer` in slices (#794): `trace(n)` traces about `n` more dots into the frame's paths and is true while
 * dots remain; `fill(ctx)` then fills them, one fill per (tone, opacity step) in the order their first dot comes, as
 * `renderCanvasBuffer` does: the same sub-paths in the same fills, so the same pixels. Its slot table and paths are its
 * own, so other frames may draw between slices; `buf` must stay as it is until the fill. A frame that would split its
 * fills (`splits`) draws through `renderCanvasBuffer` instead.
 */
export function renderBufferSteps(buf: DotBuffer, makePath: MakePath = newPath): { trace: (n: number) => boolean; fill: (ctx: Ctx) => number } {
  const keys: number[] = [], paths: (PathSink & Path2D)[] = [], slotOf = new Map<number, number>()
  let i = 0
  return {
    trace(n) {
      const { r, opacity, tone } = buf, end = Math.min(buf.n, i + Math.max(1, n))
      setupTrace(buf)
      for (; i < end; i++) {
        const ri = r[i], oi = opacity[i]
        if (!(ri > 0) || !(oi > 0)) continue
        const key = tone[i] * (STEPS + 1) + Math.round((oi < 1 ? oi : 1) * STEPS)
        let s = slotOf.get(key)
        if (s === undefined) { slotOf.set(key, (s = keys.length)); keys.push(key); paths.push(makePath()) }
        traceDot(paths[s], i)
      }
      fb = fExt = fHalf = undefined
      return i < buf.n
    },
    fill(ctx) {
      for (let s = 0; s < keys.length; s++) {
        ctx.globalAlpha = (keys[s] % (STEPS + 1)) / STEPS
        ctx.fillStyle = buf.palette[Math.floor(keys[s] / (STEPS + 1))]
        ctx.fill(paths[s])
      }
      ctx.globalAlpha = 1
      return keys.length
    },
  }
}
/** Would `renderCanvasBuffer(ctx, buf, …, split)` split this frame's fills (a squares frame, `split` on)? */
export const splits = (buf: DotBuffer, split: number): boolean => split > 0 && !!buf.join && (!shapeExt.bufferDot || !!shapeExt.bufferHalf)

/** Per-frame dot tracer and half-height reader for `buf` (shared with strip-banded rasterization, `./canvasBands.ts`). */
export function bufferTracer(buf: DotBuffer): { trace: (p: PathSink, i: number) => void; halfY: (i: number) => number } {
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

// `renderSplit`'s scratch, grown as needed and reused across frames (#434): no map, array or closure a frame, only paths
/** Per dot: its fill slot (−1 = not drawn). `members`: the dots of the fills that split, slot by slot, in dot order. */
let slotOfDot = new Int32Array(0), members = new Int32Array(0)
/** Per fill key: its slot this frame (−1 = none). */
let slotOfKey = new Int32Array(0)
function growKeys(key: number): void {
  const old = slotOfKey
  slotOfKey = new Int32Array(Math.max(key + 1, old.length * 2)).fill(-1)
  slotOfKey.set(old)
}
/** Per slot (in the order its first dot comes): its key, dot count, end in `members` once filled, and its one path if it doesn't split. */
const slotKey: number[] = [], slotCount: number[] = [], slotEnd: number[] = [], onePath: ((PathSink & Path2D) | undefined)[] = [], cutPaths: (PathSink & Path2D)[] = []
let slots = 0
const transform: number[] = []
// the frame being drawn, for `traceDot` and `halfOfDot` (set and cleared by `renderCanvasBuffer` / `renderSplit`)
let fb: DotBuffer | undefined, fExt: typeof shapeExt.bufferDot, fHalf: typeof shapeExt.bufferHalf, fN = 2, fPitch = Infinity
function setupTrace(buf: DotBuffer): void {
  const { shape } = buf
  fb = buf; fExt = (buf.join && shapeExt.bufferDot) || undefined; fHalf = fExt && shapeExt.bufferHalf
  fN = shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2; fPitch = shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
}
function traceDot(p: PathSink, i: number): void {
  const b = fb!, ri = b.r[i]
  if (!(fExt && fExt(p, b, i))) addDotShape(p, b.x[i], b.y[i], ri, b.shape, ri > fPitch ? squircleExponent(easedRoundness(b.roundness!, ri, fPitch)) : fN, false)
}
/** A box about each dot that holds its outline: the squares hook's, or the plain dot's (its radius). */
function halfOfDot(i: number, out: Float64Array): void {
  if (fHalf) fHalf(fb!, i, out); else out[0] = out[1] = fb!.r[i]
}

/** `renderCanvasBuffer` with big fills split (`m`: the canvas's scale and offset); same fill order, same sub-paths. */
function renderSplit(ctx: Ctx, buf: DotBuffer, makePath: MakePath, split: number, m: readonly number[], clip?: DirtyRect, prevOrder?: readonly number[]): number {
  const { x, y, r, opacity, tone } = buf
  setupTrace(buf)
  if (slotOfDot.length < buf.n) { const c = Math.max(buf.n, slotOfDot.length * 2); slotOfDot = new Int32Array(c); members = new Int32Array(c) }
  for (let s = 0; s < slots; s++) slotOfKey[slotKey[s]] = -1
  slots = 0
  const cx0 = clip ? clip[0] : 0, cy0 = clip ? clip[1] : 0, cx1 = clip ? clip[2] : 0, cy1 = clip ? clip[3] : 0
  // fills in the order their first dot comes (as above), with their dot counts
  for (let i = 0; i < buf.n; i++) {
    const ri = r[i], oi = opacity[i]
    if (!(ri > 0) || !(oi > 0)) { slotOfDot[i] = -1; continue }
    const key = tone[i] * (STEPS + 1) + Math.round(Math.min(1, oi) * STEPS)
    if (key >= slotOfKey.length) growKeys(key)
    let s = slotOfKey[key]
    if (s < 0) { s = slotOfKey[key] = slots++; slotKey[s] = key; slotCount[s] = 0 }
    if (clip) {
      let hx = ri, hy = ri
      if (fHalf) { fHalf(buf, i, tmpHalf); hx = tmpHalf[0]; hy = tmpHalf[1] }
      const xi = x[i], yi = y[i]
      if (xi + hx < cx0 || xi - hx > cx1 || yi + hy < cy0 || yi - hy > cy1) { slotOfDot[i] = -1; continue }
    }
    slotCount[s]++; slotOfDot[i] = s
  }
  if (prevOrder && !sameRelativeOrder(prevOrder)) { fb = fExt = fHalf = undefined; return -1 }
  recordOrder(buf)
  // a big fill's dots go to its run of `members`; a small fill gets its path, traced in dot order
  for (let s = 0, at = 0; s < slots; s++) {
    if (slotCount[s] >= SPLIT_MIN) { slotEnd[s] = at; at += slotCount[s]; onePath[s] = undefined }
    else onePath[s] = slotCount[s] > 0 ? makePath() : undefined
  }
  for (let i = 0; i < buf.n; i++) {
    const s = slotOfDot[i]
    if (s < 0) continue
    const p = onePath[s]
    if (p) traceDot(p, i); else members[slotEnd[s]++] = i
  }
  let fills = 0
  for (let s = 0; s < slots; s++) {
    if (slotCount[s] === 0) continue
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

function sameJoints(a: JointGeom[] | undefined, b: JointGeom[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i]
    if (p.hx !== q.hx || p.hy !== q.hy || p.ro !== q.ro || p.ri !== q.ri || p.seam !== q.seam || p.ox !== q.ox || p.oy !== q.oy) return false
  }
  return true
}

function sameDotRest(a: DotBuffer, ia: number, b: DotBuffer, ib: number, ext: boolean): boolean {
  const va = a.r[ia] > 0 && a.opacity[ia] > 0, vb = b.r[ib] > 0 && b.opacity[ib] > 0
  if (!va && !vb) return true
  if (va !== vb) return false
  if (a.r[ia] !== b.r[ib] || a.opacity[ia] !== b.opacity[ib] || a.tone[ia] !== b.tone[ib]) return false
  if (ext) {
    if (a.join![ia] !== b.join![ib] || a.form![ia] !== b.form![ib] || a.aspect![ia] !== b.aspect![ib]) return false
  }
  return true
}

function sameDot(a: DotBuffer, ia: number, b: DotBuffer, ib: number, ext: boolean): boolean {
  return a.x[ia] === b.x[ib] && a.y[ia] === b.y[ib] && sameDotRest(a, ia, b, ib, ext)
}

/**
 * Tight logical-px bounding box `[x0, y0, x1, y1]` covering every dot that differs between `a` and `b` (#750).
 * Returns `'same'` when no visible dot differs, or `'full'` when frame-level rendering state changed.
 */
export function diffDotBuffers(a: DotBuffer, b: DotBuffer): 'same' | 'full' | DirtyRect {
  if (a.shape !== b.shape || a.roundness !== b.roundness || a.pitch !== b.pitch || a.cols !== b.cols || a.rows !== b.rows) return 'full'
  if (a.palette !== b.palette) {
    if (a.palette.length !== b.palette.length) return 'full'
    for (let i = 0; i < a.palette.length; i++) if (a.palette[i] !== b.palette[i]) return 'full'
  }
  const hasExt = !!(a.join || b.join)
  if (hasExt) {
    if (!a.join || !b.join || !shapeExt.bufferHalf || !sameJoints(a.joints, b.joints)) return 'full'
  }
  const minN = Math.min(a.n, b.n)
  let p = 0
  while (p < minN && sameDot(a, p, b, p, hasExt)) p++
  if (p === a.n && p === b.n) return 'same'

  const half = hasExt ? shapeExt.bufferHalf! : undefined
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const mark = (buf: DotBuffer, i: number) => {
    const ri = buf.r[i]
    if (!(ri > 0) || !(buf.opacity[i] > 0)) return
    let hx = ri, hy = ri
    if (half) { half(buf, i, tmpHalf); hx = tmpHalf[0]; hy = tmpHalf[1] }
    const xi = buf.x[i], yi = buf.y[i]
    if (xi - hx < x0) x0 = xi - hx
    if (yi - hy < y0) y0 = yi - hy
    if (xi + hx > x1) x1 = xi + hx
    if (yi + hy > y1) y1 = yi + hy
  }

  if (a.baseStart !== undefined && b.baseStart !== undefined) {
    // 1) lattice / site prefix before the base grid
    const ab = a.baseStart, bb = b.baseStart
    let lp = Math.min(p, ab, bb), lsa = ab - 1, lsb = bb - 1
    while (lsa >= lp && lsb >= lp && sameDot(a, lsa, b, lsb, hasExt)) { lsa--; lsb-- }
    for (let i = lp; i <= lsa; i++) mark(a, i)
    for (let i = lp; i <= lsb; i++) mark(b, i)
    // 2) base card grid: strictly increasing (y, x) order, so a two-pointer merge handles insertions and deletions
    let ia = p > ab && ab === bb ? p : ab, ib = p > bb && ab === bb ? p : bb
    let sa = a.n - 1, sb = b.n - 1
    while (sa >= ia && sb >= ib && sameDot(a, sa, b, sb, hasExt)) { sa--; sb-- }
    while (ia <= sa && ib <= sb) {
      const ay = a.y[ia], by = b.y[ib]
      if (ay === by) {
        const ax = a.x[ia], bx = b.x[ib]
        if (ax === bx) {
          if (!sameDotRest(a, ia, b, ib, hasExt)) { mark(a, ia); mark(b, ib) }
          ia++; ib++
        } else if (ax < bx) mark(a, ia++)
        else mark(b, ib++)
      } else if (ay < by) mark(a, ia++)
      else mark(b, ib++)
    }
    while (ia <= sa) mark(a, ia++)
    while (ib <= sb) mark(b, ib++)
  } else {
    let sa = a.n - 1, sb = b.n - 1
    while (sa >= p && sb >= p && sameDot(a, sa, b, sb, hasExt)) { sa--; sb-- }
    for (let i = p; i <= sa; i++) mark(a, i)
    for (let i = p; i <= sb; i++) mark(b, i)
  }
  return x0 <= x1 && y0 <= y1 ? [x0, y0, x1, y1] : 'same'
}

/**
 * Draw `buf` onto a canvas that currently holds `prev`, updating only the integer device-pixel box that changed (#750).
 * Identical frames return 0 without clearing or tracing. Pixels outside the dirty box are untouched; inside it, every
 * dot overlapping the box is drawn in full-frame order, giving pixel-identical output to a full clear + redraw.
 */
export function renderCanvasDirty(
  ctx: DirtyCtx, buf: DotBuffer, prev: DotBuffer | undefined,
  width: number, height: number, scale: number, makePath: MakePath = newPath, split = SPLIT_DEFAULT,
): number {
  const diff = prev ? diffDotBuffers(prev, buf) : 'full'
  if (diff === 'same') {
    const po = prev && drawnOrder.get(prev)
    if (po) drawnOrder.set(buf, po)
    return 0
  }
  const prevOrder = prev ? drawnOrder.get(prev) : undefined
  if (diff !== 'full' && prevOrder) {
    const cw = Math.round(width * scale), ch = Math.round(height * scale)
    const px0 = Math.max(0, Math.floor(diff[0] * scale) - 1), py0 = Math.max(0, Math.floor(diff[1] * scale) - 1)
    const px1 = Math.min(cw, Math.ceil(diff[2] * scale) + 1), py1 = Math.min(ch, Math.ceil(diff[3] * scale) + 1)
    if (px1 <= px0 || py1 <= py0) { drawnOrder.set(buf, prevOrder); return 0 }
    if ((px1 - px0) * (py1 - py0) < cw * ch * 0.65) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.beginPath()
      ctx.rect(px0, py0, px1 - px0, py1 - py0)
      ctx.clip()
      ctx.clearRect(px0, py0, px1 - px0, py1 - py0)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      const fills = renderCanvasBuffer(ctx, buf, makePath, split, [px0 / scale, py0 / scale, px1 / scale, py1 / scale], prevOrder)
      ctx.restore()
      if (fills >= 0) return fills
    }
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, width, height)
  return renderCanvasBuffer(ctx, buf, makePath, split)
}
