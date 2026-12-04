/**
 * The CREST rover in dots (#515). One rover pixel is RK card cells (a 2-cell lattice dot) and every dot lands on a
 * whole card cell. Each part is built so it keeps its shape at any tilt:
 * - The hull is a line drawing in rover pixels (chassis rail, skid plate, cab with glass and the driver's helmet, mast
 *   and dish), drawn with one-pixel lines at the hull's angle rounded to STEP degrees and cached per step. A tilted
 *   chassis stays one straight rail; it never turns into the stair-step blob a rotated filled bitmap makes.
 * - The wheels are one fixed bitmap (a tyre ring, a hub, and a spoke bar that turns with the wheel), so they stay
 *   round at every angle. Each wheel sits on the drawn crest line: it rises off any crest dot it would overlap, and a
 *   wheel the sim has on the ground drops onto the crest under it, so there is no gap and no sinking.
 * - The struts run from the rail down to the hubs, so the suspension shows as it works.
 * The hull is drawn one pixel above the sim's body (a little ground clearance, so a strut shows between rail and
 * tyre); a hull dot that would land on or under the crest is left out, so a crash meets the ground.
 */
import type { Layer } from '../../engine/types'
import { TILE, layer, layoutFor } from '../../widgets/types'
import { AX, type Run } from './sim'

const T = layoutFor(TILE)
type Pt = [number, number]
/** Card cells per rover pixel; the hull's angle step (degrees); the dot size (an RK-cell lattice dot). */
export const RK = 2
const STEP = 5, SIZE = 2
/** The rail's height over the chassis centre, in rover pixels (`PARTS`). */
const RAIL = 2

type Tone = 'value' | 'idle' | 'mid'
/**
 * The hull in rover pixels: chassis-local x forward, y up, the chassis centre at the origin. A `line` is a polyline
 * drawn one pixel wide; a `fill` lights the pixels inside a polygon that no earlier part took. Parts claim pixels in
 * list order. The rail runs nose to tail at y = RAIL with the skid plate under it, the cab (bright frame, dim glass, the
 * driver's helmet) sits over the middle, the mast and dish at the back. The sim's contact points (`sim.ts` HULL and
 * CAB) sit on these lines.
 */
const PARTS: readonly ['line' | 'fill', Tone, readonly Pt[]][] = [
  ['line', 'value', [[-8, RAIL], [8, RAIL]]],
  ['line', 'value', [[-3, 3], [-3, 6], [1, 6], [4, 3]]],
  ['line', 'idle', [[-1, 5], [-1, 4]]],
  ['fill', 'mid', [[-3, 3], [-3, 6], [1, 6], [4, 3]]],
  ['line', 'mid', [[-2, 1], [2, 1]]],
  ['line', 'idle', [[-6, 3], [-6, 6]]],
  ['line', 'value', [[-7, 7], [-5, 7]]],
]

/** Is (x, y) inside the polygon (even-odd)? */
function inside(poly: readonly Pt[], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** Every pixel of a one-pixel line between two whole pixels. */
function line([x0, y0]: Pt, [x1, y1]: Pt, out: Pt[]) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
  let e = dx + dy
  for (;;) {
    out.push([x0, y0])
    if (x0 === x1 && y0 === y1) return
    const e2 = 2 * e
    if (e2 >= dy) { e += dy; x0 += sx }
    if (e2 <= dx) { e += dx; y0 += sy }
  }
}

interface Hull { px: [Pt[], Pt[], Pt[]] }
const TONES: readonly Tone[] = ['value', 'idle', 'mid']
const hulls = new Map<number, Hull>()
/** The hull at angle step k: its dots per tone, in card cells from the hull's origin (screen x right, y down). */
function hullAt(k: number): Hull {
  const hit = hulls.get(k)
  if (hit) return hit
  const a = (k * STEP * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a)
  const turn = ([x, y]: Pt): Pt => [Math.round(x * ca - y * sa), -Math.round(x * sa + y * ca)]
  const px: [Pt[], Pt[], Pt[]] = [[], [], []], seen = new Set<string>()
  const claim = (tone: Tone, [x, y]: Pt) => {
    const key = `${x},${y}`
    if (!seen.has(key)) { seen.add(key); px[TONES.indexOf(tone)].push([x * RK, y * RK]) }
  }
  for (const [kind, tone, pts] of PARTS) {
    if (kind === 'line') {
      const all: Pt[] = []
      for (let i = 1; i < pts.length; i++) line(turn(pts[i - 1]), turn(pts[i]), all)
      for (const p of all) claim(tone, p)
      continue
    }
    // a fill: every pixel whose centre, turned back into the hull's frame, falls inside the polygon
    const r = Math.ceil(Math.max(...pts.map(([x, y]) => Math.hypot(x, y))))
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (inside(pts, i * ca + j * sa, j * ca - i * sa)) claim(tone, [i, -j])
    }
  }
  const h = { px }
  hulls.set(k, h)
  return h
}

/** The hull's dots at angle a (radians, rounded to the step), in cells from its origin (checks). */
export const hullDots = (a: number): Pt[] => {
  const n = 360 / STEP, k = Math.round((a * 180) / Math.PI / STEP)
  return hullAt(((k % n) + n) % n).px.flat()
}

