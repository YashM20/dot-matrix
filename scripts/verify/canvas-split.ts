/**
 * Tile-split fill checks for `pnpm verify` (#434, src/engine/renderer/canvasSplit.ts). A split fill must draw what the
 * one fill drew: every dot once, and no device pixel reached from two of its fills (else an edge pixel blends twice).
 * Checked on every squares card at two times and three canvas transforms, by brute force over every pair of dots in
 * different fills, with boxes from the traced outlines (no margin: touching boxes fail). Chrome's pixels for the split
 * against the one fill are compared by the `squares` probe (scripts/squares-browser.ts).
 *
 *   npx tsx scripts/verify/canvas-split.ts
 */
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { renderCanvasBuffer } from '../../src/engine/renderer/canvasBuffer'
import { axisTransform, splitFill, SPLIT_DEFAULT, SPLIT_MIN } from '../../src/engine/renderer/canvasSplit'
import { addDotShape, type PathSink } from '../../src/engine/renderer/canvasRenderer'
import { shapeExt } from '../../src/engine/renderer/ext'
import { easedRoundness, squircleExponent } from '../../src/engine/renderer/shapePath'
import { installSquares } from '../../src/engine/squares'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { withChrome } from '../../src/widgets'
import { squaresBoard } from '../../src/widgets/boards/squares'
import { theme } from '../lib/stats'
import type { Assert } from '../lib/check'

/** A path that records its commands, and the box of the points of each dot traced into it. */
class Rec implements PathSink {
  cmds: string[] = []
  moveTo(x: number, y: number) { this.cmds.push(`M${x},${y}`) }
  lineTo(x: number, y: number) { this.cmds.push(`L${x},${y}`) }
  arcTo(a: number, b: number, c: number, d: number, r: number) { this.cmds.push(`T${a},${b},${c},${d},${r}`) }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) { this.cmds.push(`C${a},${b},${c},${d},${x},${y}`) }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) { this.cmds.push(`A${x},${y},${r},${a0},${a1},${!!ccw}`) }
  rect(x: number, y: number, w: number, h: number) { this.cmds.push(`R${x},${y},${w},${h}`) }
  closePath() { this.cmds.push('Z') }
}
/** Device-pixel box of one dot's outline (x0, y0, x1, y1: pixels [x0, x1) × [y0, y1)), from its recorded points. */
function pixelBox(cmds: string[], m: readonly number[]): number[] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const add = (x: number, y: number, r = 0) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r) }
  for (const c of cmds) {
    const v = c.slice(1).split(',').map(Number)
    if (c[0] === 'A') add(v[0], v[1], Math.abs(v[2]))
    else if (c[0] === 'R') { add(v[0], v[1]); add(v[0] + v[2], v[1] + v[3]) }
    else for (let k = 0; k + 1 < v.length; k += 2) if (!(c[0] === 'T' && k === 4)) add(v[k], v[k + 1])
  }
  return [Math.floor(x0 * m[0] + m[2]), Math.floor(y0 * m[1] + m[3]), Math.ceil(x1 * m[0] + m[2]), Math.ceil(y1 * m[1] + m[3])]
}
const ctxAt = (m: number[]) => ({ fill() {}, globalAlpha: 1, fillStyle: '', getTransform: () => ({ a: m[0], b: 0, c: 0, d: m[1], e: m[2], f: m[3] }) })

