/**
 * LIFT scene (#534): a ten-floor building in section, drawn in cabinet projection so every cut room shows its floor,
 * its left wall and its back wall receding up and right, the way a cutaway model reads. The shaft is lit, the car and
 * counterweight are boxes on their ropes over the sheave, and a dot-matrix indicator beside the building carries the
 * floor number in the board's condensed face with a scrolling arrow.
 *
 * The building is painted into a cell buffer (value + tone per card cell), once for the static parts; each frame copies
 * it and paints the moving parts (car, doors, ropes, counterweight, sheave, people) on top. The buffer is one multi-tone
 * field, so it still goes Field → Grid Sampler → Renderer like every card. Text and the big numeral are lattice layers.
 */
import { heroRows } from '../../engine/fields/heroFaces'
import { cellU } from '../../engine/sampler/gridSampler'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor, type LatticeField } from '../types'
import { dotText } from './henry'

const T = layoutFor(TILE)
const W = TILE.cols, H = TILE.rows, N = W - 1
const TONES: (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'active']
export const enum Ink { None = 0, Faint = 1, Mid = 2, Idle = 3, Value = 4, Red = 5 }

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
  /** A hand-made bitmap: '#' = `ink` at `value`, '+' = one step dimmer, '.' = clear, ' ' = leave. */
  bitmap(rows: readonly string[], x: number, y: number, value: number, ink: Ink, dimInk: Ink = ink) {
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch === '#') this.set(x + c, y + r, value, ink)
      else if (ch === '+') this.set(x + c, y + r, value * .7, dimInk)
      else if (ch === '.') this.clear(x + c, y + r)
    }))
  }
  copyFrom(o: Paint) { this.v.set(o.v); this.t.set(o.t) }
  /** The buffer as one multi-tone layer. */
  layer(): Layer {
    const { v, t } = this
    const at = (u: number, w: number) => {
      const c = Math.round(u * N), r = Math.round(w * N)
      return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c
    }
    const field: Field = (u, w) => { const i = at(u, w); return i < 0 ? 0 : v[i] }
    return { field, toneOf: (_, u, w) => { const i = at(u, w); return i < 0 ? undefined : TONES[t[i]] } }
  }
}

// ── geometry (card cells) ─────────────────────────────────────────────────────
export const FLOORS = 10, FH = 11, GROUND = 136
/** Floor level (top of the slab) of floor `f`, 0 = ground. */
export const floorY = (f: number) => GROUND - f * FH
const SLAB = 2, D = 3, FD = 3, LD = 4 // slab thickness; back wall shift; floor plane rows; left wall width
const BX0 = 3, BX1 = 92 // outer walls (2 cells each)
export const SHAFT = { x0: 52, x1: 79 } // shaft walls at x0..x0+1 and x1-1..x1
const LOBBY_SPLIT = 26 // partition between the office and the lift lobby
const STAIR_X0 = 81
const RAILS = [57, 71]
/** What stands in the office and the lobby on each floor: [furniture, x]. */
const PROPS: [string, number][][] = [
  [['bench', 11], ['plant', 31]],
  [['desk', 10], ['chair', 17], ['plant', 30]],
  [['shelf', 10], ['sofa', 15]],
  [['desk', 18], ['chair', 15], ['lamp', 10], ['bench', 31]],
  [['table', 11], ['chair', 17], ['plant', 31]],
  [['sofa', 11], ['lamp', 20]],
  [['desk', 11], ['chair', 18], ['shelf', 21], ['plant', 30]],
  [['shelf', 10], ['table', 15], ['bench', 31]],
  [['desk', 17], ['chair', 14], ['plant', 10]],
  [['sofa', 15], ['plant', 10], ['plant', 31]],
]
export const CAR = { x0: 55, w: 14, h: 10, d: 3 }
const CW = { x0: 73, w: 4, h: 11, d: 1 }
export const SHEAVE = { cx: 68, cy: 17, r: 6 }
const ROOF = floorY(FLOORS) // top of the roof slab
export const LAMP_X = 49 // hall call lamps, on the lobby back wall beside the landing door
export const PANEL = { x0: 99, x1: 141, y0: 10, y1: 139 }

