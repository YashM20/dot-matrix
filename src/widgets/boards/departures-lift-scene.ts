/**
 * LIFT (#534): the building. A ten-floor section in cabinet projection: every cut room shows its floor, its left wall
 * and its back wall going back up and to the right, so the floors read as rooms with depth. Each floor has a lift
 * lobby (where people wait, one object in it) and a stair flight; the shaft between them is lit by a lamp on the car's
 * roof, with guide rails for the car and the counterweight. On the roof a machine room holds the sheave and the motor.
 *
 * The building is painted into a cell buffer (value + tone per card cell), the static parts once; each frame copies it
 * and paints the moving parts on top. The buffer is one multi-tone field, so it goes Field → Grid Sampler → Renderer
 * like every card. The panel beside it is `./departures-lift-panel.ts`.
 */
import type { CellBounds, Field, Layer, Tone } from '../../engine/types'
import { TILE } from '../types'
import { DOOR_X, FLOORS, WAIT_X, type Lift } from './departures-lift-sim'

const W = TILE.cols, H = TILE.rows, N = W - 1
const TONES: (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'active']
const Ink = { None: 0, Faint: 1, Mid: 2, Idle: 3, Value: 4, Red: 5 } as const
type Ink = (typeof Ink)[keyof typeof Ink]

/** A value + tone per card cell; later paints win. */
class Paint {
  v = new Float32Array(W * H)
  t = new Uint8Array(W * H)
  set(x: number, y: number, value: number, ink: Ink) {
    x = Math.round(x); y = Math.round(y)
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = y * W + x
    this.v[i] = value; this.t[i] = value > 0 ? ink : 0
  }
  clear(x: number, y: number) { this.set(x, y, 0, Ink.None) }
  rect(x0: number, y0: number, x1: number, y1: number, value: number, ink: Ink) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, value, ink)
  }
  /** A hand-made bitmap: '#' = `ink` at `value`, '+' = `dim` in Mid, '.' = clear, ' ' = leave. */
  bitmap(rows: readonly string[], x: number, y: number, value: number, ink: Ink, dim = .5) {
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === '#') this.set(x + c, y + r, value, ink)
      else if (ch === '+') this.set(x + c, y + r, dim, Ink.Mid)
      else if (ch === '.') this.clear(x + c, y + r)
    }))
  }
  copyFrom(o: Paint) { this.v.set(o.v); this.t.set(o.t) }
  layer(): Layer {
    const { v, t } = this
    const at = (u: number, w: number) => {
      const c = Math.round(u * N), r = Math.round(w * N)
      return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
    }
    const field: Field = (u, w) => { const i = at(u, w); return i < 0 ? 0 : v[i] }
    // the sampler reads the buffer straight off on the card grid, only inside the building
    field.cells = { data: v, cols: W, rows: H }
    field.bounds = [0, 0, BX1 + D + 3, H - 1]
    return { field, toneOf: (_, u, w) => { const i = at(u, w); return i < 0 ? undefined : TONES[t[i]] } }
  }
}

// ── geometry (card cells) ─────────────────────────────────────────────────────
export const FH = 11, GROUND = 136
/** Floor level (top of the slab) of floor `f`, 0 = ground. */
export const floorY = (f: number) => GROUND - f * FH
const SLAB = 2, D = 3, FD = 3, LD = 4 // slab rows; back wall shift; floor plane rows; left wall width
const BX0 = 3, BX1 = 70 // outer walls, 2 cells each
export const SHAFT = { x0: 30, x1: 57 } // shaft walls at x0, x0+1 and x1-1, x1
const STAIR_X0 = SHAFT.x1 + 1
export const CAR = { x0: 33, w: 14, h: 10, d: 3 }
const CW = { x0: 51, w: 4, h: 11, d: 1 }
const SHEAVE = { cx: 46, cy: 17, r: 6 }
const RAILS = [35, 47], CW_RAILS = [50, 55]
const ROOF = floorY(FLOORS)
const LAMP_X = 27
/** The building's box: taps here call the lift (rows of whole floors). */
export const BUILDING: [number, number, number, number] = [BX0, ROOF - 16, BX1 + D - BX0 + 1, GROUND + 4 - (ROOF - 16)]
/** Floor under card row y (clamped). */
export const floorAt = (y: number) => Math.max(0, Math.min(FLOORS - 1, Math.floor((GROUND - y) / FH)))
/** The car's box at position `car` (floors), for taps. */
export const carBox = (car: number): [number, number, number, number] => {
  const y1 = Math.round(GROUND - car * FH) - 1
  return [CAR.x0 - 1, y1 - CAR.h - CAR.d - 2, CAR.w + CAR.d + 2, CAR.h + CAR.d + 4]
}

