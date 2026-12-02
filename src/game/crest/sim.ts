/**
 * CREST: a rover on endless hills, simulated at a fixed 60 Hz (four substeps per step), deterministic for a seed and
 * an input list. The chassis is a rigid body; each wheel is a point mass on a spring-damper strut along the chassis'
 * down axis. Wheels grip within a friction budget set by how hard they press on the ground, so a steep climb
 * spins out and a hard gas pops a wheelie. Gas and brake also tip the chassis in the air. The run ends when the
 * cab hits the ground (`flip`) or the tank is dry and the rover has stopped or coasted DRY_S seconds (`fuel`). Score = metres from the start.
 * Units: metres, seconds, y up, angle counter-clockwise (nose up while driving right).
 */
import { STEP_MS } from '../loop'
import { ground, terrain, type Terrain } from './terrain'

export const DT = STEP_MS / 1000
const SUB = 4, H = DT / SUB
const G = 9.8
/** Chassis mass and inertia, wheel mass and radius. */
const M = 1, I = .5, MW = .22
export const R = .5
/** Strut anchors (chassis-local x, y), the strut's rest length, its spring / damper along and across. */
export const AX = [-1.1, 1.1] as const
export const AY = -.2, REST = .55
const KS = 38, CS = 3.2, KL = 600, CL = 18, STOP = .3, KSTOP = 900
/** Drive: acceleration, top speed, brake, reverse; grip; rolling loss. */
const A_GAS = 7.5, V_MAX = 15, A_BRAKE = 12, A_REV = 3, V_REV = 3, MU = 1.15, ROLL = .25
/** Engine reaction (nose up) on the ground, and tip control in the air (rad/s²). */
const TQ_GROUND = 3.2, TQ_AIR = 6
/** Fuel burned per second idling / on the gas. */
export const BURN_IDLE = .012, BURN_GAS = .042
/** Seconds a dry rover may coast before the run ends. */
const DRY_S = 6
/** Chassis points that touch the ground: the hull (bounces off) and the cab (a crash). */
const HULL: readonly [number, number][] = [[-1.75, -.15], [1.75, -.15], [-.5, -.4], [.5, -.4], [1.85, .3], [-1.85, .5]]
export const CAB: readonly [number, number][] = [[-.7, 1.1], [.45, 1.1], [-.1, 1.15], [.85, .6]]

export const GAS = 1, BRAKE = 2
export type Over = '' | 'flip' | 'fuel'
export interface Wheel { x: number; y: number; vx: number; vy: number; spin: number; turn: number; down: boolean }
export interface Run {
  T: Terrain
  frame: number
  x: number; y: number; a: number; vx: number; vy: number; w: number
  wheels: [Wheel, Wheel]
  fuel: number
  /** Index of the next fuel can. */
  can: number
  dist: number
  over: Over
  /** Frame the run ended (−1 while it runs). */
  overAt: number
  /** Frames spent stopped with a dry tank or upside down; frames since the tank ran dry. */
  stuck: number
  dry: number
  /** Frames since both wheels last touched. */
  air: number
  cam: [number, number]
  /** Sound events since the caller last emptied the list (`crest:fuel`, `crest:crash`, …). */
  events: string[]
}

const wheelAt = (x: number, y: number): Wheel => ({ x, y, vx: 0, vy: 0, spin: 0, turn: 0, down: false })
export function newRun(seed: number): Run {
  const x = 3, y = R + REST - AY - .05
  return {
    T: terrain(seed), frame: 0, x, y, a: 0, vx: 0, vy: 0, w: 0,
    wheels: [wheelAt(x + AX[0], R), wheelAt(x + AX[1], R)],
    fuel: 1, can: 0, dist: 0, over: '', overAt: -1, stuck: 0, dry: 0, air: 0, cam: [x + 2, y + .8], events: [],
  }
}

/** Fuel can i: its x (m). Gaps grow with distance, with a little seeded jitter. */
export function canX(T: Terrain, i: number): number {
  const j = Math.sin(i * 12.9898 + T.seed * 78.233) * 43758.5453
  return 70 + 160 * i + 6 * i * i + 30 * (j - Math.floor(j))
}