/** Light from a ceiling lamp at (lx, ly): 1 under it, falling off with distance. */
const pool = (x: number, y: number, lx: number, ly: number, reach: number) => Math.max(0, 1 - Math.hypot((x - lx) * .55, (y - ly) * 1.1) / reach)

/** One cut room in cabinet projection: front opening x0..x1 × y0..y1 (y1 = floor level - 1). */
function room(p: Paint, x0: number, x1: number, y0: number, y1: number, lit: number, lampX: number) {
  const ly = y0
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const up = y1 - y // rows above the floor's front edge
    const floor = up < FD && x - x0 >= up // the floor plane recedes up-right
    const left = !floor && x - x0 < LD && up >= x - x0 - (LD - FD) // the left wall's face
    const light = pool(x, y, lampX, ly, 22) * lit
    if (floor) { p.set(x, y, .5 + .5 * light, light > .3 ? Ink.Idle : Ink.Mid); continue }
    if (left) { p.set(x, y, .4 + .3 * light, Ink.Mid); continue }
    const skirting = up === FD
    p.set(x, y, skirting ? .45 + .3 * light : .4 + .55 * light * light, skirting ? Ink.Mid : light > .62 ? Ink.Idle : Ink.Mid)
  }
}

/** Furniture silhouettes standing on a room's floor, bottom row at the floor's back third. */
const FURNITURE: Record<string, readonly string[]> = {
  desk: ['######', '#....#', '#....#'],
  chair: ['#..', '#..', '###', '#.#'],
  plant: ['#.#.#', '.###.', '..#..', '.###.', '.###.'],
  sofa: ['#.....#', '#######', '#######', '#.....#'],
  shelf: ['####', '#..#', '####', '#..#', '####', '#..#'],
  bench: ['######', '#....#'],
  lamp: ['###', '.#.', '.#.', '.#.', '###'],
  table: ['#####', '..#..', '.###.'],
}
function furnish(p: Paint, name: string, x: number, floorLevel: number) {
  const b = FURNITURE[name]
  p.bitmap(b, x, floorLevel - 2 - b.length, .75, Ink.Idle)
}