/** One cut room, calm: a flat back wall, a flat floor plane receding up-right, the left wall's face in a finer texture. */
function room(p: Paint, x0: number, x1: number, y0: number, y1: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const up = y1 - y
    const floor = up < FD && x - x0 >= up
    const left = !floor && x - x0 < LD && up >= x - x0 - (LD - FD)
    if (floor) p.set(x, y, up === 0 ? .85 : .7, Ink.Idle)
    else if (left) p.set(x, y, .3, Ink.Mid)
    else p.set(x, y, up === FD ? .3 : .45, Ink.Mid)
  }
}

/** One thing in each lobby, bold, with a clear rim so it reads against the wall ('+' = its dim parts). */
const THINGS: Record<string, { rows: readonly string[]; dy: number }> = {
  plant: { rows: ['.......', '.#.#.#.', '..###..', '.#.#.#.', '..###..', '...#...', '..###..', '..###..'], dy: 0 },
  bench: { rows: ['........', '.######.', '.######.', '.#....#.', '.#....#.'], dy: 0 },
  window: { rows: ['.........', '.#######.', '.#+++#+#.', '.#+++#+#.', '.#######.'], dy: -4 },
  picture: { rows: ['.......', '.#####.', '.#+++#.', '.#####.', '.......'], dy: -4 },
  lamp: { rows: ['.....', '.###.', '.###.', '..#..', '..#..', '..#..', '.###.'], dy: 0 },
  chair: { rows: ['......', '.#....', '.#....', '.####.', '.#..#.'], dy: 0 },
}
const LOBBY: (keyof typeof THINGS)[] = ['bench', 'plant', 'window', 'lamp', 'picture', 'plant', 'chair', 'window', 'plant', 'picture']

