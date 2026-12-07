/**
 * LIFT (#534): the lift as a fixed-step state machine, framework-free and deterministic.
 *
 * One car serves ten floors (0 = ground) with collective control: it keeps its direction while there is a stop ahead,
 * then turns. A stop is a floor where people wait (a hall call), your own hall call (`you`, the board's one red), or a
 * rider's destination (a car call). At a stop the doors open, riders for that floor step out, the people waiting step
 * in and press their floors, and the doors close. The car accelerates and brakes so it lands exactly on the floor.
 *
 * Under reduced motion (`rm`) the car steps floor to floor with no travel, the doors snap, and people appear where
 * they are going instead of walking.
 */

export const DT = 1 / 30
export const FLOORS = 10
/** Car speed (floors/s) and acceleration (floors/s²); door travel, the shortest dwell, the reduced-motion hop (s). */
const VMAX = 1.7, ACC = 2.4, DOOR = .55, DWELL = 1.3, HOP = .45
/** Lobby x (card cells) where people wait, the car's door x, where a walker leaving the lobby vanishes, walking speed (cells/s). */
export const WAIT_X = [20, 15], DOOR_X = 34, GONE_X = 8, WALK = 16
const MAX_RIDERS = 3

export const Phase = { Idle: 0, Move: 1, Opening: 2, Dwell: 3, Closing: 4 } as const
export type Phase = (typeof Phase)[keyof typeof Phase]
/** A figure walking between the lobby and the car on floor `f`; `dest` is its floor once aboard (-1 when leaving). */
export interface Walker { f: number; x: number; dest: number }
export interface Lift {
  /** Car position in floors, speed (floors/s), travel direction. */
  car: number; v: number; dir: -1 | 0 | 1
  phase: Phase; ph: number
  /** Doors 0 shut .. 1 open. */
  doors: number
  /** Your hall call (-1: none), lit red until the car arrives. */
  you: number
  /** Destinations of the people waiting on each floor. */
  waiting: number[][]
  /** Destinations of the riders in the car (one per person), and floors picked on the panel (car calls). */
  riders: number[]
  calls: number[]
  walkers: Walker[]
  /** The floor on the panel, the one before it and seconds since it changed (the numeral rolls). */
  shown: number; prev: number; roll: number
  /** Arrow scroll (cells), the reduced-motion hop timer, extra dwell asked for (s), steps taken. */
  arrow: number; hop: number; hold: number; n: number
  /** Destination of the next person who answers your call. */
  youDest: number
}

export const newLift = (floor = 0): Lift => ({
  car: floor, v: 0, dir: 0, phase: Phase.Idle, ph: 0, doors: 0, you: -1,
  waiting: Array.from({ length: FLOORS }, () => []), riders: [], calls: [], walkers: [],
  shown: floor, prev: floor, roll: 9, arrow: 0, hop: 0, hold: 0, n: 0, youDest: -1,
})
export function copyLift(s: Lift): Lift {
  return { ...s, waiting: s.waiting.map(w => [...w]), riders: [...s.riders], calls: [...s.calls], walkers: s.walkers.map(w => ({ ...w })) }
}

/** Is there a reason to stop at floor f? */
const demand = (s: Lift, f: number) => s.you === f || s.waiting[f].length > 0 || s.riders.includes(f) || s.calls.includes(f) || s.walkers.some(w => w.dest === f && w.f !== f)
/** Floors with a reason to stop, strictly ahead of position `p` in direction `d`. */
function ahead(s: Lift, p: number, d: number): number[] {
  const out: number[] = []
  for (let f = 0; f < FLOORS; f++) if ((d > 0 ? f > p + 1e-6 : f < p - 1e-6) && demand(s, f)) out.push(f)
  return d > 0 ? out : out.reverse()
}
/** Stopped at a floor: the direction to leave in (keep going while there is a stop ahead, else turn), or 0. */
function nextDir(s: Lift): -1 | 0 | 1 {
  const f = Math.round(s.car)
  if (s.dir !== 0 && ahead(s, f, s.dir).length) return s.dir
  if (ahead(s, f, -(s.dir || 1)).length) return (-(s.dir || 1)) as -1 | 1
  if (ahead(s, f, s.dir || 1).length) return (s.dir || 1) as -1 | 1
  return 0
}

