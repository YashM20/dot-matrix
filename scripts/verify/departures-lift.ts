/**
 * Checks for DEPARTURES' LIFT (#534, src/widgets/boards/departures-lift*.ts), run by `./cards.ts`:
 * - The lift: collective control serves every stop (the car never brakes past a floor it should stop at, the bug the
 *   first draft had) and lands exactly on the floor before the doors open.
 * - The loop: every scheduled call is served, the car is home at 0 with nobody about before the wrap, and t, t + 38 s
 *   and t + 3600 s give the same dots.
 * - The one red: outside the label row red dots sit only on your call's lamp and its digit on the strip, and only
 *   while the call is up.
 * - Input: a tap on a floor calls the car there (red until it arrives, then the doors open); a tap on the car, then on
 *   a floor, sends it there (white on the strip, no red); a tap on the panel and the card page's Enter open the doors;
 *   a digit key calls that floor; the arrow keys on the building pick your floor.
 * - Reduced motion: a still; a call runs the clock (`playing`), the car steps from floor to floor with no travel, then
 *   the card is a still again.
 * - Frame time (warn-only).
 * Also alone: `pnpm exec tsx scripts/verify/departures-lift.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { Pointer } from '../../src/engine/context'
import type { DotInstance } from '../../src/engine/types'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
import { lift, liftPlaying, liftState, resetLift } from '../../src/widgets/boards/departures-lift'
import { DT, FLOORS, LOOP, Phase, SCHEDULE, attractAt, callYou, carCall, newLift, step } from '../../src/widgets/boards/departures-lift-sim'
import { floorY } from '../../src/widgets/boards/departures-lift-scene'
import { PANEL, stripAt } from '../../src/widgets/boards/departures-lift-panel'
import { checker, type Assert } from '../lib/check'

const p = lift, pitch = p.grid.pitch ?? 2.25
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, ...extra, data: { ...p.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(withChrome(p)(ctxOf(t, extra)), p.grid, p.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const reds = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.opacity > 0 && x.color === dot480.dotActive && x.y / pitch > 9)
const pointer = (x: number, y: number, down: boolean, tDown: number, tUp = 0, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown, tUp, vx: 0, vy: 0, pressure: down ? .5 : 0 })
/** A tap at (x, y) at board time t: a press, then its lift a tenth of a second later. */
function tap(x: number, y: number, t: number, extra: Partial<WidgetContext> = {}, id = 1) {
  frame(t, { ...extra, pointers: [pointer(x, y, true, t, 0, id)] })
  frame(t + .1, { ...extra, pointers: [{ ...pointer(x, y, false, t, t + .1, id), up: true }] })
}
/** Run the card's clock from t0 to t1 at 24 fps; returns the frame time after. */
function run(t0: number, t1: number, extra: Partial<WidgetContext> = {}) { let t = t0; for (; t < t1; t += 1 / 24) frame(t, extra); return t }
/** Run the clock until the live car stands at a floor with its doors shut; returns the time. */
function untilIdle(t: number) { for (const end = t + 60; t < end; t += 1 / 24) { frame(t); const s = liftState().live!; if (s.phase === Phase.Idle && s.v === 0) break } return t }
/** A tap on floor f's lobby. */
const floorTap = (f: number, t: number, extra: Partial<WidgetContext> = {}) => tap(14, floorY(f) - 5, t, extra)