function paintBuilding(p: Paint) {
  // the side facade, receding up-right from the right outer wall: a window per floor
  for (let c = 1; c <= D; c++) for (let y = ROOF - 2 - c; y <= GROUND + 1 - c; y++) {
    const fy = (GROUND - (y + c)) % FH, win = fy >= 4 && fy <= 8 && c === 2
    p.set(BX1 + c, y, win ? .3 : .5, Ink.Mid)
  }
  // the roof's top face
  for (let r = 1; r <= D; r++) for (let x = BX0 + r; x <= BX1 + r; x++) p.set(x, ROOF - 2 - r, r === D ? .6 : .45, Ink.Mid)
  for (let f = 0; f < FLOORS; f++) {
    const y1 = floorY(f) - 1, y0 = floorY(f + 1) + SLAB
    room(p, BX0 + 2, SHAFT.x0 - 1, y0, y1)
    room(p, STAIR_X0, BX1 - 2, y0, y1)
    const th = THINGS[LOBBY[f]]
    p.bitmap(th.rows, BX0 + 2 + LD + 1, y1 - FD + 1 - th.rows.length + th.dy, .8, Ink.Idle)
    // the landing: a door frame over the opening into the shaft
    p.rect(SHAFT.x0 - 3, y1 - 8, SHAFT.x0 - 1, y1 - 8, .8, Ink.Idle)
    for (let y = y1 - 7; y <= y1 - FD; y++) p.set(SHAFT.x0 - 3, y, .7, Ink.Idle)
    // the stair flight: solid steps rising to the right, a landing at the top
    for (let s = 0; s < 4; s++) p.rect(STAIR_X0 + 1 + s * 2, y1 - 1 - s * 2, BX1 - 2, y1 - s * 2, .85, Ink.Idle)
    p.rect(STAIR_X0, y0, STAIR_X0 + 2, y0, .85, Ink.Idle)
  }
  // slabs, cut: floor levels 0..10 across the building, open where the shaft runs
  for (let f = 0; f <= FLOORS; f++) {
    const y = floorY(f)
    for (let x = BX0; x <= BX1; x++) {
      if (f > 0 && f < FLOORS && x > SHAFT.x0 + 1 && x < SHAFT.x1 - 1) continue
      p.set(x, y, 1, Ink.Idle); p.set(x, y + 1, .8, Ink.Mid)
    }
  }
  // outer and shaft walls, cut; the lobby side of the shaft is open at each landing
  for (let y = ROOF; y <= GROUND + 1; y++) for (const x of [BX0, BX0 + 1, BX1 - 1, BX1, SHAFT.x0, SHAFT.x0 + 1, SHAFT.x1 - 1, SHAFT.x1]) {
    const f = Math.floor((GROUND - y) / FH), fy = (GROUND - y) - f * FH
    if ((x === SHAFT.x0 || x === SHAFT.x0 + 1) && fy >= 1 && fy <= 7 && f < FLOORS) continue
    const glass = (x <= BX0 + 1 || x >= BX1 - 1) && fy >= 4 && fy <= 8 && f < FLOORS
    p.set(x, y, glass ? .3 : .75, glass ? Ink.Mid : Ink.Idle)
  }
  p.rect(SHAFT.x0, GROUND, SHAFT.x1, GROUND + 1, 1, Ink.Idle) // the pit floor
  // roof parapet; the machine room over the shaft, a box with its own top and side
  p.rect(BX0, ROOF - 2, BX0 + 1, ROOF - 1, .8, Ink.Idle); p.rect(BX1 - 1, ROOF - 2, BX1, ROOF - 1, .8, Ink.Idle)
  const MR0 = ROOF - 15
  for (let y = MR0; y < ROOF; y++) for (let x = SHAFT.x0; x <= SHAFT.x1; x++) {
    const wall = x <= SHAFT.x0 + 1 || x >= SHAFT.x1 - 1 || y <= MR0 + 1
    p.set(x, y, wall ? .8 : .35, wall ? Ink.Idle : Ink.Mid)
  }
  for (let r = 1; r <= 3; r++) {
    for (let x = SHAFT.x0 + r; x <= SHAFT.x1 + r; x++) p.set(x, MR0 - r, .5, Ink.Mid)
    for (let y = MR0 - r; y < ROOF - r; y++) p.set(SHAFT.x1 + r, y, .55, Ink.Mid)
  }
  p.rect(SHAFT.x0 + 4, ROOF - 7, SHAFT.x0 + 8, ROOF - 3, .85, Ink.Idle) // the motor
  p.rect(SHAFT.x0 + 9, ROOF - 5, SHAFT.x0 + 10, ROOF - 5, .85, Ink.Idle)
  // the street
  for (let x = 0; x <= BX1 + D + 2; x++) { p.set(x, GROUND + 2, .6, Ink.Mid); p.set(x, GROUND + 3, .4, Ink.Mid) }
}

let base: Paint | undefined, baseCopied = false
const frameBuf = new Paint(), prevLive = new Paint()
let hasPrevLive = false
/** Card-cell box covering every moving part of the building (walkers, lamps, shaft, car, counterweight, sheave). */
const MOVING: CellBounds = [8, 10, 56, 135]
function copyBox(dst: Paint, src: Paint, [x0, y0, x1, y1]: CellBounds) {
  for (let y = y0; y <= y1; y++) {
    const a = y * W + x0, b = y * W + x1 + 1
    dst.v.set(src.v.subarray(a, b), a)
    dst.t.set(src.t.subarray(a, b), a)
  }
}
function diffBox(a: Paint, b: Paint, [x0, y0, x1, y1]: CellBounds): CellBounds | null {
  let c0 = W, r0 = H, c1 = -1, r1 = -1
  const av = a.v, at = a.t, bv = b.v, bt = b.t
  for (let y = y0; y <= y1; y++) {
    let i = y * W + x0
    for (let x = x0; x <= x1; x++, i++) {
      if (av[i] === bv[i] && at[i] === bt[i]) continue
      if (x < c0) c0 = x; if (y < r0) r0 = y; if (x > c1) c1 = x; if (y > r1) r1 = y
    }
  }
  return c0 <= c1 ? [c0, r0, c1, r1] : null
}
export function resetBuildingDirty() { hasPrevLive = false }

