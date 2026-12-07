/**
 * WIND TUNNEL checks (#530, src/widgets/boards/physics-tunnel*.ts):
 * - The flow: uniform far upstream, faster over the top than under it (lift), smooth off the tail (Kutta), zero
 *   inside the wing; streamlines never cross the wing.
 * - The attract loop is a pure function of t (any visit order, and t + the loop); it stalls and reattaches.
 * - The one red: only while the wing is stalled, and only on the footer readout (the angle and STALL).
 * - The stall reads: filled eddies roll up above and behind the wing while stalled, none while attached; no smoke dot on
 *   the wing; no smoke dot stranded alone; every dot on the card. The wing: its rim on the outline, a sharp tail.
 * - Play: a drag up raises the nose and a drag down lowers it, a tap puffs, the keys tilt by their step, Space on the
 *   rake puffs, 12 s idle hands the wing back to the loop, a t = 0 probe changes nothing.
 * - Reduced motion: one stalled still; a drag tilts it, a puff runs the clock (`playing`) until its front has crossed.
 * - Review fixes (#537), one check each: reverse-order purity with t = 0, focus rings on the card, the keys' full range
 *   with no dead press (and the spoken angle), a reduced-motion puff long after load, Space with the mouse resting, a
 *   click inside one frame, 300 violent frames, no eddy pop at the end of the hand-back. Re-review: no puff from a mouse
 *   that comes back, Home and End again after a drag or the loop, the rake's focus ring open to the smoke. Third
 *   review: the label's describe() call (no grid) during a held press or after a tap changes nothing.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`tunnelChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/physics-tunnel.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import { keyValue } from '../src/engine/interaction/controls'
import type { DotInstance, Layer } from '../src/engine/types'
import { describe } from '../src/engine/describe'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { LOOP, STILL_T, loopAngle, physicsTunnel as card, resetTunnel, tunnelLayers, tunnelState, wingDots } from '../src/widgets/boards/physics-tunnel'
import { RAKE_X, SPEED, STALL_AT, STEP, WING, angle, fieldAt, outline, velocity, wingPt } from '../src/widgets/boards/physics-tunnel-flow'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
type Pt = [number, number]
const draw = withChrome(card), red = dot480.dotActive, W = card.grid.cols * (card.grid.pitch ?? dot480.gridPx)
// the live card has its grid (a call without one is a probe that leaves the input alone)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const reds = (d: DotInstance[]) => d.filter(x => x.color === red && x.r > 0 && x.opacity > 0)
const ptr = (x: number, y: number, down: boolean, tDown: number, extra: Partial<Pointer> = {}): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: 0, vx: 0, vy: 0, pressure: down ? 1 : 0, ...extra })
/** The smoke: site layers bigger than the wing's 2-cell dots (the smallest smoke is 2.2). */
const smokeOf = (ls: Layer[]): Pt[] => ls.filter(l => l.sites && (l.size ?? 0) > 2.05).flatMap(l => l.sites!).filter(([x]) => x > RAKE_X - 1)
const brightOf = (ls: Layer[]): Pt[] => ls.filter(l => l.sites && (l.size ?? 0) > 2.05 && l.tone === 'value').flatMap(l => l.sites!)
function inside(poly: Pt[], x: number, y: number): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) c = !c
  }
  return c
}