/** Static building: slabs, walls, rooms, shaft, stairs, roof, machine room, side facade. */
function paintBuilding(p: Paint) {
  // the side facade, receding up-right from the right outer wall: a column of windows per floor
  for (let c = 1; c <= D; c++) for (let y = ROOF - 2 - c; y <= GROUND + 1 - c; y++) {
    const fy = (GROUND - (y + c)) % FH, win = fy >= 4 && fy <= 8 && c >= 2 && c <= 3
    p.set(BX1 + c, y, win ? .7 : .45, win ? Ink.Mid : Ink.Faint)
  }
  // the roof's top face, receding up-right
  for (let r = 1; r <= D; r++) for (let x = BX0 + r; x <= BX1 + r; x++) p.set(x, ROOF - 2 - r, r === D ? .55 : .4, r === D ? Ink.Mid : Ink.Faint)
  for (let f = 0; f < FLOORS; f++) {
    const y1 = floorY(f) - 1, y0 = floorY(f + 1) + SLAB
    const lit = [1, .85, 0, 1, .9, .15, 1, .8, 0, .95][f]
    room(p, BX0 + 2, LOBBY_SPLIT - 1, y0, y1, lit, 15)
    room(p, LOBBY_SPLIT + 2, SHAFT.x0 - 1, y0, y1, 1, 41)
    room(p, SHAFT.x1 + 1, BX1 - 2, y0, y1, .65, 86)
    // the office's back window: night outside, a frame and a mullion
    const wx = [17, 12, 15, 18, 12, 16, 13, 18, 14, 16][f]
    for (let y = y0 + 1; y <= y0 + 3; y++) for (let x = wx; x <= wx + 6; x++) {
      const frame = y === y0 + 1 || y === y0 + 3 || x === wx || x === wx + 6 || x === wx + 3
      if (frame) p.set(x, y, .55, Ink.Mid); else p.clear(x, y)
    }
    for (const [name, x] of PROPS[f]) furnish(p, name, x, floorY(f))
    p.rect(LOBBY_SPLIT, y0, LOBBY_SPLIT + 1, y1, .7, Ink.Mid) // partition, cut
    for (let y = y1 - 6; y <= y1; y++) p.set(SHAFT.x0 - 2, y, .55, Ink.Mid) // landing door jamb
    p.set(SHAFT.x0 - 2, y1 - 7, .55, Ink.Mid); p.set(SHAFT.x0 - 3, y1 - 7, .55, Ink.Mid)
    // the stair flight in the right wing: treads stepping up to the right
    for (let s = 0; s < 4; s++) {
      const tx = STAIR_X0 + s * 2 + 1, ty = y1 - s * 2
      p.rect(tx, ty - 1, tx + 1, ty, .85, Ink.Idle)
    }
    p.rect(STAIR_X0 + 9, y0 + 1, BX1 - 2, y0 + 1, .85, Ink.Idle) // landing
  }
  // slabs (cut, the section's poché): floor levels 0..10, full building width, broken by the shaft
  for (let f = 0; f <= FLOORS; f++) {
    const y = floorY(f)
    for (let x = BX0; x <= BX1; x++) {
      if (f > 0 && f < FLOORS && x > SHAFT.x0 + 1 && x < SHAFT.x1 - 1) continue
      for (let k = 0; k < SLAB; k++) p.set(x, y + k, k === 0 ? 1 : .8, k === 0 ? Ink.Idle : Ink.Mid)
    }
  }
  // outer and shaft walls, cut
  for (let y = ROOF; y <= GROUND + 1; y++) for (const x of [BX0, BX0 + 1, BX1 - 1, BX1, SHAFT.x0, SHAFT.x0 + 1, SHAFT.x1 - 1, SHAFT.x1]) {
    // landing openings: the lobby side of the shaft is open where the doors are
    const f = Math.floor((GROUND - y) / FH), fy = (GROUND - y) - f * FH
    const opening = (x === SHAFT.x0 || x === SHAFT.x0 + 1) && fy >= 1 && fy <= 7 && f < FLOORS
    if (!opening) p.set(x, y, .7, Ink.Mid)
  }
  // outer wall windows: a gap in the cut wall on every floor
  for (let f = 0; f < FLOORS; f++) for (let y = floorY(f + 1) + 4; y <= floorY(f) - 3; y++) {
    p.set(BX0, y, .35, Ink.Faint); p.set(BX0 + 1, y, .35, Ink.Faint)
    p.set(BX1, y, .35, Ink.Faint); p.set(BX1 - 1, y, .35, Ink.Faint)
  }
  // the pit floor
  p.rect(SHAFT.x0, GROUND, SHAFT.x1, GROUND + 1, 1, Ink.Idle)
  // roof slab and parapet; the machine room over the shaft
  p.rect(BX0, ROOF - 2, BX0 + 1, ROOF - 1, .8, Ink.Idle); p.rect(BX1 - 1, ROOF - 2, BX1, ROOF - 1, .8, Ink.Idle)
  const MR0 = ROOF - 15
  for (let y = MR0; y < ROOF; y++) for (let x = SHAFT.x0; x <= SHAFT.x1; x++) {
    const wall = x <= SHAFT.x0 + 1 || x >= SHAFT.x1 - 1 || y <= MR0 + 1
    p.set(x, y, wall ? .8 : .3 + .2 * pool(x, y, 66, MR0 + 2, 20), wall ? Ink.Idle : Ink.Faint)
  }
  // machine room's own top face and side, so it reads as a box on the roof
  for (let r = 1; r <= 3; r++) {
    for (let x = SHAFT.x0 + r; x <= SHAFT.x1 + r; x++) p.set(x, MR0 - r, .45, Ink.Faint)
    for (let y = MR0 - r; y < ROOF - r; y++) p.set(SHAFT.x1 + r, y, .5, Ink.Faint)
  }
  // the motor beside the sheave
  p.rect(SHAFT.x0 + 4, ROOF - 7, SHAFT.x0 + 8, ROOF - 3, .8, Ink.Idle)
  p.rect(SHAFT.x0 + 9, ROOF - 5, SHAFT.x0 + 10, ROOF - 5, .8, Ink.Idle)
  // the street
  for (let x = 0; x < PANEL.x0 - 4; x++) { p.set(x, GROUND + 2, .55, Ink.Mid); p.set(x, GROUND + 3, .35, Ink.Faint) }
}

