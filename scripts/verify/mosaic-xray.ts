/**
 * Checks for MOSAIC's X-ray belt (#461, src/widgets/boards/mosaic-xray*.ts), run by `./mosaic.ts`:
 * - The clutter (#514): a coiled cable, coins, a pen and a shirt, each big enough to name on its coarse sites, and
 *   drawn there as big dots with no fine dots under them.
 * - Part boxes (#771): a part is 0 outside the box `sum` skips it by.
 * - Density steps: cloth faint, a plastic or liquid body mid, a body over cloth with its rim a step up, metal the top
 *   step; every bag uses all four, so overlaps stay apart instead of melting into one blob.
 * - The loop: the same t gives the same dots in any call order; above the readout t, t + 18 s and t + 3600 s are
 *   bit-equal (the bag count below it runs on); the belt moves.
 * - The one red: outside the label row red dots sit only on the dashed box of a flag that shows and is still up.
 * - Input: a hold stops the belt and it runs on from there; a drag moves it with the finger; a tap on the flagged
 *   object clears it (no red, ALERT reads CLEAR); Space on the belt stops and starts it; the CLEAR button clears the
 *   newest flag.
 * - Reduced motion: a still; Space there runs the belt on by one bag (`playing`), then a still again.
 * - Frame time (warn-only).
 * Also alone: `pnpm exec tsx scripts/verify/mosaic-xray.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { Pointer } from '../../src/engine/context'
import type { DotInstance } from '../../src/engine/types'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
import { xrayBelt } from '../../src/widgets/boards/mosaic'
import { P, SLIT, flagsAt, placed, resetXray, xrayInput, xrayPlaying } from '../../src/widgets/boards/mosaic-xray'
import { BAGS, MATERIALS, band, bagDensity, inside } from '../../src/widgets/boards/mosaic-xray-bags'
import { around, beads, box, clothes, disc, dome, plate, ring, rod, spots, stroke, tube, type Dense, type Pt } from '../../src/widgets/boards/mosaic-xray-draw'
import { camera, coil, coins, earbuds, headphones, keys, laptop, pen, phone, shirt, thermos, umbrella } from '../../src/widgets/boards/mosaic-xray-objects'
import { checker, type Assert } from '../lib/check'

const p = xrayBelt, pitch = p.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
const layersAt = (t: number, extra: Partial<WidgetContext> = {}) => withChrome(p)(ctxOf(t, extra))
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(layersAt(t, extra), p.grid, p.style, dot480)
/** Dots above row `below` (card cells): the belt without the readout. */
const hash = (d: DotInstance[], below = 144) => createHash('sha1').update(d.filter(x => x.y / pitch < below).map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const BELT_ROWS = 112
const reds = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.color === dot480.dotActive && x.y / pitch > 9)
const words = (t: number, extra: Partial<WidgetContext> = {}) => layersAt(t, extra).map(l => l.field.text ?? '').filter(Boolean)
const pointer = (x: number, y: number, down: boolean, tDown: number, tUp = 0, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown, tUp, vx: 0, vy: 0, pressure: down ? .5 : 0 })
/** Left column of bag 0 at belt time s. */
const bag0 = (s: number) => placed(s).find(b => b.bag === BAGS[0])?.x