export function tunnelChecks(assert: Assert): void {
  // ── the flow ──
  const v = new Float64Array(2), A = angle
  velocity(A(0), -400, 74, v)
  const far = Math.hypot(v[0] - SPEED, v[1])
  const wing8 = outline(8), mid = (k: number) => wing8.reduce((m, p) => (k * p[1] < k * m[1] ? p : m))
  const top = mid(1), bottom = mid(-1)
  // just off the surface at the thickest point, over and under
  const at = (deg: number, x: number, y: number) => { velocity(A(deg), x, y, v); return Math.hypot(v[0], v[1]) }
  const over = at(8, top[0], top[1] - 2), under = at(8, bottom[0], bottom[1] + 2)
  velocity(A(8), WING.px, WING.py, v)
  const still = Math.hypot(v[0], v[1])
  assert('tunnel: the flow is uniform far upstream, faster over the top than under it, still inside the wing', far < SPEED * .02 && over > under * 1.15 && still === 0, `upstream off by ${far.toFixed(2)}, over ${over.toFixed(1)} under ${under.toFixed(1)} cells/s`)
  let crossed = 0
  for (let i = 0; i <= 40; i++) {
    const poly = outline(i * STEP, 96)
    for (const l of fieldAt(i).lines) for (let k = 0; k < l.n; k++) if (inside(poly, l.x[k], l.y[k])) crossed++
  }
  assert('tunnel: no streamline enters the wing at any angle', crossed === 0, `${crossed} points inside`)
  const tailLine = fieldAt(16).tail
  assert('tunnel: the flow leaves the tail smoothly (Kutta): the line off the tail runs downstream', tailLine.n > 30 && tailLine.x[tailLine.n - 1] > 140, `${tailLine.n} points, ends at x ${tailLine.x[tailLine.n - 1].toFixed(0)}`)

  // ── attract: pure, stalls and reattaches ──
  resetTunnel()
  const h = (t: number) => hash(frame(t))
  const a = h(3.3), mixed = [h(12), h(20.5), h(3.3), h(3.3 + LOOP)]
  resetTunnel()
  assert('tunnel: an attract frame depends on t only (any visit order, and t + the loop)', mixed[2] === a && mixed[3] === a && h(3.3) === a && mixed[0] !== a)
  let stalled = 0, attached = 0, redWrong = 0, redOff = 0, eddyStall = 0, onWing = 0, alone = 0, offCard = 0, eddyCalm = 0, frames = 0
  for (let t = 0; t < LOOP; t += .4) {
    const deg = loopAngle(t), ls = tunnelLayers(ctxOf(t)), d = sampleLayers(withChrome(card)(ctxOf(t)), card.grid, card.style, dot480), r = reds(d)
    frames++
    if (deg >= STALL_AT) stalled++; else attached++
    if (deg >= STALL_AT ? !r.length : r.length) redOff++
    if (r.some(x => x.y < 134)) redWrong++
    offCard += d.filter(x => !(x.x >= 0 && x.y >= 0 && x.x <= W && x.y <= W)).length
    // the eddies' smoke (dots the card drew in them this frame): none while attached, a wake of them at the deepest stall
    const poly = outline(deg, 96), eddies = tunnelState().eddies
    if (deg >= 16.5) eddyStall = Math.max(eddyStall, eddies)
    if (deg < STALL_AT - 2) eddyCalm += eddies
    const smoke = smokeOf(ls)
    onWing += smoke.filter(([x, y]) => inside(poly, x, y)).length
    alone += smoke.filter(([x, y]) => !smoke.some(([u, w]) => (u !== x || w !== y) && (u - x) ** 2 + (w - y) ** 2 < 5.5 ** 2)).length
  }
  assert('tunnel: the loop stalls and reattaches', stalled > frames / 4 && attached > frames / 4, `${stalled} stalled, ${attached} attached of ${frames}`)
  assert('tunnel: red only while stalled, and only on the footer readout', redOff === 0 && redWrong === 0, `${redOff} frames with the red wrong, ${redWrong} with red off the footer`)
  assert('tunnel: stalled, the flow rolls into filled eddies over and behind the wing; attached, none', eddyStall >= 150 && eddyCalm === 0, `${eddyStall} eddy dots at the deepest stall, ${eddyCalm} while attached`)
  assert('tunnel: smoke leaving the card is dropped, so every dot stays on it (the preset render check)', offCard === 0, `${offCard} dots off the card`)
  // the wing reads as an airfoil: its rim on the true outline, one row closing to the sharp tail, nothing past it
  let offRim = 0, pastTail = 0, tipShort = 0
  for (const deg of [0, 6, 13, 20]) {
    const w = wingDots(deg), poly = outline(deg, 360), A = angle(deg), [nx, ny] = wingPt(A, 0, 0), [tx, ty] = wingPt(A, WING.chord, 0)
    const len = Math.hypot(tx - nx, ty - ny), u = ([x, y]: Pt) => ((x - nx) * (tx - nx) + (y - ny) * (ty - ny)) / len
    offRim += [...w.lit, ...w.shade].filter(p => Math.min(...poly.map(q => Math.hypot(q[0] - p[0], q[1] - p[1]))) > .35).length
    pastTail += [...w.lit, ...w.shade, ...w.body, ...w.tip.flat()].filter(p => u(p) < -.3 || u(p) > WING.chord + .3).length
    const tip = w.tip.flat()
    if (!tip.length || Math.max(...tip.map(u)) < WING.chord - 1.5) tipShort++
  }
  assert('tunnel: the wing is drawn on its outline and closes to a sharp tail, with nothing past it', offRim === 0 && pastTail === 0 && tipShort === 0, `${offRim} rim dots off the outline, ${pastTail} past the ends, ${tipShort} tails short`)
  assert('tunnel: no smoke dot on the wing, and none stranded alone', onWing === 0 && alone === 0, `${onWing} on the wing, ${alone} alone`)

  // ── play ──
  resetTunnel()
  frame(5)
  const a0 = tunnelState().angle
  frame(5.1, { pointers: [ptr(72, 90, true, 5.1)] })
  frame(5.2, { pointers: [ptr(72, 70, true, 5.1)] })
  const up = tunnelState().angle
  frame(5.3, { pointers: [ptr(72, 110, true, 5.1)] })
  const down = tunnelState().angle
  frame(5.4, { pointers: [ptr(72, 110, false, 5.1, { up: true, tUp: 5.4 })] })
  assert('tunnel: a drag up raises the nose, a drag down lowers it, and a drag never puffs', up >= a0 + 2.5 && down < up - 6 && tunnelState().own && !tunnelState().puffs.length, `${a0.toFixed(1)}° → ${up.toFixed(1)}° → ${down.toFixed(1)}°`)
  frame(6, { pointers: [ptr(60, 60, true, 6)] })
  frame(6.1, { pointers: [ptr(60, 60, false, 6, { up: true, tUp: 6.1 })] })
  const puffed = tunnelState().puffs.length === 1
  const fresh = brightOf(tunnelLayers(ctxOf(7))).filter(([x]) => x < 40).length
  assert('tunnel: a tap puffs a bright smoke front from the rake', puffed && fresh >= 12, `${fresh} bright dots near the rake a second later`)
  const k0 = tunnelState().angle
  frame(7.1, { data: { aoa: (card.defaults!.aoa ?? 8) + 1 } })
  const k1 = tunnelState().angle
  frame(7.2, { data: { aoa: (card.defaults!.aoa ?? 8) + 1, puff: 1 }, focus: 'puff' })
  assert('tunnel: the arrow keys tilt the wing by their step and Space on the rake puffs', Math.abs(k1 - k0 - 1) < 1e-6 && tunnelState().puffs.length === 2, `${k0.toFixed(1)}° → ${k1.toFixed(1)}°`)
  const input = () => { const { eddies: _eddies, ...rest } = tunnelState(); return JSON.stringify(rest) }
  const t0 = input(), probe = h(0), after = input()
  assert('tunnel: a t = 0 probe while the clock runs changes nothing', t0 === after && !!probe)
  frame(25, { data: { aoa: (card.defaults!.aoa ?? 8) + 1 } })
  const idle = tunnelState().own
  frame(28, { data: { aoa: (card.defaults!.aoa ?? 8) + 1 } })
  assert('tunnel: 12 s without input hands the wing back to the loop', !idle && Math.abs(tunnelState().angle - loopAngle(28)) < 1e-6, `${tunnelState().angle.toFixed(2)}° vs the loop's ${loopAngle(28).toFixed(2)}°`)

  // ── reduced motion ──
  resetTunnel()
  const stills = [0, 3, 11].map(t => frame(t, { reducedMotion: true }))
  assert('tunnel: reduced motion holds one still, stalled (its red shows)', stills.every(s => hash(s) === hash(stills[0])) && reds(stills[0]).length > 0 && loopAngle(STILL_T) >= STALL_AT)
  frame(20, { reducedMotion: true, pointers: [ptr(72, 80, true, 20)] })
  frame(20, { reducedMotion: true, pointers: [ptr(72, 100, true, 20)] })
  const tilted = tunnelState().angle
  frame(20, { reducedMotion: true, pointers: [ptr(72, 100, false, 20, { up: true, tUp: 20 })] })
  assert('tunnel: under reduced motion a drag tilts the still', tilted < loopAngle(STILL_T) - 2 && card.playing?.() === false, `${tilted.toFixed(1)}°`)
  frame(21, { reducedMotion: true, pointers: [ptr(50, 50, true, 21)] })
  frame(21, { reducedMotion: true, pointers: [ptr(50, 50, false, 21, { up: true, tUp: 21.1 })] })
  const waiting = card.playing?.() === true
  frame(30, { reducedMotion: true, playing: true })
  const running = card.playing?.() === true
  frame(39, { reducedMotion: true, playing: true })
  assert('tunnel: under reduced motion a puff runs the clock until its front has crossed, then stops', waiting && running && card.playing?.() === false)
  resetTunnel()

  // ── review fixes (#537): one check per bug ──
  const offCardOf = (d: DotInstance[]) => d.filter(x => !(Number.isFinite(x.x) && Number.isFinite(x.y) && Number.isFinite(x.r) && x.x >= 0 && x.y >= 0 && x.x <= W && x.y <= W)).length
  // attract frames are pure in reverse order too, t = 0 included; a t = 0 probe after t = 12 draws t = 0, not the 4° it was at
  resetTunnel()
  const ts = [0, 1.3, 7.7, 3600.2], fwd = ts.map(h)
  resetTunnel()
  const back = [...ts].reverse().map(h).reverse()
  resetTunnel()
  h(12)
  const late0 = h(0)
  assert('tunnel: attract frames are pure in reverse order too, t = 0 included (a t = 0 probe after t = 12 draws t = 0)', fwd.every((x, i) => x === back[i]) && late0 === fwd[0])

  // both focus rings stay on the card
  let ringOff = 0, ringDots = 0
  for (const focus of ['aoa', 'puff']) for (const t of [0, 4.2, 12]) {
    resetTunnel()
    const d = frame(t, { focus }), plain = frame(t)
    ringDots += d.length - plain.length; ringOff += offCardOf(d)
  }
  assert('tunnel: both focus rings draw inside the card', ringOff === 0 && ringDots > 0, `${ringOff} ring dots off the card, ${ringDots} ring dots`)
  // the rake's ring is a bracket open to the smoke: none of its dots runs down between the nozzles' tips and the lines
  let rule = 0, bracket = 0
  const cellOf = (v: number) => v / (card.grid.pitch ?? dot480.gridPx), keyOf = (x: DotInstance) => `${x.x.toFixed(2)},${x.y.toFixed(2)}`
  for (const t of [0, 4.2, 12]) {
    resetTunnel()
    const plain = new Set(frame(t).map(keyOf))
    resetTunnel()
    const ring = frame(t, { focus: 'puff' }).filter(x => !plain.has(keyOf(x)))
    bracket += ring.length
    rule += ring.filter(x => cellOf(x.x) > 6 && cellOf(x.y) > 14 && cellOf(x.y) < 128).length
  }
  assert('tunnel: the focus ring round the rake is open to the smoke (no dotted rule between the nozzles and the lines)', rule === 0 && bracket > 0, `${rule} ring dots between the nozzles and the smoke, ${bracket} ring dots`)

  // the keys reach the whole range from anywhere and no press is dead: each key goes through the host's keyValue on the
  // slider as the card left it, so End, a drag down, then End again reaches 20° (the slider no longer sticks at an end)
  resetTunnel()
  const slider = card.controls!.find(c => c.key === 'aoa')!, spoken = (v: number) => slider.valueText!(v, { aoa: v }, 'aoa')
  let kv = card.defaults!.aoa ?? 8, dead = 0, kt = 4
  const atK = (t: number, extra: Partial<WidgetContext> = {}) => { frame(t, { ...extra, data: { aoa: kv } }); return tunnelState().angle }
  const press = (k: string) => { const v = keyValue(slider, kv, k); if (v === null || v === kv) dead++; else kv = v; return atK(kt += .05, { focus: 'aoa' }) }
  const drag = (dy: number) => {
    const t0 = kt += .05
    atK(t0, { pointers: [ptr(72, 60, true, t0)] }); atK(kt += .05, { pointers: [ptr(72, 60 + dy, true, t0)] })
    return atK(kt += .05, { pointers: [ptr(72, 60 + dy, false, t0, { up: true, tUp: kt })] })
  }
  atK(kt)
  const home = press('Home'), end = press('End'), stepDown = press('ArrowDown')
  const dragged = drag(40), saidDragged = spoken(kv), end2 = press('End'), endAgain = press('End')
  let steps = 0, prev = endAgain
  for (let i = 0; i < 19; i++) { const x = press('ArrowDown'); if (Math.abs(prev - x - 1) < 1e-6) steps++; prev = x }
  const low = prev, saidLow = spoken(kv)
  drag(-40)
  const home2 = press('Home'), paged = press('PageUp')
  press('End')
  // the loop takes the wing back after 12 s idle, the slider still where End left it: End again still lands
  for (let t = kt + 1; t < kt + 16; t += .5) atK(t)
  kt += 16
  const looped = tunnelState().own, end3 = press('End')
  assert('tunnel: every key changes the slider and moves the wing: Home 0°, End 20°, and again after a drag and after the loop; arrows 1°, Page 5°; the screen reader hears the drawn angle',
    home === 0 && end === 20 && stepDown === 19 && dragged < 15 && saidDragged === `${Math.round(dragged)} degrees` && end2 === 20 && endAgain === 20 && steps === 19 && low === 1 && saidLow === '1 degrees' &&
    home2 === 0 && paged === 5 && !looped && end3 === 20 && dead === 0,
    `Home ${home}°, End ${end}°, ↓ ${stepDown}°, drag ${dragged.toFixed(1)}° (heard "${saidDragged}") → End ${end2}°, ${steps}/19 steps to ${low}°, Home after a drag ${home2}°, Page ↑ ${paged}°, End after the loop ${end3}° (owned ${looped}), ${dead} dead presses`)

  // reduced motion on a page open a long while (the still is drawn at t = 0, the clock reads 40 s): a puff keeps the wing
  resetTunnel()
  const rm = { reducedMotion: true }
  frame(0, rm)
  frame(0, { ...rm, pointers: [ptr(72, 80, true, 35)] })
  frame(0, { ...rm, pointers: [ptr(72, 100, true, 35)] })
  frame(0, { ...rm, pointers: [ptr(72, 100, false, 35, { tUp: 35.2 })] })
  const heldAngle = tunnelState().angle
  frame(0, { ...rm, pointers: [ptr(50, 50, true, 36)] })
  frame(0, { ...rm, pointers: [ptr(50, 50, false, 36, { tUp: 36.05 })] })
  const asked = card.playing?.() === true
  frame(40, { ...rm, playing: true })
  frame(41, { ...rm, playing: true })
  assert('tunnel: under reduced motion, long after the page opened, a puff runs the clock and the visitor keeps the wing (no instant hand-back)',
    asked && tunnelState().own && Math.abs(tunnelState().angle - heldAngle) < 1e-6 && tunnelState().puffs.length === 1, `own ${tunnelState().own}, ${heldAngle.toFixed(1)}° → ${tunnelState().angle.toFixed(1)}°`)

  // reduced motion: Space on the rake puffs while the mouse rests on the card, and the resting mouse brings no click
  resetTunnel()
  const resting = ptr(60, 60, false, 35, { tUp: 35.1 })
  frame(0, { ...rm, pointers: [resting] })
  const noClick = card.playing?.() === false
  frame(0, { ...rm, pointers: [resting], focus: 'puff', data: { puff: 1 } })
  assert('tunnel: under reduced motion Space on the rake puffs while the mouse rests on the card; the resting mouse brings no old click', noClick && card.playing?.() === true)

  // a mouse or trackpad click inside one frame (never seen held) puffs once
  resetTunnel()
  frame(9, { pointers: [ptr(60, 60, false, 2, { tUp: 2.1 })] })
  const arrived = tunnelState().puffs.length
  frame(9.05, { pointers: [ptr(60, 60, false, 9.02, { tUp: 9.03 })] })
  const clickedOnce = tunnelState().puffs.length
  frame(9.1, { pointers: [ptr(60, 60, false, 9.02, { tUp: 9.03 })] })
  assert('tunnel: a click shorter than a frame puffs once; a mouse arriving brings no old click', arrived === 0 && clickedOnce === 1 && tunnelState().puffs.length === 1, `${arrived} → ${clickedOnce} → ${tunnelState().puffs.length} puffs`)

  // a mouse that leaves and comes back is a new pointer (the host gives it tDown = tUp = 0): no phantom puff, whether a
  // frame without it came in between or not
  resetTunnel()
  const mouse = (tDown: number, tUp: number) => ({ pointers: [ptr(60, 60, false, tDown, { tUp })] })
  frame(9, mouse(0, 0))
  frame(9.05, mouse(9.02, 9.03))
  frame(9.5)
  frame(10, mouse(0, 0))
  const backAfterGap = tunnelState().puffs.length
  frame(11.05, mouse(11.02, 11.03))
  frame(11.6, mouse(0, 0))
  assert('tunnel: a mouse coming back over the card after a click brings no puff', backAfterGap === 1 && tunnelState().puffs.length === 2, `${backAfterGap} puffs after the gap, ${tunnelState().puffs.length} after the quick return (want 1, 2)`)

  // the label's describe() (no grid, t = 0, reduced motion, no pointers) lands in an idle callback mid-press: it lifts
  // nothing, puffs nothing and leaves the wing, and the drag carries on; after a tap it adds no second puff
  resetTunnel()
  const dataNow = { ...card.defaults }
  frame(3)
  frame(3.1, { pointers: [ptr(72, 60, true, 3.1)] })
  frame(3.2, { pointers: [ptr(72, 75, true, 3.1)] })
  const held = tunnelState().angle
  describe(card, { data: dataNow, reducedMotion: true })
  const afterDescribe = tunnelState().angle, puffsHeld = tunnelState().puffs.length
  frame(3.3, { pointers: [ptr(72, 90, true, 3.1)] })
  const dragOn = tunnelState().angle
  frame(3.4, { pointers: [ptr(72, 90, false, 3.1, { up: true, tUp: 3.4 })] })
  frame(5, { pointers: [ptr(60, 60, true, 5)] })
  frame(5.1, { pointers: [ptr(60, 60, false, 5, { up: true, tUp: 5.1 })] })
  describe(card, { data: dataNow, reducedMotion: true })
  frame(5.6)
  assert('tunnel: describe() for the card label, mid-press, changes nothing (no puff, the same angle, the drag carries on), and after a tap adds no second puff',
    puffsHeld === 0 && afterDescribe === held && Math.abs(dragOn - (held - 3)) < 1e-6 && tunnelState().puffs.length === 1,
    `held ${held.toFixed(1)}° → after describe ${afterDescribe.toFixed(1)}° (${puffsHeld} puffs) → drag ${dragOn.toFixed(1)}°, ${tunnelState().puffs.length} puffs after the tap`)

  // violent input never throws, and every dot stays finite and on the card
  resetTunnel()
  let seed = 7, bad = 0, thrown = ''
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]
  for (let i = 0; i < 300; i++) {
    const t = i % 50 === 49 ? 1e6 * rnd() : i % 37 === 36 ? 0 : 5 + i * (rnd() < .1 ? 30 : .05)
    const pointers = rnd() < .6 ? [ptr(pick([NaN, -1e6, 72, 1e6, 140]), pick([NaN, 50, -3, 1e9]), rnd() < .5, pick([NaN, 0, t]), { tUp: pick([0, t, NaN]), id: pick([1, 2]) })] : []
    try {
      const d = frame(t, { reducedMotion: rnd() < .2, playing: rnd() < .5, focus: pick(['aoa', 'puff', undefined]), data: { aoa: pick([NaN, Infinity, -Infinity, -50, 1e9, 0, 20, 7.3]), puff: pick([0, 1, NaN]) }, pointers })
      bad += offCardOf(d) + (Number.isFinite(tunnelState().angle) ? 0 : 1)
    } catch (e) { thrown ||= String(e) }
  }
  assert('tunnel: 300 violent frames (NaN, infinite and huge values, wild pointers, clock jumps) never throw, every dot finite and on the card', !thrown && bad === 0, thrown || `${bad} bad`)

  // the idle hand-back ends without the eddies popping (they keep the stall they were shed in): Home flattens the wing
  // while the loop is stalled, and the hand-back ends (about 20.5 s) back in the loop's stall
  resetTunnel()
  frame(6.4)
  const home0 = keyValue(slider, card.defaults!.aoa ?? 8, 'Home')!
  frame(6.5, { data: { aoa: home0 }, focus: 'aoa' })
  let wasBack = false, pop = -1, lastE = 0
  for (let t = 6.55; t < 22; t += 1 / 15) {
    frame(t, { data: { aoa: home0 } })
    const s = tunnelState()
    if (wasBack && !s.back) pop = Math.abs(s.eddies - lastE)
    wasBack = s.back; lastE = s.eddies
  }
  assert('tunnel: the eddies carry on through the end of the idle hand-back (no one-frame pop)', pop >= 0 && pop <= 40, `${pop} eddy dots changed on the frame the hand-back ended`)
  resetTunnel()

  // ── frame time ──
  for (let i = 0; i < 30; i++) frame(i * .4)
  const r = medianLoaded(i => frame(1.5 + i * .37).length, 15)
  assert('tunnel: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetTunnel()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('tunnel')
  tunnelChecks(assert)
  done()
}