let base: Paint | undefined
const frameBuf = new Paint()

// ── people ───────────────────────────────────────────────────────────────────
const PERSON = [
  ['.##.', '.##.', '####', '####', '####', '.##.', '.##.', '.##.'],
  ['.##.', '.##.', '####', '####', '####', '.##.', '#..#', '#..#'],
] as const
export interface Person { x: number; floor: number; walk?: boolean; inCar?: boolean }

// ── moving parts ─────────────────────────────────────────────────────────────
export interface LiftState {
  /** Car position in floors (fractional while travelling). */
  car: number
  /** Doors 0 shut .. 1 open. */
  doors: number
  /** Floor shown on the panel and its predecessor, with the scroll 0..1 between them (direction from `dir`). */
  shown: number
  prev: number
  scroll: number
  dir: 1 | -1 | 0
  /** Arrow scroll phase (cells). */
  arrow: number
  /** Your hall call, lit red until the car arrives. */
  hall: number | null
  /** Floors chosen inside the car. */
  calls: number[]
  people: Person[]
}

function paintCar(p: Paint, s: LiftState) {
  const fy = GROUND - s.car * FH, x0 = CAR.x0, x1 = x0 + CAR.w - 1, y1 = Math.round(fy) - 1, y0 = y1 - CAR.h + 1
  // top face and right side face, receding
  for (let r = 1; r <= CAR.d; r++) {
    for (let x = x0 + r; x <= x1 + r; x++) p.set(x, y0 - r, .8, Ink.Idle)
    for (let y = y0 - r; y <= y1 - r; y++) p.set(x1 + r, y, .6, Ink.Mid)
  }
  // the front frame, bright
  for (let x = x0; x <= x1; x++) { p.set(x, y0, 1, Ink.Value); p.set(x, y1, 1, Ink.Value) }
  for (let y = y0; y <= y1; y++) { p.set(x0, y, 1, Ink.Value); p.set(x1, y, 1, Ink.Value) }
  // inside: a lit cab, people in it
  for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) p.set(x, y, .6 + .35 * pool(x, y, (x0 + x1) / 2, y0, 10), Ink.Value)
  const riders = s.people.filter(q => q.inCar)
  // riders stand against the lit cab as silhouettes
  riders.forEach((_, i) => PERSON[0].forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') p.clear(x0 + 3 + i * 5 + c, y0 + 1 + r) })))
  // the doors: two leaves meeting at the centre line, sliding apart
  const half = (CAR.w - 2) / 2, open = Math.round(s.doors * (half - 1))
  for (let y = y0 + 1; y < y1; y++) for (let k = 0; k < half - open; k++) {
    p.set(x0 + 1 + k, y, k === half - open - 1 ? .9 : .7, Ink.Value)
    p.set(x1 - 1 - k, y, k === half - open - 1 ? .9 : .7, Ink.Value)
  }
  if (open === 0) for (let y = y0 + 1; y < y1; y++) p.clear(x0 + half, y) // the centre line
  // the sling: a crosshead over the roof on two stiles, where the ropes hitch
  const ch = y0 - CAR.d - 2
  for (let x = x0 + 2; x <= x1 + 1; x++) { p.set(x, ch, 1, Ink.Value); p.set(x, ch + 1, .8, Ink.Idle) }
  for (let y = ch; y < y0; y++) { p.set(x0 + 2, y, 1, Ink.Value); p.set(x1 + 1, y, 1, Ink.Value) }
  // ropes, from the crosshead to the sheave
  const rx = SHEAVE.cx - SHEAVE.r
  for (let y = SHEAVE.cy; y < ch; y++) { p.set(rx, y, .9, Ink.Value); p.set(rx - 1, y, .7, Ink.Idle) }
}