/** The shaft: a concrete back wall in a fine texture, lit round the lamp on the car's roof; rails; a bracket per floor. */
function paintShaft(p: Paint, car: number) {
  const cy = GROUND - car * FH - CAR.h - CAR.d, cx = CAR.x0 + CAR.w / 2 + D
  for (let y = ROOF + SLAB; y <= GROUND - 1; y++) for (let x = SHAFT.x0 + 2; x <= SHAFT.x1 - 2; x++) {
    const left = x - (SHAFT.x0 + 2) < D, light = Math.max(0, 1 - Math.hypot((x - cx) * 1.5, y - cy) / 36)
    p.set(x, y, left ? .3 + .25 * light : .32 + .6 * light, light > .55 ? Ink.Idle : Ink.Mid)
  }
  for (let y = ROOF + SLAB; y <= GROUND - 1; y++) {
    for (const x of RAILS) p.set(x, y, .75, Ink.Idle)
    for (const x of CW_RAILS) p.set(x, y, .6, Ink.Idle)
  }
  for (let f = 0; f < FLOORS; f++) {
    const y = floorY(f) - 6
    for (const x of [...RAILS, ...CW_RAILS]) { p.set(x - 1, y, .8, Ink.Idle); p.set(x + 1, y, .8, Ink.Idle) }
  }
}

const PERSON = [
  ['.##.', '.##.', '####', '####', '####', '.##.', '.##.', '.##.'],
  ['.##.', '.##.', '####', '####', '####', '.##.', '#..#', '#..#'],
] as const

function paintCar(p: Paint, s: Lift) {
  const x0 = CAR.x0, x1 = x0 + CAR.w - 1, y1 = Math.round(GROUND - s.car * FH) - 1, y0 = y1 - CAR.h + 1
  for (let r = 1; r <= CAR.d; r++) {
    for (let x = x0 + r; x <= x1 + r; x++) p.set(x, y0 - r, .8, Ink.Idle)
    for (let y = y0 - r; y <= y1 - r; y++) p.set(x1 + r, y, .6, Ink.Mid)
  }
  for (let x = x0; x <= x1; x++) { p.set(x, y0, 1, Ink.Value); p.set(x, y1, 1, Ink.Value) }
  for (let y = y0; y <= y1; y++) { p.set(x0, y, 1, Ink.Value); p.set(x1, y, 1, Ink.Value) }
  // the lit cab; riders stand in it as silhouettes
  for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) p.set(x, y, y === y0 + 1 ? .95 : .7, Ink.Value)
  s.riders.slice(0, 3).forEach((_, i) => PERSON[0].forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') p.clear(x0 + 1 + i * 4 + c, y0 + 1 + r) })))
  // the doors: two leaves meeting at the centre line, sliding apart
  const half = (CAR.w - 2) / 2, open = Math.round(s.doors * (half - 1))
  for (let y = y0 + 1; y < y1; y++) for (let k = 0; k < half - open; k++) {
    const edge = k === half - open - 1
    p.set(x0 + 1 + k, y, edge ? .95 : .75, Ink.Value); p.set(x1 - 1 - k, y, edge ? .95 : .75, Ink.Value)
  }
  if (open === 0) for (let y = y0 + 1; y < y1; y++) p.clear(x0 + half, y) // the centre line
  // the sling: a crosshead over the roof on two stiles, where the ropes hitch; the ropes up to the sheave
  const ch = y0 - CAR.d - 2
  for (let x = x0 + 2; x <= x1 + 1; x++) { p.set(x, ch, 1, Ink.Value); p.set(x, ch + 1, .8, Ink.Idle) }
  for (let y = ch; y < y0; y++) { p.set(x0 + 2, y, 1, Ink.Value); p.set(x1 + 1, y, 1, Ink.Value) }
  const rx = SHEAVE.cx - SHEAVE.r
  for (let y = SHEAVE.cy; y < ch; y++) { p.set(rx, y, 1, Ink.Value); p.set(rx - 1, y, .75, Ink.Idle) }
}