const gnd: [number, number] = [0, 0]
/** Push point (px, py) with radius r out of the ground: [penetration, nx, ny] or null when clear. */
function touch(T: Terrain, px: number, py: number, r: number): [number, number, number] | null {
  ground(T, px, gnd)
  const s = gnd[1], inv = 1 / Math.sqrt(1 + s * s), p = r - (py - gnd[0]) * inv
  return p > 0 ? [p, -s * inv, inv] : null
}

function substep(s: Run, gas: boolean, brake: boolean) {
  const ca = Math.cos(s.a), sa = Math.sin(s.a)
  // gravity
  s.vy -= G * H
  for (const wh of s.wheels) wh.vy -= G * H
  // struts: each wheel sits at rest length along the chassis' down axis; a stiff spring keeps it there across
  const dx = sa, dy = -ca, lx = ca, ly = sa // down axis (local 0,−1) and side axis (local 1,0) in world
  for (let i = 0; i < 2; i++) {
    const wh = s.wheels[i], rx = AX[i] * ca - AY * sa, ry = AX[i] * sa + AY * ca
    const ax = s.x + rx, ay = s.y + ry, ex = wh.x - (ax + dx * REST), ey = wh.y - (ay + dy * REST)
    const vax = s.vx - s.w * ry, vay = s.vy + s.w * rx, rvx = wh.vx - vax, rvy = wh.vy - vay
    const ea = ex * dx + ey * dy, el = ex * lx + ey * ly, va = rvx * dx + rvy * dy, vl = rvx * lx + rvy * ly
    // the bump stop: past STOP of compression the strut goes stiff
    const fa = -KS * ea - CS * va + (ea < -STOP ? -KSTOP * (ea + STOP) : 0), fl = -KL * el - CL * vl
    const fx = fa * dx + fl * lx, fy = fa * dy + fl * ly
    wh.vx += (fx / MW) * H; wh.vy += (fy / MW) * H
    s.vx -= (fx / M) * H; s.vy -= (fy / M) * H
    s.w -= ((rx * fy - ry * fx) / I) * H
  }
  // engine reaction and air control
  const anyDown = s.wheels[0].down || s.wheels[1].down
  if (gas) s.w += (anyDown ? TQ_GROUND : TQ_AIR) * H
  if (brake && !anyDown) s.w -= TQ_AIR * H
  // integrate
  s.x += s.vx * H; s.y += s.vy * H; s.a += s.w * H
  for (const wh of s.wheels) { wh.x += wh.vx * H; wh.y += wh.vy * H }
  // wheel contacts: push out, take the inward speed away, then grip within MU × that impulse
  const share = (M + 2 * MW) / 2 / MW
  for (const wh of s.wheels) {
    const c = touch(s.T, wh.x, wh.y, R)
    wh.down = !!c
    if (!c) { wh.spin *= .995; if (gas) wh.spin = Math.min(wh.spin + 40 * H, V_MAX / R); continue }
    const [p, nx, ny] = c, tx = ny, ty = -nx
    wh.x += nx * p; wh.y += ny * p
    const vn = wh.vx * nx + wh.vy * ny, jn = vn < 0 ? -vn * 1.05 : 0
    wh.vx += nx * jn; wh.vy += ny * jn
    const vt = wh.vx * tx + wh.vy * ty
    let dv: number
    if (gas) dv = vt < V_MAX ? A_GAS * (1 - Math.max(0, vt) / V_MAX) * share * H : 0
    else if (brake) dv = vt > .3 ? -Math.min(vt, A_BRAKE * share * H) : vt > -V_REV ? -A_REV * share * H : 0
    else dv = -Math.sign(vt) * Math.min(Math.abs(vt), ROLL * share * H)
    const lim = MU * jn + 1e-4
    dv = dv > lim ? lim : dv < -lim ? -lim : dv
    wh.vx += tx * dv; wh.vy += ty * dv
    wh.spin = (vt + dv) / R
  }
  for (const wh of s.wheels) wh.turn += wh.spin * H
  // hull and cab contacts: rigid-body impulses with friction; a cab touch ends the run
  hull(s, HULL, false)
  hull(s, CAB, true)
}