function paintCounterweight(p: Paint, car: number) {
  const hi = ROOF + 4, lo = GROUND - 1 - CW.h, top = Math.round(hi + (car / (FLOORS - 1)) * (lo - hi)), x0 = CW.x0, x1 = x0 + CW.w - 1
  for (let y = top; y < top + CW.h; y++) for (let x = x0; x <= x1; x++) p.set(x, y, (y - top) % 3 === 2 ? .5 : .95, (y - top) % 3 === 2 ? Ink.Mid : Ink.Value)
  for (let r = 1; r <= CW.d; r++) for (let y = top - r; y < top + CW.h - r; y++) p.set(x1 + r, y, .6, Ink.Mid)
  const rx = SHEAVE.cx + SHEAVE.r
  for (let y = SHEAVE.cy; y < top; y++) { p.set(rx, y, .9, Ink.Value); p.set(rx + 1, y, .7, Ink.Idle) }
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

function paintPeople(p: Paint, s: LiftState, t: number) {
  for (const q of s.people) {
    if (q.inCar) continue
    const step = q.walk ? Math.floor(t * 6 + q.x) % 2 : 0
    p.bitmap(PERSON[step as 0 | 1], q.x, floorY(q.floor) - 8, 1, Ink.Value)
  }
}

function paintLamps(p: Paint, s: LiftState) {
  for (let f = 0; f < FLOORS; f++) {
    const y = floorY(f) - 5, mine = s.hall === f
    if (mine) p.rect(LAMP_X - 1, y - 1, LAMP_X + 1, y + 1, 1, Ink.Red)
    else p.rect(LAMP_X, y, LAMP_X + 1, y + 1, .55, Ink.Mid)
  }
}

/** The shaft: its back wall lit by the lamp on the car's roof, the left wall in shade, the guide rails. */
function paintShaft(p: Paint, car: number) {
  const cy = GROUND - car * FH - CAR.h - CAR.d, cx = CAR.x0 + CAR.w / 2 + D
  for (let y = ROOF + SLAB; y <= GROUND - 1; y++) for (let x = SHAFT.x0 + 2; x <= SHAFT.x1 - 2; x++) {
    const left = x - (SHAFT.x0 + 2) < D, light = Math.max(0, 1 - Math.hypot((x - cx) * 1.6, y - cy) / 34)
    p.set(x, y, left ? .35 + .3 * light : .38 + .6 * light, light > .55 ? Ink.Idle : Ink.Mid)
  }
  for (let y = ROOF + SLAB; y <= GROUND - 1; y++) for (const x of RAILS) p.set(x, y, .55, Ink.Mid)
}

/** The building and its moving parts, as one field layer. */
export function buildingLayer(s: LiftState, t: number, look: LiftLook = {}): Layer {
  if (!base) { base = new Paint(); paintBuilding(base) }
  const p = frameBuf
  p.copyFrom(base)
  paintShaft(p, s.car)
  paintLamps(p, s)
  paintSheave(p, s.car * 1.9)
  paintCar(p, s)
  paintCounterweight(p, s.car)
  paintPeople(p, s, t)
  if (look.lead) {
    // the panel leads: the office wing is cropped off, the lobby, shaft and stairs slide left
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const src = x + LEAD_SHIFT, i = y * W + x, ok = src < W && x < LEAD_PANEL.x0 - 3 && y > 8
      p.v[i] = ok ? p.v[i + LEAD_SHIFT] : 0; p.t[i] = ok ? p.t[i + LEAD_SHIFT] : 0
    }
    for (let y = floorY(FLOORS) - 2; y <= GROUND + 1; y++) { p.set(3, y, .7, Ink.Mid); p.set(4, y, .7, Ink.Mid) }
  }
  return p.layer()
}

