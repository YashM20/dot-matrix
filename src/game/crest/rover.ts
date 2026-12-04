/**
 * The CREST rover in dots (#515). One rover pixel is RK card cells (a 2-cell lattice dot) and every dot lands on a
 * whole card cell. Each part is built so it reads as one vehicle at any tilt:
 * - The hull is a few solid shapes in rover pixels: a 2-pixel chassis rail, a cab (a bright frame round dim glass
 *   and the driver's helmet), a 2-pixel mast and a dish. At each STEP of tilt every pixel whose centre, turned back
 *   into the hull's frame, falls inside a shape is lit (cached per step). Shapes at least two pixels thick light a
 *   solid band at any angle, so the rail never breaks into a staircase and the mast and dish never float off.
 * - The wheels are one fixed bitmap (a tyre ring, a hub, and a spoke bar that turns with the wheel), so they stay
 *   round at every angle. Each wheel sits on the drawn crest line: it rises off any crest dot it would overlap, and a
 *   wheel the sim has on the ground drops onto the crest under it, so there is no gap and no sinking.
 * - The struts run from the rail down to the hubs, so the suspension shows as it works.
 * The hull is drawn a little above the sim's body (ground clearance, so a strut shows between rail and tyre). Where
 * the drawn crest would cut into the hull (a sharp hilltop under the belly, a crash on the cab), the whole hull lifts
 * clear by whole cells, so it is always drawn complete.
 */
import type { Layer } from '../../engine/types'
import { TILE, layer, layoutFor } from '../../widgets/types'
import { AX, type Run } from './sim'

const T = layoutFor(TILE)
type Pt = [number, number]
/** Card cells per rover pixel; the hull's angle step (degrees); the dot size (an RK-cell lattice dot). */
export const RK = 2
export const STEP = 5
const SIZE = 2
/** The rail's underside over the chassis centre, in rover pixels (`SHAPES`); the struts hang from it. */
const RAIL = 2
/** The hull's reach from its centre, in rover pixels (the dish's far corner is about 12 out). */
const REACH = 13

type Tone = 'value' | 'idle' | 'mid'
type Shape =
  /** Pixels within `r` of the segment a–b. */
  | { kind: 'band'; a: Pt; b: Pt; r: number }
  /** Pixels inside the polygon; with `rim`, only those within `rim` of its edge. */
  | { kind: 'poly'; pts: readonly Pt[]; rim?: number }
/** The cab: a wedge with a sloped windscreen. */
const CAB: readonly Pt[] = [[-3.5, RAIL + 1.5], [-3.5, RAIL + 5.6], [1.2, RAIL + 5.6], [4.6, RAIL + 1.5]]
/**
 * The hull in rover pixels: chassis-local x forward, y up, the chassis centre at the origin. Parts claim pixels in
 * list order, so the cab's frame comes before the helmet and the glass. The sim's contact points (`sim.ts` HULL and
 * CAB) sit inside these shapes.
 */
const SHAPES: readonly [Tone, Shape, 'rail'?][] = [
  ['value', { kind: 'band', a: [-8, RAIL + .5], b: [8, RAIL + .5], r: 1 }, 'rail'],
  ['value', { kind: 'poly', pts: CAB, rim: 1 }],
  ['idle', { kind: 'band', a: [-1, RAIL + 4], b: [-1, RAIL + 4], r: .71 }],
  ['mid', { kind: 'poly', pts: CAB }],
  ['idle', { kind: 'band', a: [-4.5, RAIL + 1.5], b: [-4.5, RAIL + 5.5], r: .75 }],
  ['value', { kind: 'poly', pts: [[-6.5, RAIL + 5.5], [-2.5, RAIL + 5.5], [-1.5, RAIL + 7.5], [-7.5, RAIL + 7.5]] }],
]