/** The split of one buffer's big fills at transform m: [fills, dots in big fills, problems]. */
function splitOf(buf: DotBuffer, m: number[]): { fills: number; dots: number; bad: string[] } {
  // (the renderer splits squares frames only: their channels present)
  if (!buf.join) return { fills: 0, dots: 0, bad: [] }
  const trace = (p: PathSink, i: number) => { if (!(shapeExt.bufferDot?.(p, buf, i))) addDotShape(p, buf.x[i], buf.y[i], buf.r[i], buf.shape, 2, false) }
  const groups = new Map<number, number[]>()
  for (let i = 0; i < buf.n; i++) if (buf.r[i] > 0 && buf.opacity[i] > 0) {
    const k = buf.tone[i] * 1001 + Math.round(Math.min(1, buf.opacity[i]) * 1000), g = groups.get(k)
    if (g) g.push(i); else groups.set(k, [i])
  }
  let fills = 0, dots = 0
  const bad: string[] = []
  for (const idx of groups.values()) {
    if (idx.length < SPLIT_MIN) continue
    // which fill each dot went to
    const fillOf = new Map<number, number>(), made: Rec[] = [], half = new Float64Array(2)
    const paths = splitFill(Int32Array.from(idx), 0, idx.length, buf.x, buf.y, (i, out) => shapeExt.bufferHalf!(buf, i, out), (p, i) => {
      if (fillOf.has(i)) bad.push(`dot ${i} drawn twice`)
      fillOf.set(i, made.indexOf(p as Rec)); trace(p, i)
    }, m, () => { const r = new Rec(); made.push(r); return r })
    fills += paths.length; dots += idx.length
    if (fillOf.size !== idx.length) bad.push(`${idx.length - fillOf.size} dots not drawn`)
    // the traced outline's pixels, which the hook's box must hold
    const box = idx.map(i => { const r = new Rec(); trace(r, i); return pixelBox(r.cmds, m) })
    idx.forEach((i, a) => {
      shapeExt.bufferHalf!(buf, i, half)
      const [x0, y0, x1, y1] = box[a]
      if (bad.length < 4 && (x0 < Math.floor((buf.x[i] - half[0]) * m[0] + m[2]) || x1 > Math.ceil((buf.x[i] + half[0]) * m[0] + m[2]) || y0 < Math.floor((buf.y[i] - half[1]) * m[1] + m[3]) || y1 > Math.ceil((buf.y[i] + half[1]) * m[1] + m[3])))
        bad.push(`dot ${i}: its outline leaves the bufferHalf box`)
    })
    // every device pixel a dot's box covers, owned by one fill
    const gx = Math.min(...box.map(b => b[0])), gy = Math.min(...box.map(b => b[1])), w = Math.max(...box.map(b => b[2])) - gx, h = Math.max(...box.map(b => b[3])) - gy
    const owner = new Int32Array(w * h).fill(-1)
    for (let a = 0; a < idx.length; a++) {
      const [x0, y0, x1, y1] = box[a], f = fillOf.get(idx[a])!
      let clash = -1
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y - gy) * w + x - gx; if (owner[o] >= 0 && owner[o] !== f) clash = owner[o]; owner[o] = f }
      if (clash >= 0 && bad.length < 4) bad.push(`dot ${idx[a]} (fill ${f}) shares a pixel with fill ${clash}`)
    }
  }
  return { fills, dots, bad }
}

/**
 * The fills `renderCanvasBuffer` must issue for `buf` at transform m, in order (`fillStyle|alpha|commands` each),
 * built from fresh maps and arrays: a reference for the renderer's per-frame scratch, which it reuses across frames.
 */
function expectedFills(buf: DotBuffer, m: number[], split: number): string {
  const ext = buf.join && shapeExt.bufferDot, n = buf.shape === 'squircle' ? squircleExponent(buf.roundness ?? 0) : 2, pitch = buf.shape === 'squircle' && buf.roundness ? buf.pitch ?? Infinity : Infinity
  const trace = (p: PathSink, i: number) => { const r = buf.r[i]; if (!(ext && ext(p, buf, i))) addDotShape(p, buf.x[i], buf.y[i], r, buf.shape, r > pitch ? squircleExponent(easedRoundness(buf.roundness!, r, pitch)) : n, false) }
  const groups = new Map<number, number[]>(), out: string[] = []
  for (let i = 0; i < buf.n; i++) if (buf.r[i] > 0 && buf.opacity[i] > 0) {
    const k = buf.tone[i] * 1001 + Math.round(Math.min(1, buf.opacity[i]) * 1000), g = groups.get(k)
    if (g) g.push(i); else groups.set(k, [i])
  }
  for (const [k, idx] of groups) {
    const one = () => { const r = new Rec(); for (const i of idx) trace(r, i); return [r] }
    const paths = split > 0 && buf.join && idx.length >= SPLIT_MIN ? splitFill(Int32Array.from(idx), 0, idx.length, buf.x, buf.y, (i, o) => shapeExt.bufferHalf!(buf, i, o), trace, m, () => new Rec(), split) : one()
    for (const p of paths) out.push(`${buf.palette[Math.floor(k / 1001)]}|${(k % 1001) / 1000}|${p.cmds.join(' ')}`)
  }
  return out.join('\n')
}
/** What `renderCanvasBuffer` issues, in the format of `expectedFills`. */
function drawnFills(buf: DotBuffer, m: number[], split: number): string {
  const out: string[] = [], ctx = { ...ctxAt(m), fill(p: Rec) { out.push(`${ctx.fillStyle}|${ctx.globalAlpha}|${p.cmds.join(' ')}`) } }
  renderCanvasBuffer(ctx as never, buf, () => new Rec() as never, split)
  return out.join('\n')
}

