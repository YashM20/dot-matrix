/**
 * Checks for DEPARTURES' LIFT (#534, src/widgets/boards/departures-lift*.ts), run by `./cards.ts`:
 * - The lift: collective control serves every stop (the car never brakes past a floor it should stop at, the bug the
 *   first draft had) and lands exactly on the floor before the doors open.
 * - The loop: every scheduled call is served, the car is home at 0 with nobody about before the wrap, and t, t + 38 s
 *   and t + 3600 s give the same dots.
 * - The one red: outside the label row red dots sit only on your call's lamp and its digit on the strip, and only
 *   while the call is up.
 * - Input: a tap on a floor calls the car there (red until it arrives, then the doors open); a tap on the car, then on
 *   a floor, sends it there (white on the strip, no red); a tap on the panel opens the doors, and so do Enter and Space
 *   on the doors button (its own press, #545 review) and a screen reader's click with no visible focus, once, but not a
 *   pointer press on it; a digit key calls that
 *   floor; the arrow keys on the building pick your floor. The card page's keys leave Enter to the page's buttons.
 * - Probes: a frame with no grid (`describe()`, an export) leaves the visitor's state alone, and a press left over
 *   from another page (the same pointer id, another press) is no tap.
 * - Reduced motion: a still; a call runs the clock (`playing`), the car steps from floor to floor with no travel, then
 *   the card is a still again and nobody new arrives on their own; a call on the floor where the car stands with its
 *   doors open boards at once, with no walk.
 * Frame time is not timed here: the CI frame gate (scripts/frame-gate.ts) holds LIFT to its 4 ms budget, and `cards`
 * is no timing group (scripts/verify/groups.ts).
 * Also alone: `pnpm exec tsx scripts/verify/departures-lift.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { Pointer } from '../../src/engine/context'
import type { DotInstance } from '../../src/engine/types'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
import { lift, liftPlaying, liftState, resetLift } from '../../src/widgets/boards/departures-lift'
import { describe } from '../../src/engine/describe'
import { beginDrag, dragValue } from '../../src/engine/interaction/controls'
import { DT, FLOORS, LOOP, Phase, SCHEDULE, attractAt, callYou, carCall, newLift, openDoors, step } from '../../src/widgets/boards/departures-lift-sim'
import { floorY } from '../../src/widgets/boards/departures-lift-scene'
import { PANEL, stripAt } from '../../src/widgets/boards/departures-lift-panel'
import { checker, type Assert } from '../lib/check'

const p = lift, pitch = p.grid.pitch ?? 2.25
/** A frame of the card on screen (the host always passes its grid; a frame without one is a probe). */
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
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
    // the doors button pressed from the keyboard: the host presses it the way useControlInput's `press` does (a drag
    // from the control's corner), so its value must rise; a `map` that keeps the value would swallow Enter and Space
    const doors = p.controls!.find(c => c.key === 'doors')!
    const pressed = dragValue(doors, beginDrag(doors, 0, 0, { ...p.defaults }), { x: 0, y: 0 }).doors
    assert('lift: a keyboard press raises the doors button', pressed >= .5, `value ${pressed}`)
    t = untilIdle(t + .3)
    frame(t, { focus: 'doors' }); frame(t + .05, { focus: 'doors', data: { doors: 1 } }); frame(t + .1, { focus: 'doors', data: { doors: 0 } })
    assert('lift: Enter or Space on the focused doors button opens the doors', liftState().live!.phase === Phase.Opening || liftState().live!.phase === Phase.Dwell, `phase ${liftState().live!.phase}`)
    // a press with no visible focus and no pointer (a screen reader's click, or a key held down as #528 holds it): the
    // doors open, once; holding the button through the dwell asks for no extra time
    t = untilIdle(t + .2)
    const at = liftState().live!.car
    let held = t
    for (; held < t + 1.2; held += 1 / 24) frame(held, { data: { doors: 1 } })
    frame(held, { data: { doors: 0 } })
    const sr = liftState().live!
    assert('lift: a press with no visible focus and no pointer opens the doors once', sr.car === at && (sr.phase === Phase.Dwell || sr.phase === Phase.Closing) && sr.hold === 0, `phase ${sr.phase} hold ${sr.hold}`)
    t = held
    assert('lift: the card page leaves Enter to its buttons and links', !Object.keys(p.keys ?? {}).some(k => /Enter/.test(k)) && !('kenter' in p.defaults!))
    // keys: a digit calls a floor; the arrow keys on the building pick yours
    t = run(t + .2, t + 8)
    const target = (Math.round(liftState().live!.car) + 5) % FLOORS
    frame(t, { data: { [`k${target}`]: 1 } }); frame(t + .05, { data: { [`k${target}`]: 0 } })
    assert('lift: a digit key calls that floor', liftState().live!.you === target)
    frame(t + .1, { data: { floor: FLOORS - 1 } }); frame(t + .15, { data: { floor: FLOORS - 1 - 4 } })
    assert('lift: the arrow keys on the building move your call', liftState().live!.you === 4)
  }
  // ── probes ──
  {
    // a pointer press on the panel also raises the doors button (focused then, too): that press is a tap, read from the
    // pointer, never a key press as well
    resetLift()
    run(30, 34)
    frame(34, { focus: 'doors', data: { doors: 1 }, pointers: [pointer(PANEL.x0 + 10, PANEL.y0 + 40, true, 34)] })
    assert('lift: a pointer press that raises the doors button is not a key press', liftState().live === null)
    resetLift()
    run(0, 3)
    // a press held on the card, then the card's description is read (rm, t 0, no pointers, no grid): no tap
    frame(3, { pointers: [pointer(14, floorY(7) - 5, true, 3)] })
    describe(p, { data: { ...p.defaults }, reducedMotion: true })
    assert('lift: describe() leaves a held press alone (no call, no live lift)', liftState().live === null)
    const said = describe(p, { data: { ...p.defaults }, reducedMotion: true }).label
    assert('lift: describe() still says what the card shows', /floor/.test(said), said)
    // the card left mid-press (another page, or the board) under reduced motion, where the clock stands: its pointer
    // comes back hovering, from another press
    resetLift()
    const rm = { reducedMotion: true }
    frame(0, rm)
    frame(0, { ...rm, pointers: [pointer(14, floorY(7) - 5, true, 3)] })
    frame(0, { ...rm, pointers: [pointer(60, 70, false, 0)] })
    assert('lift: a press left over from another press is dropped without a call', liftState().live === null)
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
    // the host's clock may run on a while (another card's game, or the call's last frames): nobody new turns up
    for (const end = t + 30; t < end; t += 1 / 24) frame(t, { reducedMotion: true, playing: true })
    assert('lift: under reduced motion no autopilot riders start after a call', !liftPlaying(), JSON.stringify(liftState().live?.waiting))
    // a call on the floor where the car stands with its doors open boards at once (no walk)
    const s = newLift(4)
    openDoors(s)
    for (let i = 0; i < 40 && s.phase !== Phase.Dwell; i++) step(s, true)
    callYou(s, 4, 8, true)
    assert('lift: under reduced motion a call where the car stands boards at once', s.riders.includes(8) && s.walkers.length === 0, `riders ${s.riders} walkers ${s.walkers.length}`)
    // and with the doors shut, they open for you, and you board with no walk
    const q = newLift(2)
    callYou(q, 2, 7, true)
    let walked = false
    for (let i = 0; i < 60 && !q.riders.includes(7); i++) { step(q, true); if (q.walkers.length) walked = true }
    assert('lift: under reduced motion a call where the car stands with its doors shut opens them and boards at once', q.riders.includes(7) && !walked)
  }
  resetLift()
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/departures-lift.ts')) {
  const { assert, done } = checker('lift')
  liftChecks(assert)
  done('lift: all checks passed')
}