/**
 * Your hall call on floor f (replaces an earlier one). `dest`: where you go once aboard. With the car standing at f
 * and its doors open you step in at once (`rm`: aboard with no walk); with them shut or closing they open for you.
 */
export function callYou(s: Lift, f: number, dest: number, rm = false) {
  if (f < 0 || f >= FLOORS) return
  const here = Math.round(s.car) === f && s.v === 0 && s.phase !== Phase.Move
  if (here && s.phase === Phase.Dwell) { board(s, f, [dest], rm); return }
  s.you = f; s.youDest = dest
  if (here) openDoors(s)
}
/** People arrive at floor f and press the call button. */
export function arrive(s: Lift, f: number, dests: number[]) {
  const w = s.waiting[f]
  for (const d of dests) if (w.length < WAIT_X.length && d !== f) w.push(d)
}
/** A car call from the panel: the car will stop at f. Shown on the panel strip in white. */
export function carCall(s: Lift, f: number) {
  if (f < 0 || f >= FLOORS || s.calls.includes(f)) return
  s.calls.push(f)
}
/** A person boards, bound for f. */
const ride = (s: Lift, f: number) => { if (s.riders.length < MAX_RIDERS) s.riders.push(f); else carCall(s, f) }
/** The doors button: open the doors when the car stands at a floor, or hold them open a little longer. */
export function openDoors(s: Lift) {
  if (s.phase === Phase.Move) return
  if (s.phase === Phase.Dwell) { s.hold = Math.min(3, s.hold + 1.5); return }
  if (s.phase === Phase.Closing) { s.phase = Phase.Opening; s.ph = (1 - s.doors) * DOOR; return }
  if (s.phase === Phase.Idle) { s.phase = Phase.Opening; s.ph = 0 }
}

/** People step in at floor f: they walk from the lobby, or under reduced motion (`rm`) they are aboard at once. */
function board(s: Lift, f: number, dests: number[], rm: boolean) {
  if (rm) { for (const d of dests) ride(s, d); return }
  dests.forEach((d, i) => s.walkers.push({ f, x: WAIT_X[i] ?? WAIT_X[WAIT_X.length - 1], dest: d }))
}

function land(s: Lift, f: number) {
  s.car = f; s.v = 0; s.phase = Phase.Opening; s.ph = 0
}

