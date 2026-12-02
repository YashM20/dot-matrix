/**
 * The CREST rover as a hand-made bitmap on a 2-cell lattice, like the HIVE ships: a buggy with a roll cage, the
 * driver inside, a whip antenna at the back, and two solid round wheels with a slot that turns with them. Every dot
 * sits on the lattice. To tilt, each lattice dot near the rover looks up the bitmap pixel under it, rotated back by
 * the hull's angle (nearest pixel), so the silhouette turns without leaving the grid. The wheels are discs sampled
 * the same way at the wheels' own positions, so the struts still show; the hull clears a one-pixel arch round each
 * wheel, so the wheels read as round.
 */
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { Field, Layer } from '../../engine/types'
import { TILE, layer, type LatticeField } from '../../widgets/types'
import type { Run } from './sim'

/** Lattice pitch in card cells, and the lattice's size. */
export const RK = 2
const G = latticeGrid(TILE, RK)

/**
 * Hull rows, top to bottom; one pixel is RK card cells. `#` hull and cage, `o` driver, `a` antenna. The deck is
 * row DECK_ROW, its top edge at chassis-local y = 0, with the belly hanging under it; column 8 is the chassis centre.
 */
export const HULL = [
  '..a..######......',
  '..a..#..o..#.....',
  '.a...#.ooo..#....',
  '######.ooo...####',
  '#################',
  '.###############.',
  '....#########....',
]
const DECK_ROW = 5, MID = (HULL[0].length - 1) / 2
/** Wheel disc radius, the clear arch round it, and the turning slot's half width, in lattice pixels. */
const WHEEL_R = 2.6, ARCH = WHEEL_R + .8, SLOT = .6

type ToCell = (x: number, y: number) => [number, number]
interface Pose { cx: number; cy: number; ca: number; sa: number; px: number }

/** The hull pixel under lattice dot (c, r), or '' when it is clear. */
function hullAt(p: Pose, c: number, r: number): string {
  const x = c * RK + .5 - p.cx, y = r * RK + .5 - p.cy
  // rotate the screen offset back into the hull frame (screen y points down, the angle is counter-clockwise)
  const lx = (x * p.ca - y * p.sa) / p.px, ly = (x * p.sa + y * p.ca) / p.px
  const col = Math.round(lx + MID), row = Math.round(ly + DECK_ROW - .5)
  const ch = HULL[row]?.[col]
  return ch && ch !== '.' ? ch : ''
}
/** 1 on a wheel's tyre, 2 on its hub, 0 in its slot (hub to rim, turning with the wheel) or the arch, −1 clear. */
function wheelAt(cx: number, cy: number, turn: number, c: number, r: number): number {
  const x = (c * RK + .5 - cx) / RK, y = (r * RK + .5 - cy) / RK, d = Math.hypot(x, y)
  if (d > ARCH) return -1
  if (d > WHEEL_R) return 0
  if (d < .7) return 2
  // the slot points along the wheel's turn (screen y down: a forward roll turns it clockwise on screen)
  const ux = Math.cos(-turn), uy = -Math.sin(-turn), along = x * ux + y * uy, across = Math.abs(-x * uy + y * ux)
  return along > 0 && across < SLOT && d < WHEEL_R - .6 ? 0 : 1
}

/** The rover's layers: hull and tyres in `value`, the driver in `idle`, the antenna and hubs in `mid`. */
export function roverLayers(s: Run, at: ToCell): Layer[] {
  const [cx, cy] = at(s.x, s.y), p: Pose = { cx, cy, ca: Math.cos(s.a), sa: Math.sin(s.a), px: RK }
  const wheels = s.wheels.map(w => { const [x, y] = at(w.x, w.y); return { x, y, turn: w.turn } })
  // classify each lattice dot in the rover's box once (0 clear, 1 hull or tyre, 2 driver, 3 antenna or hub); the
  // three tone layers read the table and carry the box as their bounds, so the sampler visits only it
  const reach = Math.ceil((HULL[0].length / 2 + 2) + 4 / RK)
  const c0 = Math.max(0, Math.floor(cx / RK) - reach), r0 = Math.max(0, Math.floor(cy / RK) - reach)
  const c1 = Math.min(G.cols - 1, Math.floor(cx / RK) + reach), r1 = Math.min(G.rows - 1, Math.floor(cy / RK) + reach)
  const w = c1 - c0 + 1, code = new Uint8Array(Math.max(0, w * (r1 - r0 + 1)))
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    let hit = -1
    for (const wh of wheels) { hit = wheelAt(wh.x, wh.y, wh.turn, c, r); if (hit >= 0) break }
    const ch = hit < 0 ? hullAt(p, c, r) : ''
    code[(r - r0) * w + (c - c0)] = hit === 1 || ch === '#' ? 1 : ch === 'o' ? 2 : hit === 2 || ch === 'a' ? 3 : 0
  }
  const lat = (k: number): LatticeField => {
    const field: Field = (u, v) => {
      const c = Math.round(u * (G.cols - 1)), r = Math.round(v * (G.rows - 1))
      return c < c0 || c > c1 || r < r0 || r > r1 ? 0 : code[(r - r0) * w + (c - c0)] === k ? 1 : 0
    }
    field.bounds = [c0, r0, c1, r1]
    return { field, lattice: RK, origin: [0, 0] }
  }
  return [layer(lat(1)), layer(lat(2), 'idle'), layer(lat(3), 'mid')]
}
