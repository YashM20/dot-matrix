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
    const paths = splitFill(Int32Array.from(idx), idx.length, buf.x, buf.y, (i, out) => shapeExt.bufferHalf!(buf, i, out), (p, i) => {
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

export function canvasSplitChecks(assert: Assert) {
  installSquares()
  const SCALES = [[1.25, 1.25, 0, 0], [3, 3, 0, 0], [1.5, 1.5, 7.5, -4.5]]
  const bad: string[] = []
  let ammann = Infinity, same = true, off = true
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
    }
  }
  assert('canvas split: no device pixel reached from two fills of one split, every dot drawn once (squares board, t 0 / 4.2, ×1.25 / 3 / 1.5 with an offset)', !bad.length, bad.slice(0, 4).join('; '))
  assert('canvas split: the renderer draws the same sub-paths with and without the split', same)
  assert('canvas split: sq-ammann\'s big fills split (at least 8 fills at every time and scale)', ammann >= 8, `${ammann} fills`)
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

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('../lib/check')).checker('canvas-split')
  canvasSplitChecks(assert)
  done()
}
