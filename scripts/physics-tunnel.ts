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
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`tunnelChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/physics-tunnel.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance, Layer } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { LOOP, STILL_T, loopAngle, physicsTunnel as card, resetTunnel, tunnelLayers, tunnelState, wingDots } from '../src/widgets/boards/physics-tunnel'
import { RAKE_X, SPEED, STALL_AT, STEP, WING, angle, fieldAt, outline, velocity, wingPt } from '../src/widgets/boards/physics-tunnel-flow'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
type Pt = [number, number]
const draw = withChrome(card), red = dot480.dotActive, W = card.grid.cols * (card.grid.pitch ?? dot480.gridPx)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, ...extra, data: { ...card.defaults, ...extra.data } })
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
  const t0 = tunnelState(), probe = h(0), after = tunnelState()
  assert('tunnel: a t = 0 probe while the clock runs changes nothing', JSON.stringify(t0) === JSON.stringify(after) && !!probe)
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