export function step(s: Lift, rm: boolean) {
  s.n++
  s.roll += DT
  const f = Math.round(s.car)
  switch (s.phase) {
    case Phase.Idle: {
      if (demand(s, f) && s.v === 0) { openDoors(s); break }
      const d = nextDir(s)
      if (d) { s.dir = d; s.phase = Phase.Move; s.ph = 0; s.hop = 0 }
      else s.dir = 0
      break
    }
    case Phase.Move: {
      const stops = ahead(s, s.car, s.dir)
      if (!stops.length) { s.v = 0; s.car = Math.round(s.car); s.phase = Phase.Idle; break }
      if (rm) {
        // no travel: the car is at a floor, then at the next one
        s.hop += DT
        if (s.hop >= HOP) { s.hop = 0; s.car = Math.round(s.car) + s.dir; if (s.car === stops[0]) land(s, stops[0]) }
        break
      }
      // the nearest stop the car can still brake for
      const brake = (s.v * s.v) / (2 * ACC)
      const target = stops.find(t => Math.abs(t - s.car) >= brake - s.v * DT - 1e-3) ?? stops[stops.length - 1]
      const rest = Math.abs(target - s.car)
      s.v = Math.min(VMAX, s.v + ACC * DT, Math.sqrt(2 * ACC * rest))
      const move = s.v * DT
      if (move >= rest - 1e-4) land(s, target)
      else s.car += s.dir * move
      s.arrow += DT * 26
      break
    }
    case Phase.Opening: {
      s.ph += DT
      s.doors = rm ? 1 : Math.min(1, s.ph / DOOR)
      if (s.doors >= 1) {
        // riders for this floor step out; the people waiting and you step in
        const out = s.riders.filter(d => d === f).length
        s.riders = s.riders.filter(d => d !== f); s.calls = s.calls.filter(d => d !== f)
        const ins = s.waiting[f].splice(0)
        if (s.you === f) { ins.push(s.youDest >= 0 && s.youDest !== f ? s.youDest : (f + 5) % FLOORS); s.you = -1 }
        if (!rm) for (let k = 0; k < out; k++) s.walkers.push({ f, x: DOOR_X + 2 + k * 4, dest: -1 })
        board(s, f, ins, rm)
        s.phase = Phase.Dwell; s.ph = 0
      }
      break
    }
    case Phase.Dwell: {
      s.ph += DT
      let busy = false
      for (const w of s.walkers) {
        if (w.f !== f) continue
        if (w.dest >= 0) { w.x += WALK * DT; if (w.x >= DOOR_X) { ride(s, w.dest); w.f = -1 } else busy = true }
        else { w.x -= WALK * DT; if (w.x <= GONE_X) w.f = -1 }
      }
      s.walkers = s.walkers.filter(w => w.f >= 0)
      // someone who arrived while the doors stood open steps in too
      if (s.waiting[f].length) board(s, f, s.waiting[f].splice(0), rm)
      if (s.you === f) { board(s, f, [s.youDest >= 0 && s.youDest !== f ? s.youDest : (f + 5) % FLOORS], rm); s.you = -1 }
      if (!busy && s.ph >= DWELL + s.hold) { s.phase = Phase.Closing; s.ph = 0; s.hold = 0 }
      break
    }
    case Phase.Closing: {
      s.ph += DT
      s.doors = rm ? 0 : Math.max(0, 1 - s.ph / DOOR)
      if (s.doors <= 0) {
        s.phase = Phase.Idle; s.ph = 0
        const d = nextDir(s)
        s.dir = d
      }
      break
    }
  }
  // leavers keep walking off after the doors shut
  if (s.phase !== Phase.Dwell) {
    for (const w of s.walkers) if (w.dest < 0) { w.x -= WALK * DT; if (w.x <= GONE_X) w.f = -1 }
    s.walkers = s.walkers.filter(w => w.f >= 0)
  }
  const shown = Math.round(s.car)
  if (shown !== s.shown) { s.prev = s.shown; s.shown = shown; s.roll = 0 }
}

// ── the attract loop ─────────────────────────────────────────────────────────
/** People arriving while nobody plays: [loop time (s), floor, their floors]. Floor -1 marks your call: [t, -1, [floor, dest]]. */
export const SCHEDULE: [number, number, number[]][] = [
  [.4, 0, [6, 9]],
  [4.6, -1, [1, 0]],
  [5.5, 3, [0]],
  [11.5, 5, [0]],
]
/** The loop's length (s): the car is home at 0, doors shut, everyone gone, well before it wraps. */
export const LOOP = 38
/** The attract state at loop time `lt`, stepped from a cached run (rewound only when time goes back). */
let demo = newLift(), demoN = 0
export function attractAt(lt: number): Lift {
  const target = Math.floor(lt / DT + 1e-6)
  if (demoN > target) { demo = newLift(); demoN = 0 }
  while (demoN < target) {
    const t0 = demoN * DT, t1 = t0 + DT
    for (const [at, f, d] of SCHEDULE) if (at >= t0 && at < t1) { if (f < 0) callYou(demo, d[0], d[1]); else arrive(demo, f, d) }
    step(demo, false)
    demoN++
  }
  return demo
}