export function canvasSplitChecks(assert: Assert) {
  installSquares()
  const SCALES = [[1.25, 1.25, 0, 0], [3, 3, 0, 0], [1.5, 1.5, 7.5, -4.5]]
  const bad: string[] = []
  let ammann = Infinity, same = true, off = true, ordered = 0, frames = 0
  for (const p of squaresBoard) for (const t of [0, 4.2]) {
    const buf = sampleLayersInto(withChrome(p)({ t, data: { ...p.defaults } }), p.grid, p.style, theme)
    for (const m of SCALES) {
      const s = splitOf(buf, m)
      bad.push(...s.bad.map(b => `${p.id} t ${t} ×${m[0]}: ${b}`))
      if (p.id === 'sq-ammann') ammann = Math.min(ammann, s.fills)
      // the renderer: the same commands with the split as with one fill per group, more fills only where it cut
      const cmds = (split: number) => { const out: string[] = []; const n = renderCanvasBuffer(ctxAt(m), buf, () => { const r = new Rec(); r.cmds = out; return r as never }, split); return { n, key: out.slice().sort().join(';') } }
      const a = cmds(0), b = cmds(256)
      same &&= a.key === b.key && b.n >= a.n && (s.dots > 0 || a.n === b.n)
      off &&= renderCanvasBuffer(ctxAt(m), buf, () => new Rec() as never) === a.n
      for (const split of [0, 256]) { frames++; if (drawnFills(buf, m, split) === expectedFills(buf, m, split)) ordered++ }
    }
  }
  assert('canvas split: no device pixel reached from two fills of one split, every dot drawn once (squares board, t 0 / 4.2, ×1.25 / 3 / 1.5 with an offset)', !bad.length, bad.slice(0, 4).join('; '))
  assert('canvas split: the renderer draws the same sub-paths with and without the split', same)
  assert('canvas split: sq-ammann\'s big fills split (at least 8 fills at every time and scale)', ammann >= 8, `${ammann} fills`)
  // the board drawn card after card, so a slot or path left over from the frame before would show (#434)
  assert('canvas split: the renderer issues the reference fills in order (colour, opacity, the commands of each path), with and without the split, frame after frame', ordered === frames, `${ordered} / ${frames} frames`)
  // the outline hook without its box hook: one fill (a box from the radius alone could miss a joined seam)
  const am = squaresBoard.find(p => p.id === 'sq-ammann')!, abuf = sampleLayersInto(withChrome(am)({ t: 0, data: { ...am.defaults } }), am.grid, am.style, theme)
  const box = shapeExt.bufferHalf
  delete shapeExt.bufferHalf
  const fills = (split: number) => renderCanvasBuffer(ctxAt(SCALES[0]), abuf, () => new Rec() as never, split), noBox = fills(256) === fills(0)
  shapeExt.bufferHalf = box
  assert('canvas split: no split when bufferDot is installed without bufferHalf (sq-ammann draws one fill per group)', noBox && fills(256) > fills(0))
  // turning the split on (an owner call, #434) changes this assert with SPLIT_DEFAULT in src/engine/renderer/canvasSplit.ts
  assert('canvas split: off by default (the site draws one fill per group until the owner accepts the split, #434)', off && SPLIT_DEFAULT === 0)
  assert('canvas split: needs an axis-aligned transform (none, rotated or flipped = one fill)', !axisTransform({}) && !axisTransform({ getTransform: () => ({ a: 1, b: .5, c: 0, d: 1 }) }) && !axisTransform({ getTransform: () => ({ a: -1, b: 0, c: 0, d: 1 }) }) && !!axisTransform({ getTransform: () => ({ a: 2, b: 0, c: 0, d: 2 }) }))
}