/** The wheel bitmap in rover pixels round its hub: the tyre ring (12 pixels round a hollow 3 × 3). */
const RING: readonly Pt[] = [[-1, -2], [0, -2], [1, -2], [2, -1], [2, 0], [2, 1], [1, 2], [0, 2], [-1, 2], [-2, 1], [-2, 0], [-2, -1]]
/** The spoke bar's four positions (a half turn repeats it), as one end; the other end mirrors it through the hub. */
const SPOKE: readonly Pt[] = [[1, 0], [1, -1], [0, -1], [-1, -1]]

/** The drawn crest line under the rover: the centre row of the crest dot in each terrain lattice column. */
export interface Crest { k: number; rows: Float64Array }
/** Centre-to-centre distance at which a tyre dot rests on a crest dot: their rims meet (on whole cells, 3 leaves air). */
export const REST_D = 2

/**
 * The hub row (card cells, whole) of a wheel centred at (x, y): never lower than where its tyre would overlap a crest
 * dot; when the sim has it on the ground, resting on the crest (if that is within reach of the sim's height).
 */
function seat(x: number, y: number, down: boolean, g: Crest): number {
  let top = Infinity
  for (const [ox, oy] of RING) {
    if (oy < 0) continue
    const tx = x + ox * RK, ty = oy * RK
    const c0 = Math.max(0, Math.ceil((tx - REST_D - 1) / g.k)), c1 = Math.min(g.rows.length - 1, Math.floor((tx + REST_D - 1) / g.k))
    for (let c = c0; c <= c1; c++) {
      const dx = c * g.k + 1 - tx
      top = Math.min(top, g.rows[c] - ty - Math.sqrt(REST_D * REST_D - dx * dx))
    }
  }
  const hy = Math.round(y), rest = Math.floor(top)
  if (!Number.isFinite(rest)) return hy
  return down && Math.abs(rest - y) < 3 ? rest : Math.min(hy, rest)
}

export type ToCell = (x: number, y: number) => [number, number]
/** Where the wheels' hubs are drawn (card cells), each seated on the crest (`seat`). */
export const wheelHubs = (s: Run, at: ToCell, g: Crest): Pt[] => s.wheels.map(w => {
  const [x, y] = at(w.x, w.y), hx = Math.round(x)
  return [hx, seat(hx, y, w.down, g)]
})
/** The tyre's dots round a hub, in cells from it. */
export const TYRE: readonly Pt[] = RING.map(([x, y]) => [x * RK, y * RK])
/** The rover's layers: hull, dish, tyres and hubs in `value`; helmet, mast and struts in `idle`; glass, skid and spokes in `mid`. */
export function roverLayers(s: Run, at: ToCell, g: Crest): Layer[] {
  const [cx, cy] = at(s.x, s.y), ox = Math.round(cx), oy = Math.round(cy)
  const n = 360 / STEP, k = Math.round((s.a * 180) / Math.PI / STEP), h = hullAt(((k % n) + n) % n)
  const tone: [Pt[], Pt[], Pt[]] = [[], [], []]
  // wheels: the ring and hub bright, the spoke bar turning with the wheel
  const wheels = wheelHubs(s, at, g)
  for (const [i, w] of s.wheels.entries()) {
    const [hx, hy] = wheels[i]
    for (const [px, py] of TYRE) tone[0].push([hx + px, hy + py])
    tone[0].push([hx, hy])
    const q = Math.round((-w.turn / Math.PI) * 4), [sx, sy] = SPOKE[((q % 4) + 4) % 4]
    tone[2].push([hx + sx * RK, hy + sy * RK], [hx - sx * RK, hy - sy * RK])
  }
  // struts: from the rail over each wheel down to its hub, stopping clear of the tyre
  const struts: Pt[] = []
  // the rail point over each wheel's axle mount, from the hull's origin (the rail sits RAIL pixels over the centre)
  const ca = Math.cos(s.a), sa = Math.sin(s.a), rail = (RAIL * RK) / (cy - at(s.x, s.y + 1)[1])
  wheels.forEach(([hx, hy], i) => {
    const [mx, my] = at(s.x + AX[i] * ca - rail * sa, s.y + AX[i] * sa + rail * ca).map((v, j) => v - (j ? cy - oy : cx - ox))
    const len = Math.hypot(hx - mx, hy - my)
    for (let j = RK; len - j > 2 * RK + 1.6; j += RK) struts.push([Math.round(mx + ((hx - mx) * j) / len), Math.round(my + ((hy - my) * j) / len)])
  })
  // the hull, cleared round the tyres so no two dots crowd; a strut dot never doubles a hull or tyre dot
  const wheelDots = tone[0].slice(), crowd = (p: Pt, by: Pt[]) => by.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.8)
  // and never on or under the drawn crest (a crash shows the cab meeting the ground, not sunk into it)
  const above = ([x, y]: Pt) => { const c = Math.round((x - 1) / g.k); return !(c >= 0 && c < g.rows.length && y > g.rows[c] - REST_D) }
  h.px.forEach((list, i) => { for (const [px, py] of list) { const p: Pt = [ox + px, oy + py]; if (above(p) && !crowd(p, wheelDots)) tone[i].push(p) } })
  const taken = [...tone[0], ...tone[1], ...tone[2]]
  tone[1].push(...struts.filter(p => above(p) && !crowd(p, taken)))
  return [layer(T.dots(tone[0], SIZE)), layer(T.dots(tone[1], SIZE), 'idle'), layer(T.dots(tone[2], SIZE), 'mid')]
}