/** Distance from (x, y) to the segment a–b. */
function toSegment(x: number, y: number, [ax, ay]: Pt, [bx, by]: Pt): number {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
/** Is (x, y) inside the polygon (even-odd)? */
function inside(poly: readonly Pt[], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}
/** Each shape's box [x0, y0, x1, y1] in the hull's frame, a cheap first test. */
const boxes = new Map<Shape, number[]>()
function box(s: Shape): number[] {
  let b = boxes.get(s)
  if (!b) {
    const pts = s.kind === 'band' ? [s.a, s.b] : s.pts, r = s.kind === 'band' ? s.r : 0, xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
    boxes.set(s, (b = [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r]))
  }
  return b
}
function covers(s: Shape, x: number, y: number): boolean {
  const [x0, y0, x1, y1] = box(s)
  if (x < x0 - 1e-9 || x > x1 + 1e-9 || y < y0 - 1e-9 || y > y1 + 1e-9) return false
  if (s.kind === 'band') return toSegment(x, y, s.a, s.b) <= s.r + 1e-9
  if (!inside(s.pts, x, y)) return false
  return s.rim === undefined || s.pts.some((p, i) => toSegment(x, y, p, s.pts[(i + 1) % s.pts.length]) < s.rim!)
}

/** The hull at one tilt: its dots per tone and the rail's, in card cells from its origin (screen x right, y down). */
export interface Hull { px: [Pt[], Pt[], Pt[]]; rail: Pt[] }
const TONES: readonly Tone[] = ['value', 'idle', 'mid']
const hulls = new Map<number, Hull>()
/** The hull at angle step k (k × STEP degrees, counter-clockwise). */
function hullAt(k: number): Hull {
  const hit = hulls.get(k)
  if (hit) return hit
  const a = (k * STEP * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a)
  const h: Hull = { px: [[], [], []], rail: [] }
  for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) {
    // the pixel (i right, j up) turned back into the hull's frame; the first shape that covers it claims it
    const x = i * ca + j * sa, y = j * ca - i * sa
    if (x * x + y * y > REACH * REACH) continue
    const hit = SHAPES.find(([, shape]) => covers(shape, x, y))
    if (!hit) continue
    const p: Pt = [i * RK, -j * RK]
    h.px[TONES.indexOf(hit[0])].push(p)
    if (hit[2] === 'rail') h.rail.push(p)
  }
  hulls.set(k, h)
  return h
}
const stepOf = (a: number) => { const n = 360 / STEP, k = Math.round((a * 180) / Math.PI / STEP); return ((k % n) + n) % n }
/** The hull at angle a (radians, rounded to the step), in cells from its origin (checks). */
export const hullAtAngle = (a: number): Hull => hullAt(stepOf(a))

/** The wheel bitmap in rover pixels round its hub: the tyre ring (12 pixels round a hollow 3 × 3). */
const RING: readonly Pt[] = [[-1, -2], [0, -2], [1, -2], [2, -1], [2, 0], [2, 1], [1, 2], [0, 2], [-1, 2], [-2, 1], [-2, 0], [-2, -1]]
/** The tyre's dots round a hub, in cells from it. */
export const TYRE: readonly Pt[] = RING.map(([x, y]) => [x * RK, y * RK])
/** The spoke bar's four positions (a half turn repeats it), as one end; the other end mirrors it through the hub. */
const SPOKE: readonly Pt[] = [[1, 0], [1, -1], [0, -1], [-1, -1]]

/** The drawn crest line under the rover: the centre row of the crest dot in each terrain lattice column. */
export interface Crest { k: number; rows: Float64Array }
/** Centre-to-centre distance at which a rover dot rests on a crest dot: their rims meet (on whole cells, 3 leaves air). */
export const REST_D = 2

/** The lowest row (card cells, y down) a rover dot at column x may sit on without overlapping a crest dot. */
function floorAt(x: number, g: Crest): number {
  let top = Infinity
  const c0 = Math.max(0, Math.ceil((x - REST_D - 1) / g.k)), c1 = Math.min(g.rows.length - 1, Math.floor((x + REST_D - 1) / g.k))
  for (let c = c0; c <= c1; c++) { const dx = c * g.k + 1 - x; top = Math.min(top, g.rows[c] - Math.sqrt(REST_D * REST_D - dx * dx)) }
  return top
}
/**
 * The hub row (card cells, whole) of a wheel centred at (x, y): never lower than where its tyre would overlap a crest
 * dot; when the sim has it on the ground, resting on the crest (if that is within reach of the sim's height).
 */
function seat(x: number, y: number, down: boolean, g: Crest): number {
  let top = Infinity
  for (const [tx, ty] of TYRE) if (ty >= 0) top = Math.min(top, floorAt(x + tx, g) - ty)
  const hy = Math.round(y), rest = Math.floor(top)
  if (!Number.isFinite(rest)) return hy
  return down && Math.abs(rest - y) < 3 ? rest : Math.min(hy, rest)
}