function paintCounterweight(p: Paint, car: number) {
  const hi = ROOF + 4, lo = GROUND - 1 - CW.h, top = Math.round(hi + (car / (FLOORS - 1)) * (lo - hi)), x0 = CW.x0, x1 = x0 + CW.w - 1
  for (let y = top; y < top + CW.h; y++) for (let x = x0; x <= x1; x++) {
    const seam = (y - top) % 3 === 2
    p.set(x, y, seam ? .5 : .95, seam ? Ink.Mid : Ink.Value)
  }
  for (let r = 1; r <= CW.d; r++) for (let y = top - r; y < top + CW.h - r; y++) p.set(x1 + r, y, .6, Ink.Mid)
  const rx = SHEAVE.cx + SHEAVE.r
  for (let y = SHEAVE.cy; y < top; y++) { p.set(rx, y, 1, Ink.Value); p.set(rx + 1, y, .75, Ink.Idle) }
}

function paintSheave(p: Paint, angle: number) {
  const { cx, cy, r } = SHEAVE
  for (let y = cy - r - 1; y <= cy + r + 1; y++) for (let x = cx - r - 1; x <= cx + r + 1; x++) {
    const d = Math.hypot(x - cx, y - cy)
    if (d > r + .5) continue
    const a = Math.atan2(y - cy, x - cx) - angle, spoke = Math.abs(Math.sin(a * 2)) < .32 && d > 1.2
    if (d > r - 1.1) p.set(x, y, 1, Ink.Value)
    else if (spoke || d < 1.3) p.set(x, y, .85, Ink.Idle)
    else p.clear(x, y)
  }
}

/** People: waiting by the lamp, walking in or out (`walk` animates their legs). */
function paintPeople(p: Paint, s: Lift, t: number, walk: boolean) {
  const stand = (x: number, f: number, k: 0 | 1) => p.bitmap(PERSON[k], x, floorY(f) - 8, 1, Ink.Value)
  for (let f = 0; f < FLOORS; f++) {
    const n = s.waiting[f].length + (s.you === f ? 1 : 0)
    for (let i = 0; i < Math.min(n, WAIT_X.length); i++) stand(WAIT_X[i], f, 0)
  }
  for (const w of s.walkers) if (w.f >= 0 && w.x < DOOR_X) stand(Math.round(w.x), w.f, walk ? (Math.floor(t * 7 + w.x * .3) % 2) as 0 | 1 : 0)
}

function paintLamps(p: Paint, s: Lift) {
  for (let f = 0; f < FLOORS; f++) {
    const y = floorY(f) - 5
    if (s.you === f) p.rect(LAMP_X - 1, y - 1, LAMP_X + 1, y + 1, 1, Ink.Red)
    else p.rect(LAMP_X, y, LAMP_X + 1, y + 1, s.waiting[f].length ? .9 : .55, s.waiting[f].length ? Ink.Value : Ink.Mid)
  }
}

/** The building and its moving parts, as one field layer. `walk`: legs move (off under reduced motion). */
export function buildingLayer(s: Lift, t: number, walk: boolean, trackDirty = false): Layer {
  if (!base) { base = new Paint(); paintBuilding(base) }
  const p = frameBuf
  if (!baseCopied) { p.copyFrom(base); baseCopied = true } else copyBox(p, base, MOVING)
  paintShaft(p, s.car)
  paintLamps(p, s)
  paintSheave(p, s.car * 1.9)
  paintCar(p, s)
  paintCounterweight(p, s.car)
  paintPeople(p, s, t, walk)
  const l = p.layer()
  if (trackDirty) {
    if (hasPrevLive) l.dirty = diffBox(p, prevLive, MOVING)
    else prevLive.copyFrom(p)
    copyBox(prevLive, p, MOVING)
    hasPrevLive = true
  }
  return l
}
