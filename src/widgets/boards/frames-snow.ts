/**
 * FRAMES · the filling station in the snow (#934): the scene's layout and its timelines. `./frames-snow-base.ts`
 * bakes the still part, `./frames-snow-paint.ts` draws a frame.
 *
 * A small filling station at night, off to the right of the frame, with a lot of dark around it. Back to front:
 * - Sky: almost black, a faint glow of snow light low down and over the station.
 * - A misty line of far trees on the horizon with a row of grey pines in it, then black pines with snow on every tier.
 * - The road: in from the horizon on the left, widening toward the camera, a pair of tyre tracks down it, plowed
 *   banks and snow poles along its edges.
 * - The station: a canopy over two pumps with four lamps under it, the price sign on its pole on the left (the one
 *   red: two prices), and a small shop on the right with a lit window and someone at the till.
 * - Snow lies on all of it: the canopy, the pumps, the sign, the shop roof, the pines and the ground.
 *
 * The loop (32 s): snow falls in three planes. It opens on an old saloon waiting at the pumps; it drives off to the
 * right, its tyre tracks fill in with snow over 16 s, and a car's lights come up the road again, it turns in and
 * waits. A tap on the canopy (or Enter) makes the lamps flicker out and
 * come back (`lampAt`). All of it is built from fixed seeds; a frame is a pure function of loop time, the wind and
 * the visitor's marks.
 */
import { clamp, hash01, smoothstep } from '../../engine/math'
import { W, H } from './frames-skyline'

/** Loop length (s). */
export const P = 32
/** Rows: the horizon (far snow meets the trees), the canopy's snow, fascia and underside, the pump island. */
export const HORIZON = 63, ROOF = 36, FASCIA = 39, UNDER = 44, ISLAND = 79
/** The canopy's columns, its four lamps (x, row), its two pillars (left column of each, two wide). */
export const CANOPY: [number, number] = [96, 162]
export const LAMPS: [number, number][] = [[107, 45], [121, 45], [137, 45], [151, 45]]
export const PILLARS = [101, 157]
/** The pumps: centre columns; their top row (the snow cap one above), the display rows. */
export const PUMPS = [116, 142], PUMP_TOP = 62
/** The price sign: its box (x0, y0, x1, y1), the pole's column (two wide), the price rows (top row of each). */
export const SIGN: [number, number, number, number] = [74, 15, 93, 38], POLE = 83, PRICES = [27, 33]
/** The shop: walls (x0, y0, x1, y1), the window, the door. */
export const SHOP: [number, number, number, number] = [162, 52, 191, 80]
export const WINDOW: [number, number, number, number] = [166, 58, 182, 71], DOOR: [number, number, number, number] = [185, 60, 189, 80]
/** The road: its vanishing point, the centre's lean and the half width per row below it. */
export const VP: [number, number] = [40, 61]
export const roadCentre = (y: number) => VP[0] + .4 * (y - VP[1])
export const roadHalf = (y: number) => Math.max(0, .8 * (y - VP[1]))
/** The car's own lane on the road (the right one, nearer the station): where its lights come down it. */
export const laneX = (y: number) => roadCentre(y) + .4 * roadHalf(y)

// ── the pines ─────────────────────────────────────────────────────────────────
/**
 * A pine: centre column, tip row, foot row, half width at the foot, and how near it stands: 0 the misty far row on
 * the horizon (a grey body, grey snow), 1 the dark pines that frame the shot (a black body, white snow).
 */
export type Pine = [x: number, top: number, foot: number, half: number, near: number]
export const PINES: Pine[] = [
  // the far row along the horizon, in the mist
  [50, 47, 63, 4, 0], [58, 43, 63, 5, 0], [67, 49, 63, 3.5, 0], [97, 46, 63, 4.5, 0], [110, 44, 63, 5, 0],
  [146, 45, 63, 5, 0], [158, 48, 63, 4, 0], [186, 42, 63, 5, 0],
  // the middle row: behind the sign, the canopy and the shop
  [26, 22, 64, 10, .55], [40, 34, 63, 7, .45], [92, 26, 63, 9, .5], [124, 18, 63, 11, .55], [172, 20, 63, 10, .55],
  // the near pines at the edges of the frame
  [-4, 0, 86, 21, 1], [198, 2, 88, 21, 1],
]
/** The far tree line's top row at column x: small crowns over a slow swell, soft in the mist. */
export const farTrees = (x: number) => 57.5 + 1.2 * hash01(x >> 2, 1, 9341) + (x % 4 === 0 || x % 4 === 3 ? 1 : 0) + 1.2 * Math.abs(((x / 23) % 2) - 1)

// ── the car ───────────────────────────────────────────────────────────────────
/**
 * The car's story (s): its lights show, it reaches the turn, turns side on, parks, leaves, is gone. Story time runs
 * STORY ahead of loop time, so the loop opens on the car waiting at the pumps.
 */