export type ToCell = (x: number, y: number) => [number, number]
/** The rover as drawn, in card cells (checks read it): hull dots per tone and the rail's, hubs, struts, and the cells the hull rose off the crest. */
export interface RoverDots { hull: [Pt[], Pt[], Pt[]]; rail: Pt[]; hubs: Pt[]; struts: Pt[]; lift: number }
export function roverDots(s: Run, at: ToCell, g: Crest): RoverDots {
  const [cx, cy] = at(s.x, s.y), h = hullAt(stepOf(s.a)), all = h.px.flat()
  const hubs = s.wheels.map((w): Pt => { const [x, y] = at(w.x, w.y), hx = Math.round(x); return [hx, seat(hx, y, w.down, g)] })
  const tyres = hubs.flatMap(([hx, hy]) => [[hx, hy] as Pt, ...TYRE.map(([x, y]): Pt => [hx + x, hy + y])])
  const crowd = (p: Pt, by: Pt[]) => by.some(q => Math.abs(p[0] - q[0]) < 1.8 && Math.abs(p[1] - q[1]) < 1.8 && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.8)
  // a dot can only crowd a tyre within its rim plus a dot of its hub
  const nearTyre = (p: Pt) => hubs.some(([hx, hy]) => Math.abs(p[0] - hx) < 6.3 && Math.abs(p[1] - hy) < 6.3) && crowd(p, tyres)
  // the hull's origin: stepped up its own axis until it clears the tyres (a hard-pressed strut), then lifted by
  // whole cells until no hull dot overlaps the drawn crest; the hull is always drawn whole
  const ca = Math.cos(s.a), sa = Math.sin(s.a)
  let ox = 0, oy = 0, lift = 0
  for (let k = 0; k <= 8; k++) {
    ox = Math.round(cx - k * RK * sa); oy = Math.round(cy - k * RK * ca); lift = 0
    for (const [x, y] of all) lift = Math.max(lift, Math.ceil(oy + y - floorAt(ox + x, g) - 1e-9))
    oy -= lift
    if (!all.some(([x, y]) => nearTyre([ox + x, oy + y]))) break
  }
  const place = (list: Pt[]) => list.map(([x, y]): Pt => [ox + x, oy + y])
  const hull = h.px.map(place) as [Pt[], Pt[], Pt[]], rail = place(h.rail)
  // struts: from the rail's underside over each axle mount down to its hub, stopping clear of the tyre
  const up = (RAIL * RK) / (cy - at(s.x, s.y + 1)[1]), struts: Pt[] = []
  const taken = [...tyres, ...hull.flat()]
  hubs.forEach(([hx, hy], i) => {
    const [px, py] = at(s.x + AX[i] * ca - up * sa, s.y + AX[i] * sa + up * ca), mx = px - cx + ox, my = py - cy + oy
    const len = Math.hypot(hx - mx, hy - my)
    for (let j = RK; len - j > 2 * RK + 1.6; j += RK) {
      const p: Pt = [Math.round(mx + ((hx - mx) * j) / len), Math.round(my + ((hy - my) * j) / len)]
      if (!crowd(p, taken)) struts.push(p)
    }
  })
  return { hull, rail, hubs, struts, lift }
}

/** The rover's layers: rail, cab frame, dish, tyres and hubs in `value`; helmet, mast and struts in `idle`; glass and spokes in `mid`. */
export function roverLayers(s: Run, at: ToCell, g: Crest): Layer[] {
  const d = roverDots(s, at, g), bright: Pt[] = [...d.hull[0]], spokes: Pt[] = []
  d.hubs.forEach(([hx, hy], i) => {
    bright.push([hx, hy], ...TYRE.map(([x, y]): Pt => [hx + x, hy + y]))
    // the spoke bar turns with the wheel (screen y down: a forward roll turns it clockwise)
    const q = Math.round((-s.wheels[i].turn / Math.PI) * 4), [sx, sy] = SPOKE[((q % 4) + 4) % 4]
    spokes.push([hx + sx * RK, hy + sy * RK], [hx - sx * RK, hy - sy * RK])
  })
  return [layer(T.dots(bright, SIZE)), layer(T.dots([...d.hull[1], ...d.struts], SIZE), 'idle'), layer(T.dots([...d.hull[2], ...spokes], SIZE), 'mid')]
}