// ── the indicator panel ──────────────────────────────────────────────────────
const condensed = (ch: string) => heroRows('condensed', ch)
const ARROW = ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...']
/** Rows of the big numeral for floor `n`, scrolled by `k` glyph rows (positive = moving up). */
function numeralSites(prev: number, next: number, scroll: number, dir: number, x: number, y: number, px: number): [number, number][] {
  const a = condensed(String(prev)), b = condensed(String(next)), rows = b.length, gap = 3
  const shift = Math.round(scroll * (rows + gap)) // rows scrolled
  const sites: [number, number][] = []
  const put = (g: string[], off: number) => g.forEach((row, r) => {
    const rr = r + off
    if (rr < 0 || rr >= rows) return
    ;[...row].forEach((bit, c) => { if (bit === '#') sites.push([x + c * px, y + rr * px]) })
  })
  if (dir === 0 || scroll >= 1) put(b, 0)
  else if (dir > 0) { put(a, -shift); put(b, rows + gap - shift) } // going up: the numbers roll upward
  else { put(a, shift); put(b, shift - rows - gap) }
  return sites
}

export interface LiftLook { lead?: boolean }
const LEAD_SHIFT = 22, LEAD_PANEL = { x0: 76, x1: 141, y0: 10, y1: 141 }
export function panelLayers(s: LiftState, look: LiftLook = {}): Layer[] {
  const { x0, x1, y0, y1 } = look.lead ? LEAD_PANEL : PANEL, cx = (x0 + x1) / 2, DIGIT = look.lead ? 5 : 4
  const out: Layer[] = []
  out.push(layer(T.rrect(x0, y0, x1 - x0, y1 - y0, 6, { spacing: 3, size: 1.4 }), 'mid'))
  // arrow window: the chevrons scroll in the travel direction
  const AK = 3, aw = (ARROW[0].length - 1) * AK, ax = cx - aw / 2, wy0 = y0 + 7, wy1 = wy0 + 21
  const arrowSites: [number, number][] = []
  if (s.dir !== 0) {
    const period = (ARROW.length + 3) * AK, off = ((s.arrow % period) + period) % period
    for (let k = -1; k <= 3; k++) ARROW.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit !== '#') return
      const rr = s.dir > 0 ? r : ARROW.length - 1 - r
      const y = wy0 + k * period + rr * AK + (s.dir > 0 ? -off : off - period)
      if (y >= wy0 && y <= wy1) arrowSites.push([ax + c * AK, y])
    }))
  }
  if (s.dir === 0) {
    // standing: both arrows, dim, side by side
    const k = 2, w = (ARROW[0].length - 1) * k
    for (const [dx, up] of [[-w - 3, true], [3, false]] as const) ARROW.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '#') arrowSites.push([cx + dx + c * k, wy0 + 4 + (up ? r : ARROW.length - 1 - r) * k])
    }))
    out.push(layer(T.dots(arrowSites, 1.7), 'mid'))
  } else if (arrowSites.length) out.push(layer(T.dots(arrowSites, 2.5, s.dir > 0 ? 'up' : 'down'), 'value'))
  // the big floor number
  const g = condensed('8'), nw = (g[0].length - 1) * DIGIT, ny = wy1 + (look.lead ? 5 : 7)
  const sites = numeralSites(s.prev, s.shown, s.scroll, s.dir, Math.round(cx - nw / 2), ny, DIGIT)
  out.push(layer(T.dots(sites, DIGIT * .85, String(s.shown), 0), 'value'))
  // floor strip: 0..9 in two rows; the car's floor bright, chosen floors white, your hall call red
  const sy = ny + (g.length - 1) * DIGIT + (look.lead ? 9 : 12)
  for (let f = 0; f < FLOORS; f++) {
    const step = look.lead ? 11 : 7.4, col = f % 5, row = Math.floor(f / 5), x = cx - 2 * step - 2 + col * step, y = sy + row * 11
    const tone: Tone = s.hall === f ? 'active' : Math.round(s.car) === f ? 'value' : s.calls.includes(f) ? 'value' : 'faint'
    out.push(layer(dotText(String(f), x, y, { px: 1, size: 1, gap: 1 }), tone))
  }
  return out
}

export const liftLayers = (s: LiftState, t: number, look: LiftLook = {}): Layer[] => [buildingLayer(s, t, look), ...panelLayers(s, look)]
export const cellCentre = (c: number) => cellU(c, W)
export type { LatticeField }