export function liftChecks(assert: Assert): void {
  // ── the lift alone ──
  {
    const s = newLift(0)
    carCall(s, 4); carCall(s, 7)
    const opened: number[] = []
    let landedOff = false
    for (let i = 0; i < 30 / DT; i++) {
      const was = s.phase
      step(s, false)
      if (was !== Phase.Opening && s.phase === Phase.Opening) { opened.push(s.car); if (s.car !== Math.round(s.car)) landedOff = true }
    }
    assert('lift: the car stops at every floor called on its way (4, then 7)', opened.join() === '4,7', opened.join())
    assert('lift: the car lands exactly on the floor before the doors open', !landedOff)
    const r = newLift(9)
    callYou(r, 2, 0)
    let moved = false, whole = true
    for (let i = 0; i < 20 / DT; i++) { step(r, true); if (r.car !== 9) moved = true; if (r.car !== Math.round(r.car)) whole = false }
    assert('lift: under reduced motion the car steps whole floors, with no travel between', moved && whole && r.you === -1)
  }
  // ── the attract loop ──
  {
    const served = new Set<number>()
    let prevYou = -1
    for (let i = 0; i < LOOP / DT; i++) {
      const s = attractAt(i * DT)
      if (s.phase === Phase.Dwell) served.add(s.shown)
      if (prevYou >= 0 && s.you < 0) served.add(prevYou)
      prevYou = s.you
    }
    const wanted = new Set(SCHEDULE.flatMap(([, f, d]) => (f < 0 ? [d[0], d[1]] : [f, ...d])))
    assert('lift: the loop serves every call and every rider', [...wanted].every(f => served.has(f)), `wanted ${[...wanted]} served ${[...served]}`)
    const end = attractAt(LOOP - DT)
    assert('lift: before the wrap the car is home at 0, doors shut, nobody about', end.car === 0 && end.phase === Phase.Idle && end.doors === 0 && end.riders.length === 0 && end.walkers.length === 0 && end.waiting.every(w => !w.length) && end.you < 0)
    resetLift()
    const a = hash(frame(12.5)), b = hash(frame(12.5 + LOOP)), c = hash(frame(12.5 + 3600 - (3600 % LOOP) + LOOP * 2))
    frame(3); frame(30)
    assert('lift: the same t gives the same dots, and t + 38 s and t + 3600-ish s match', a === b && b === c && hash(frame(12.5)) === a)
    assert('lift: the loop moves the car', attractAt(4).car !== attractAt(1).car)
  }
  // ── the one red ──
  {
    resetLift()
    let bad = '', sawRed = false
    for (let t = 0; t < LOOP; t += .5) {
      const s = attractAt(t), d = frame(t), red = reds(d)
      if (red.length) sawRed = true
      if (s.you < 0 && red.length) { bad = `red with no call at t ${t}`; break }
      if (s.you >= 0) {
        const lampY = floorY(s.you) - 5, [sx, sy] = stripAt(s.you)
        const stray = red.filter(x => { const cx = x.x / pitch, cy = x.y / pitch; return !(Math.abs(cy - lampY) <= 2 && cx < 34) && !(cx >= sx - 1 && cx <= sx + 6 && cy >= sy - 1 && cy <= sy + 8) })
        if (stray.length) { bad = `stray red at t ${t}`; break }
      }
    }
    assert('lift: red only on your call\'s lamp and its strip digit, only while the call is up', !bad && sawRed, bad)
  }
  // ── input ──
  {
    resetLift()
    run(0, 2)
    floorTap(8, 2)
    const st = liftState().live
    assert('lift: a tap on a floor takes the lift live and calls the car there in red', !!st && st.you === 8 && reds(frame(2.2)).length > 0)
    let t = 2.2, opened = false
    for (; t < 30 && !opened; t += 1 / 24) { frame(t); const s = liftState().live!; if (s.shown === 8 && s.phase === Phase.Dwell) opened = true }
    assert('lift: the car comes to your floor and opens its doors; the red goes out', opened && liftState().live!.you === -1, `t ${t.toFixed(1)}`)
    // tap the car, then a floor: a car call in white
    t = run(t, t + 4)
    const car = liftState().live!.car, cy = floorY(car) - 6
    tap(40, cy, t)
    assert('lift: a tap on the car starts a pick', liftState().picking)
    floorTap(2, t + .3)
    const s = liftState().live!
    assert('lift: then a tap on a floor sends the car there (a car call, not a red one)', !liftState().picking && s.calls.includes(2) && s.you !== 2)
    // a strip button is a car call too
    const [bx, by] = stripAt(6)
    tap(bx + 2, by + 3, t + .6)
    assert('lift: a strip button sends the car to its floor', liftState().live!.calls.includes(6))
    // the doors: a tap on the panel and Enter on the card's page open them when the car stands
    t = untilIdle(t + .8)
    const idle = liftState().live!
    const stood = idle.phase === Phase.Idle
    tap(PANEL.x0 + 10, PANEL.y0 + 40, t)
    frame(t + .2)
    assert('lift: a tap on the panel opens the doors of a standing car', stood && liftState().live!.phase !== Phase.Idle, `phase ${idle.phase}`)
    t = untilIdle(t + .3)
    frame(t, { data: { kenter: 1 } }); frame(t + .05, { data: { kenter: 1 } }); frame(t + .1, { data: { kenter: 0 } })
    assert('lift: Enter on the card page opens the doors', liftState().live!.phase === Phase.Opening || liftState().live!.phase === Phase.Dwell)
    // keys: a digit calls a floor; the arrow keys on the building pick yours
    t = run(t + .2, t + 8)
    const target = (Math.round(liftState().live!.car) + 5) % FLOORS
    frame(t, { data: { [`k${target}`]: 1 } }); frame(t + .05, { data: { [`k${target}`]: 0 } })
    assert('lift: a digit key calls that floor', liftState().live!.you === target)
    frame(t + .1, { data: { floor: FLOORS - 1 } }); frame(t + .15, { data: { floor: FLOORS - 1 - 4 } })
    assert('lift: the arrow keys on the building move your call', liftState().live!.you === 4)
  }
  // ── reduced motion ──
  {
    resetLift()
    const rm = { reducedMotion: true }
    const a = hash(frame(0, rm)), b = hash(frame(0, rm))
    assert('lift: reduced motion is a still', a === b && !liftPlaying())
    floorTap(9, 0, rm)
    assert('lift: a call from the still runs the clock (playing)', liftPlaying() && liftState().live?.you === 9)
    let t = 5, whole = true, ended = false
    for (; t < 60; t += 1 / 24) {
      frame(t, { reducedMotion: true, playing: liftPlaying() })
      const s = liftState().live!
      if (s.car !== Math.round(s.car)) whole = false
      if (!liftPlaying()) { ended = true; break }
    }
    assert('lift: under reduced motion the car steps floor to floor, then the card is a still again', whole && ended, `t ${t.toFixed(1)}`)
  }
  // ── frame time ──
  {
    resetLift()
    const ms: number[] = []
    for (let i = 0; i < 40; i++) { const t0 = performance.now(); frame(5 + i / 24); ms.push(performance.now() - t0) }
    ms.sort((x, y) => x - y)
    assert('lift: a frame (layers + sample) ≤ 4 ms (median, warm)', ms[20] <= 4, `${ms[20].toFixed(2)} ms`)
  }
  resetLift()
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/departures-lift.ts')) {
  const { assert, done } = checker('lift')
  liftChecks(assert)
  done('lift: all checks passed')
}