function hull(s: Run, pts: readonly [number, number][], cab: boolean) {
  for (const [px, py] of pts) {
    const ca = Math.cos(s.a), sa = Math.sin(s.a), rx = px * ca - py * sa, ry = px * sa + py * ca
    const c = touch(s.T, s.x + rx, s.y + ry, .05)
    if (!c) continue
    const [p, nx, ny] = c, tx = ny, ty = -nx
    if (cab && !s.over) end(s, 'flip')
    s.x += nx * p * .8; s.y += ny * p * .8
    const vx = s.vx - s.w * ry, vy = s.vy + s.w * rx, vn = vx * nx + vy * ny
    if (vn >= 0) continue
    const rn = rx * ny - ry * nx, jn = (-1.2 * vn) / (1 / M + (rn * rn) / I)
    const vt = vx * tx + vy * ty, rt = rx * ty - ry * tx
    let jt = -vt / (1 / M + (rt * rt) / I)
    const lim = .6 * jn
    jt = jt > lim ? lim : jt < -lim ? -lim : jt
    s.vx += (nx * jn + tx * jt) / M; s.vy += (ny * jn + ty * jt) / M
    s.w += (rn * jn + rt * jt) / I
  }
}

function end(s: Run, why: Over) {
  s.over = why; s.overAt = s.frame
  s.events.push(why === 'flip' ? 'crest:crash' : 'crest:empty')
}

/** One fixed 1/60 s step with the held buttons (`GAS` | `BRAKE`). After the end the rover rolls on, unpowered. */
export function step(s: Run, buttons: number): void {
  const live = !s.over, gas = live && !!(buttons & GAS) && s.fuel > 0, brake = live && !!(buttons & BRAKE) && !gas
  for (let k = 0; k < SUB; k++) substep(s, gas, brake)
  s.frame++
  if (live) {
    const had = s.fuel
    s.fuel = Math.max(0, s.fuel - (gas ? BURN_GAS : BURN_IDLE) * DT)
    if (had > 0 && s.fuel === 0) s.events.push('crest:dry')
    s.dist = Math.max(s.dist, s.x - 3)
    // fuel cans: picked up by the rover passing over them, dropped if it flies far over
    const cx = canX(s.T, s.can)
    if (Math.abs(s.x - cx) < 1.8) {
      ground(s.T, cx, gnd)
      if (Math.abs(s.y - gnd[0]) < 3.6) { s.fuel = 1; s.can++; s.events.push('crest:fuel') }
    } else if (s.x > cx + 1.8) s.can++
    const slow = Math.hypot(s.vx, s.vy) < .5
    s.stuck = (s.fuel === 0 && slow) || (Math.cos(s.a) < -.2 && slow) ? s.stuck + 1 : 0
    s.dry = s.fuel === 0 ? s.dry + 1 : 0
    if (s.stuck > 60 || s.dry > DRY_S * 60) end(s, s.fuel === 0 ? 'fuel' : 'flip')
  }
  const down = s.wheels[0].down || s.wheels[1].down
  if (down && s.air > 24) s.events.push('crest:land')
  s.air = down ? 0 : s.air + 1
  // the camera leads the rover a little and eases after it (part of the state, so a replay frames the same)
  const tx = s.x + Math.max(-2, Math.min(4, s.vx * .3)), ty = s.y + .6
  s.cam[0] += (tx - s.cam[0]) * .12; s.cam[1] += (ty - s.cam[1]) * .08
}

/** A fixed-step clock: feed it real seconds, it steps whole 1/60 s frames (at most `max` per call). */
export interface Clock { acc: number }
export function advance(s: Run, c: Clock, seconds: number, buttons: number, max = 15): number {
  c.acc += Math.max(0, Math.min(.25, seconds))
  let n = 0
  while (c.acc >= DT - 1e-9 && n < max) { step(s, buttons); c.acc -= DT; n++ }
  if (n === max) c.acc = 0
  return n
}

/** A short fingerprint of the run state, for replay checks. */
export function runHash(s: Run): string {
  let h = 0x811c9dc5
  for (const v of [s.frame, s.x, s.y, s.a, s.vx, s.vy, s.w, s.fuel, s.can, s.dist, ...s.wheels.flatMap(w => [w.x, w.y, w.vx, w.vy])]) {
    const str = v.toPrecision(15)
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