export const CAR = { show: 10, turn: 15, side: 15.5, park: 18.6, go: 24, gone: 27.6 }, STORY = 21
/** Story time at loop time lt. */
export const storyAt = (lt: number) => (((lt + STORY) % P) + P) % P
/** Its side view: length (cells), its front column when it turns side on, parked and gone; its top and wheel rows. */
export const CAR_LEN = 52, FRONT_IN = 84, FRONT_PARK = 147, FRONT_OUT = 250, CAR_TOP = 76, CAR_FOOT = 94
/** Tyre tracks fill in over this long (s). */
export const FILL = 16
/** The rows of the two ruts the car leaves, far and near wheels. */
export const RUTS = [91, 95]
/** Where the car is at loop time lt: none, coming down the road (`s` 0 far to 1 near, at x, y), or side on (front column). */
export type CarAt = { kind: 'none' } | { kind: 'front'; x: number; y: number; s: number; fade: number } | { kind: 'side'; front: number; moving: boolean }
const easeOut = (u: number) => 1 - (1 - u) * (1 - u), easeIn = (u: number) => u * u
export function carAt(loopT: number): CarAt {
  const lt = storyAt(loopT)
  if (lt < CAR.show || lt >= CAR.gone) return { kind: 'none' }
  if (lt < CAR.side) {
    // down the lane: far and slow, then near and quick, as a car seen head on looks
    const u = clamp((lt - CAR.show) / (CAR.side - CAR.show)), y = VP[1] + .5 + 25 * u * u
    return { kind: 'front', x: laneX(y), y, s: u, fade: smoothstep(CAR.show, CAR.show + .8, lt) }
  }
  if (lt < CAR.park) return { kind: 'side', front: FRONT_IN + (FRONT_PARK - FRONT_IN) * easeOut((lt - CAR.side) / (CAR.park - CAR.side)), moving: true }
  if (lt < CAR.go) return { kind: 'side', front: FRONT_PARK, moving: false }
  return { kind: 'side', front: FRONT_PARK + (FRONT_OUT - FRONT_PARK) * easeIn((lt - CAR.go) / (CAR.gone - CAR.go)), moving: true }
}
/** When the car's tyres passed column x (story time), or -1 where it never drives. Inverse of the side-on timeline. */
export function laidAt(x: number): number {
  if (x < FRONT_IN - CAR_LEN + 10 || x > W + 2) return -1
  // a column is laid when the car's front wheels reach it (ten cells behind the front)
  const f = x + 10
  if (f <= FRONT_IN) return CAR.side
  if (f <= FRONT_PARK) { const e = (f - FRONT_IN) / (FRONT_PARK - FRONT_IN); return CAR.side + (CAR.park - CAR.side) * (1 - Math.sqrt(1 - e)) }
  return CAR.go + (CAR.gone - CAR.go) * Math.sqrt((f - FRONT_PARK) / (FRONT_OUT - FRONT_PARK))
}
/** How deep the tracks at column x are at loop time lt: 1 just laid, 0 filled in. */
export function trackAt(x: number, lt: number): number {
  const t0 = laidAt(x)
  if (t0 < 0) return 0
  const age = (((storyAt(lt) - t0) % P) + P) % P
  return 1 - smoothstep(0, FILL, age)
}

// ── the lamps ─────────────────────────────────────────────────────────────────
/** Lamp levels: out, dim (a flash or warming up), on. */
export const OUT = 0, DIM = 1, ON = 2
/**
 * The lamps s seconds after a tap: they flicker out, stay dark for a while, then flicker back and warm up. A flash
 * lights them for .15 s; there are never more than two in a second.
 */
export const FLICKER = 4.6
export function lampAt(s: number): number {
  if (!(s >= 0) || s >= FLICKER) return ON
  if (s < .12) return OUT
  if (s < .3) return DIM
  if (s < .9) return OUT
  if (s < 1.05) return ON
  if (s < 3.4) return OUT
  if (s < 3.55) return DIM
  if (s < 3.9) return OUT
  return DIM
}

// ── the snow ──────────────────────────────────────────────────────────────────
/** Margins round the frame the flakes wrap through (cells). */
export const MX = 12, MY = 6, SX = W + 2 * MX, SY = H + 2 * MY
/**
 * The three planes, far to near: how many flakes, laps down the frame per loop, laps across per step of wind, the
 * sway's reach (cells), and whether the station hides them (the far plane falls behind it).
 */
export interface Plane { n: number; fall: number; drift: number; sway: number; behind: boolean; seed: number }
export const PLANES: readonly Plane[] = [
  { n: 1300, fall: 3, drift: 1, sway: .6, behind: true, seed: 9350 },
  { n: 340, fall: 6, drift: 2, sway: 1.2, behind: false, seed: 9351 },
  { n: 90, fall: 9, drift: 3, sway: 1.8, behind: false, seed: 9352 },
]
/** A plane's flakes: start x, start y, sway beats a loop, sway phase, brightness share. */
export interface Flakes { x0: Float32Array; y0: Float32Array; beat: Uint8Array; ph: Float32Array; v: Float32Array }
export const flakes: Flakes[] = PLANES.map(p => {
  const f: Flakes = { x0: new Float32Array(p.n), y0: new Float32Array(p.n), beat: new Uint8Array(p.n), ph: new Float32Array(p.n), v: new Float32Array(p.n) }
  for (let i = 0; i < p.n; i++) {
    f.x0[i] = hash01(i, 1, p.seed) * SX; f.y0[i] = hash01(i, 2, p.seed) * SY
    f.beat[i] = 2 + Math.floor(hash01(i, 3, p.seed) * 4); f.ph[i] = hash01(i, 4, p.seed); f.v[i] = hash01(i, 5, p.seed)
  }
  return f
})
/** The wind's steps (the arrow keys), and the step a card opens on: a light breeze to the right. */
export const WIND_MIN = -3, WIND_MAX = 3, WIND_DEFAULT = 1
export const windOf = (data: Record<string, number>) => Math.max(WIND_MIN, Math.min(WIND_MAX, Math.round(data.wind ?? WIND_DEFAULT)))
/** The wind as the title row reads it: CALM, or arrows the way it blows, one a step. */
export const windText = (w: number) => (w === 0 ? 'CALM' : `WIND ${(w > 0 ? '>' : '<').repeat(Math.abs(w))}`)
/** The same reading in words, for a screen reader and the card's name (#413): the arrows are drawn, not said. */
export const windSaid = (w: number) => (w === 0 ? 'CALM' : `WIND ${Math.abs(w)} ${w > 0 ? 'RIGHT' : 'LEFT'}`)