/** A path that draws nothing: the bench reads the renderer's own work, not a path's. */
class NullPath implements PathSink { moveTo() {} lineTo() {} arcTo() {} bezierCurveTo() {} arc() {} rect() {} closePath() {} }

/**
 * `--bench` (#434): the renderer's own cost per frame in Node for each squares card that splits (t 1.3, ×1.25), one fill
 * against the split. Bytes a frame (heap and array buffers) with the outline hook stubbed (so only the renderer's bookkeeping allocates),
 * over 200 frames with no collection inside (`gc` marks a window that had one); µs a frame with the real hook, median
 * of 15 runs of 20 frames. Paths draw nothing: Chrome's fill time is the `card-time` probe's. Run it as
 *   node --expose-gc --min-semi-space-size=128 --max-semi-space-size=128 --import tsx scripts/verify/canvas-split.ts --bench
 */
async function bench() {
  installSquares()
  const gc = (globalThis as { gc?: () => void }).gc, { PerformanceObserver } = await import('node:perf_hooks')
  let gcs = 0
  const obs = new PerformanceObserver(l => { gcs += l.getEntries().length }); obs.observe({ entryTypes: ['gc'] })
  const settle = () => new Promise(r => setTimeout(r, 20)), ctx = ctxAt([1.25, 1.25, 0, 0]), make = () => new NullPath() as never
  const hook = shapeExt.bufferDot!, stub = () => true
  const bytes = async (buf: DotBuffer, split: number) => {
    shapeExt.bufferDot = stub
    for (let k = 0; k < 100; k++) renderCanvasBuffer(ctx, buf, make, split)
    gc?.(); await settle()
    const used = () => { const u = process.memoryUsage(); return u.heapUsed + u.arrayBuffers }, g0 = gcs, h0 = used()
    for (let k = 0; k < 200; k++) renderCanvasBuffer(ctx, buf, make, split)
    const h1 = used()
    shapeExt.bufferDot = hook; await settle()
    return `${Math.round((h1 - h0) / 200)}${gcs === g0 ? '' : ' gc'}`
  }
  const micros = (buf: DotBuffer, split: number) => {
    const runs: number[] = []
    for (let r = 0; r < 16; r++) { const t0 = performance.now(); for (let k = 0; k < 20; k++) renderCanvasBuffer(ctx, buf, make, split); runs.push((performance.now() - t0) / 20 * 1000) }
    return runs.sort((a, b) => a - b).slice(1)[7].toFixed(0)
  }
  console.log(`card          fills    B/frame one / split    µs/frame one / split${gc ? '' : '   (no --expose-gc: bytes are rough)'}`)
  for (const p of squaresBoard) {
    const buf = sampleLayersInto(withChrome(p)({ t: 1.3, data: { ...p.defaults } }), p.grid, p.style, theme)
    const fills = [0, 256].map(s => renderCanvasBuffer(ctx, buf, make, s))
    if (fills[0] === fills[1]) continue
    const b0 = await bytes(buf, 0), b1 = await bytes(buf, 256)
    console.log(`${p.id.padEnd(13)} ${`${fills[0]}→${fills[1]}`.padEnd(8)} ${b0.padStart(10)} / ${b1.padEnd(10)} ${micros(buf, 0).padStart(10)} / ${micros(buf, 256)}`)
  }
  obs.disconnect()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  if (process.argv.includes('--bench')) await bench()
  else {
    const { assert, done } = (await import('../lib/check')).checker('canvas-split')
    canvasSplitChecks(assert)
    done()
  }
}