export function xrayChecks(assert: Assert): void {
  // `sum` skips a part outside its box (#771), so the part must draw nothing there
  const path: Pt[] = [[12, 14], [20, 11], [27, 22]]
  const parts: Record<string, Dense> = {
    box: box(10, 12, 14, 9, 3, .5), plate: plate(10, 12, 14, 9, 1, .5), disc: disc(18, 17, 4.3, .5), rod: rod(path, 2.2, .5), tube: tube(path, 2.4, .7, .85), dome: dome(18, 17, 4.3, .5),
    ring: ring(18, 17, 5, 1.3, .9), stroke: stroke(path, 1.4, .8), beads: beads(path, 1.6, .5, .72), spots: spots(around(18, 17, 6, 7), .55, .3), clothes: clothes(10, 12, 14, 9, 3, 1),
  }
  const spilt = Object.entries(parts).filter(([, f]) => {
    const b = f.box
    if (!b) return true
    for (let y = 0; y <= 40; y += .1) for (let x = 0; x <= 40; x += .1) if ((x < b[0] || x > b[2] || y < b[1] || y > b[3]) && f(x, y) > 0) return true
    return false
  }).map(([k]) => k)
  assert('xray: every part is empty outside the box its sum skips it by', !spilt.length, spilt.join())
  // density steps: cloth < body < body + rim over cloth < metal, one step each
  const { CLOTH, BODY, RIM, METAL } = MATERIALS
  const steps = [band(CLOTH), band(BODY), band(BODY + CLOTH), band(BODY + RIM + CLOTH), band(METAL), band(METAL + BODY)]
  assert('xray: cloth faint, a body mid (on cloth too), a body\'s rim over cloth a step up, metal on top', steps.join() === '0,1,1,2,3,3', steps.join())
  const used = BAGS.map(b => new Set(Array.from(bagDensity(b), band).filter(s => s >= 0)).size)
  assert('xray: every bag shows all four density steps', used.every(n => n === 4), used.join())
  // #506: a bag is packed (clothes under everything, clutter in the gaps), not a few objects in empty space
  const packed = BAGS.map(b => {
    let n = 0, k = 0
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (inside(b, x, y, 3)) { n++; if (b.density(x, y) + b.clutter(x, y) >= .06) k++ }
    return k / n
  })
  assert('xray: every bag is packed: two thirds of its inside or more holds something', packed.every(f => f >= 2 / 3), packed.map(f => f.toFixed(2)).join(' '))
  // each object stays in its own cells: no density leaks past its size into the rest of the bag (the thermos base once ran across the backpack)
  const sized: [string, (x: number, y: number) => number, number, number][] = [
    ['camera', camera, 44, 31], ['headphones', headphones, 52, 38], ['umbrella', umbrella, 16, 76], ['thermos', thermos, 24, 64],
    ['laptop', laptop, 68, 46], ['keys', keys, 30, 34], ['phone', phone, 19, 36], ['earbuds', earbuds, 18, 13],
  ]
  const leaks = sized.filter(([, f, w, h]) => {
    for (let y = -8; y <= h + 8; y++) for (let x = -8; x <= w + 8; x++) if ((x < -1 || x > w + 1 || y < -1 || y > h + 1) && f(x, y) > 0) return true
    return false
  }).map(([n]) => n)
  assert('xray: every packed object stays within its own size', leaks.length === 0, leaks.join(' '))

  // #514: the clutter was one-cell strokes too faint to see; now each piece is a bitmap on coarse sites (one big dot per
  // 2 × 2 cells), at least 18 cells on its long side and 20 sites, and the scan draws it as big dots over empty cells
  const pieces: [string, (x: number, y: number) => number, number, number][] = [['coil', coil, 36, 26], ['coins', coins, 14, 18], ['pen', pen, 8, 46], ['shirt', shirt, 34, 18]]
  const small = pieces.filter(([, f, w, h]) => {
    let n = 0
    for (let y = .5; y < h; y += 2) for (let x = .5; x < w; x += 2) if (f(x, y) >= .04) n++
    return n < 20 || Math.max(w, h) < 18
  }).map(([n]) => n)
  assert('xray: the clutter (coiled cable, coins, pen, shirt) is big enough to name on its coarse sites', small.length === 0, small.join(' '))
  const f0 = frame(0), big = f0.filter(x => x.r > 1.5 && x.y / pitch > 12), under = big.filter(b => f0.some(x => x.r > 0 && x.r < 1.5 && Math.abs(x.x - b.x) < pitch * .9 && Math.abs(x.y - b.y) < pitch * .9))
  assert('xray: the coiled cable in the suitcase shows as big dots, with no fine dots under them', big.length >= 30 && under.length === 0, `${big.length} big, ${under.length} over fine dots`)

  // the loop
  resetXray()
  const times = Array.from({ length: P * 4 }, (_, f) => f / 4), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, red = 0, out = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d)
    if (h !== first.get(t)) order++
    // every dot on the card (the rails' first dots once started left of it)
    if (d.some(x => x.x < 0 || x.y < 0 || x.x > 144 * pitch || x.y > 144 * pitch)) out++
    const belt = hash(d, BELT_ROWS)
    if (hash(frame(t + P), BELT_ROWS) !== belt || (t % 3 === 0 && hash(frame(t + 200 * P), BELT_ROWS) !== belt)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    // red only on the dashed box of a flag that is up
    const boxes = flagsAt(t, new Set()).map(f => ({ f, pad: 2 + Math.round(6 * (1 - f.snap)) }))
    const onBox = (x: DotInstance) => boxes.some(({ f: { box: [a, b, c, e] }, pad }) => {
      const cx = Math.round(x.x / pitch - .5), cy = Math.round(x.y / pitch - .5)
      return ((cx === a - pad || cx === c + pad) && cy >= b - pad && cy <= e + pad) || ((cy === b - pad || cy === e + pad) && cx >= a - pad && cx <= c + pad)
    })
    if (!reds(d).every(onBox) || (reds(d).length > 0) !== (boxes.length > 0)) { red++; if (bad.length < 6) bad.push(`t=${t} red`) }
  }
  assert('xray: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('xray: above the readout t, t + 18 s and t + 3600 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('xray: red only on the dashed box of a flag that shows, and a red box whenever one shows', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('xray: every dot of every frame lies on the card', out === 0, `${out} frames`)
  // #506: before the slit a bag is a dim preview of what is in it, not an empty box (it had about 260 weave dots)
  const preview = frame(0).filter(x => x.x / pitch < SLIT - 1 && x.y / pitch > 14 && x.y / pitch < BELT_ROWS - 4).length
  assert('xray: the bag before the slit shows a preview of what is packed in it', preview > 1000, `${preview} dots`)
  assert('xray: the belt moves', new Set(first.values()).size > P * 4 * .8, `${new Set(first.values()).size} distinct of ${P * 4}`)
  assert('xray: a flag shows only once its object is through the slit', times.every(t => flagsAt(t, new Set()).every(f => f.box[0] >= SLIT)))

  // a hold stops the belt, and it runs on from there
  resetXray()
  frame(2, { pointers: [pointer(100, 60, true, 2)] }); frame(2.5, { pointers: [pointer(100, 60, true, 2)] })
  const held = frame(3, { pointers: [pointer(100, 60, true, 2)] })
  frame(3.1, { pointers: [{ ...pointer(100, 60, false, 2, 3.1), up: true }] })
  const after = hash(frame(4.1), BELT_ROWS)
  resetXray()
  assert('xray: a hold stops the belt', hash(held, BELT_ROWS) === hash(frame(2), BELT_ROWS) && words(3, { pointers: [pointer(100, 60, true, 2)] }).includes('HOLD'))
  resetXray()
  // the lift lands at 3.1: the belt stayed still up to it, so at 4.1 it is where the clock was at 3
  assert('xray: after a hold the belt runs on from where it stopped (held up to the lift)', after === hash(frame(3), BELT_ROWS))

  // a drag moves the belt with the finger (the hold stops the clock, so only the drag moves it)
  resetXray()
  const x0 = bag0(xrayInput(ctxOf(1, { pointers: [pointer(100, 60, true, 1)] })).s)
  const x1 = bag0(xrayInput(ctxOf(1.1, { pointers: [pointer(112, 62, true, 1)] })).s)
  assert('xray: a drag moves the belt cell for cell with the finger', x0 !== undefined && x1 === x0 + 12, `bag at ${x0} → ${x1}`)
  resetXray()

  // a tap on the flagged object clears it
  const cam = flagsAt(0, new Set())[0], [a, b, c, e] = cam.box, cx = (a + c) / 2, cy = (b + e) / 2
  frame(0, { pointers: [pointer(cx, cy, true, 0)] }); frame(.1, { pointers: [{ ...pointer(cx, cy, false, 0, .1), up: true }] })
  assert('xray: a tap on the flagged object clears it (no red, ALERT reads CLEAR)', reds(frame(.2)).length === 0 && words(.2).includes('CLEAR'), words(.2).join(' '))
  assert('xray: the same bag on its next lap is flagged again', reds(frame(P)).length > 0)
  resetXray()

  // Space on the belt stops and starts it; the CLEAR button clears the newest flag
  frame(1, { focus: 'belt' }); frame(1.1, { focus: 'belt', data: { belt: 1 } }); frame(1.2, { focus: 'belt' })
  const h15 = hash(frame(1.5, { focus: 'belt' }), BELT_ROWS), stopped = hash(frame(2.5, { focus: 'belt' }), BELT_ROWS) === h15
  frame(3, { focus: 'belt', data: { belt: 1 } }); frame(3.1, { focus: 'belt' })
  const h35 = hash(frame(3.5, { focus: 'belt' }), BELT_ROWS), runs = hash(frame(4, { focus: 'belt' }), BELT_ROWS) !== h35
  assert('xray: Space on the belt stops it, and again starts it', stopped && runs)
  resetXray()
  frame(0, { focus: 'clear' }); frame(.1, { focus: 'clear', data: { clear: 1 } })
  assert('xray: the CLEAR button clears the newest flag', words(.2).includes('CLEAR') && reds(frame(.2)).length === 0)
  resetXray()

  // reduced motion: a still; Space there runs on by one bag, then a still again
  const rm = { reducedMotion: true }
  const still = hash(frame(0, rm))
  assert('xray: reduced motion holds one still', hash(frame(5, rm)) === still && !xrayPlaying())
  // a mouse resting on the card (not down) doesn't swallow the key
  frame(0, { ...rm, focus: 'belt', pointers: [pointer(100, 60, false, 0)], data: { belt: 1 } })
  // bag 0 sits at its place in the still; one advance brings bag 1 to that place
  const asked = xrayPlaying(), base = bag0(0) ?? 0
  for (let t = 10; t <= 12.6; t += .1) frame(t, { ...rm, playing: true })
  frame(12.7, rm)
  const next = placed(xrayInput(ctxOf(12.8, rm)).s).find(b => b.bag === BAGS[1])?.x
  assert('xray: Space in a reduced-motion still runs the belt on one bag, then holds', asked && !xrayPlaying() && next === base && hash(frame(13, rm), BELT_ROWS) === hash(frame(20, rm), BELT_ROWS), `${asked} ${xrayPlaying()} ${base} → ${next}`)
  resetXray()

  // frame time
  for (let i = 0; i < 10; i++) frame(i * .1)
  const ms: number[] = []
  for (let i = 0; i < 30; i++) { const t0 = performance.now(); frame(5 + i * .08); ms.push(performance.now() - t0) }
  ms.sort((x, y) => x - y)
  assert('xray: a frame (layers + sample) ≤ 4 ms (median, warm)', ms[15] <= 4, `${ms[15].toFixed(2)} ms`)
  resetXray()
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/mosaic-xray.ts')) {
  const { assert, done } = checker('xray')
  xrayChecks(assert)
  done('xray: all checks passed')
}
