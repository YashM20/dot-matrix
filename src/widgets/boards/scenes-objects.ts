/**
 * Two objects on a floor (src/engine/sdf3d): LATHE, a vase turned from a 2D profile (revolution, onion) under a sun
 * that circles it, and TWIST, a star column extruded from a 2D hexagram and twisted, with a red ring riding up and
 * down it. Both pure functions of t.
 */
import { dcos, dsin, tcos, tsin } from '../../engine/noise/dmath'
import { sdCircle, sdTrapezoid } from '../../engine/sdf/basic'
import { sdHexagram } from '../../engine/sdf/polygons'
import { sminQuad } from '../../engine/sdf/smin'
import type { V3 } from '../../engine/sdf3d/march'
import { onion, opRevolution } from '../../engine/sdf3d/ops'
import type { Box, Scene } from '../../engine/sdf3d/render'
import type { WidgetPreset } from '../types'
import { ACCENT, CREDIT_SDF, FLOOR, GROUND, STONE, albedo, camera, caption, footer, pad, preparePlate, scenePlate, tile } from './scenes-kit'

const K = 2
const sunAt = (az: number, el: number): V3 => [dcos(el) * dcos(az), dsin(el), dcos(el) * dsin(az)]
const deg = (a: number) => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360)
/** What the two cards share: the floor, the dark fog that warms toward the sun, the light. */
const room = { planes: [GROUND], albedo, tmax: 14, occ: .25, fog: { b: .1, base: [.002, .0025, .003] as V3, sun: [.12, .1, .08] as V3 }, gain: [1.1, 2.2, 1.8] as V3, exposure: 1.6 }

// ── 01 LATHE ── the profile is a 2D SDF in (distance from the axis, height): a belly circle melted into a flared
// neck, revolved round y. The onion turns it into a .03 shell, the plane y = MOUTH opens it, and the inside of the
// shell (where the solid profile is negative) is the red. The sun circles once every 14 s, so its shadow sweeps the
// floor and the light moves across the belly.
const MOUTH = 1.4, WALL = .03
const profile = (r: number, y: number) => sminQuad(sdCircle(r, y - .62, .5), sdTrapezoid(r, y - 1.15, .13, .3, .27), .06)
const solid = opRevolution(profile, 0)
const vase = (x: number, y: number, z: number) => Math.max(onion(solid(x, y, z), WALL), y - MOUTH)
const LATHE_BOX: Box = [-.56, 0, -.56, .56, MOUTH + .01, .56]
/**
 * Exact lower-bound box for `vase`: both revolved 2D shapes lie inside `[-.5, .12, -.5, .5, 1.42, .5]`; `sminQuad(..., .06)`
 * subtracts at most `.015` and `onion(..., .03)` subtracts `.03`, so expanding by `.045` (+ margin) keeps `vase(p) ≥ dist(p, box)` everywhere.
 */
const VASE_BOUND: Box[] = [[-.55, .07, -.55, .55, 1.47, .55]]
const LATHE_MAT = (x: number, y: number, z: number, plane: number) => (plane >= 0 ? FLOOR : solid(x, y, z) < 0 ? ACCENT : STONE)
/** The sun's bearing at `t`: once round every 14 s. */
const latheAz = (t: number) => t * (Math.PI * 2 / 14) - 2.8
/** LATHE's scene at `t` for a picture `rows` dots tall: only the sun moves, so the render keeps the rest (its G-buffer). */
export const latheScene = (t: number, rows: number): Scene => ({
  ...room, sd: vase, box: LATHE_BOX, bound: VASE_BOUND,
  cam: camera([0, 2.75, -3.2], [0, .62, 0], 2.75, rows), sun: sunAt(latheAz(t), .62),
  material: LATHE_MAT,
  shadow: { w: .08, maxt: 6 },
})
export const scLathe: WidgetPreset = {
  id: 'sc-lathe', name: 'Lathe', label: 'LATHE', ...tile, credit: CREDIT_SDF,
  // the march, normals and occlusion before the first draw, in slices (#794): that draw then only lights the frame
  prepare: preparePlate(K, latheScene),
  layers: ctx => {
    const az = latheAz(ctx.t), plate = scenePlate(K, rows => latheScene(ctx.t, rows))
    return [
      plate.layer,
      ...footer(`SUN ${pad(deg(az), 3)}`, `ONION ${WALL.toFixed(2).slice(1)}`),
    ]
  },
}

// ── 02 TWIST ── a hexagram extruded 2 units tall (opExtrusion works in xy, so the column is drawn in x, z, y),
// rounded, then twisted round y by a rate that swings between ±2 rad a unit. The twist is a bound, so the march
// steps at .55. A red torus rides up and down the column, tilted a little, and throws its soft shadow on it. The
// eye sits above the column's top, so the star cap shows and the ring reads as a ring round the column, and the sun
// stands higher and nearer the eye than a side light, so most faces are lit and the column reads as one solid (#254).
// `Scene.bound`: the prism reads its exact distance, and the twist only turns each height round y, so the column
// never reads under its distance to the box round the prism's cylinder (the star reaches 2 × .19, plus the .035
// rounding; 1.05 ± (.95 + .035) high). The ring is a turned torus: its box is built per frame. PAD keeps rounding inside
const PAD = 1e-3, COL = 2 * .19 + .035 + PAD, RING = .64 + .06 + PAD, TUBE = .06 + PAD
const COLUMN: Box = [-COL, 1.05 - .985 - PAD, -COL, COL, 1.05 + .985 + PAD, COL]
/** The twist rate and the ring's height at `t`. */
const twistAt = (t: number) => ({ k: 2 * dsin(t * .4 + .3), ry: 1.05 + .62 * dsin(t * .7 + 1) })
/** TWIST's two solids at `t`, and the ring's height and tilt (cos, sin). */
export function twistParts(t: number) {
  const { k, ry } = twistAt(t), tilt = .22 * dsin(t * .5)
  const column = (x: number, y: number, z: number) => {
    const c = tcos(k * y), s = tsin(k * y)
    const wx = sdHexagram(c * x + s * z, -s * x + c * z, .19), wy = Math.abs(y - 1.05) - .95
    const mx = wx > 0 ? wx : 0, my = wy > 0 ? wy : 0
    return (wx > wy ? (wx < 0 ? wx : 0) : (wy < 0 ? wy : 0)) + Math.sqrt(mx * mx + my * my) - .035
  }
  const ct = dcos(tilt), st = dsin(tilt)
  const ring = (x: number, y: number, z: number) => {
    const yy = y - ry, tx = ct * x + st * yy, ty = -st * x + ct * yy
    const qx = Math.sqrt(tx * tx + z * z) - .64
    return Math.sqrt(qx * qx + ty * ty) - .06
  }
  return { column, ring, ry, ct, st }
}
/** TWIST's scene at `t` for a picture `rows` dots tall (scripts/verify/frame-cache.ts checks its `bound` and `sd`). */
export function twistScene(t: number, rows: number): Scene {
  const { column, ring, ry, ct, st } = twistParts(t)
  // the ring is a few multiplies and two roots; the column two table sines and the star. Where the ring is nearer than
  // the column's box (the cylinder round y above, which the column never reads under), the column can't be the min:
  // the same value without reading it
  const sd = (x: number, y: number, z: number) => {
    const r = ring(x, y, z)
    if (COLUMN[1] - y > r + 1e-7 || y - COLUMN[4] > r + 1e-7) return r
    const lim = COL + r + 1e-7
    if (lim > 0 && x * x + z * z > lim * lim) return r
    const c = column(x, y, z)
    return c < r ? c : r
  }
  // the ring's box: |X| ≤ RING, |Y| ≤ TUBE in the tilted frame, turned back (x = ct·X − st·Y, y − ry = st·X + ct·Y)
  const bx = Math.abs(ct) * RING + Math.abs(st) * TUBE, by = Math.abs(st) * RING + Math.abs(ct) * TUBE
  return {
    ...room, sd, bound: [COLUMN, [-bx, ry - by, -RING, bx, ry + by, RING]], box: [-.8, 0, -.8, .8, 2.1, .8], stepScale: .55, steps: 140,
    cam: camera([2, 3, -3], [0, .95, 0], 2.45, rows), sun: sunAt(-1.7, .95),
    material: (x, y, z, plane) => (plane >= 0 ? FLOOR : ring(x, y, z) < column(x, y, z) ? ACCENT : STONE),
    shadow: { w: .06, maxt: 6 },
  }
}
export const scTwist: WidgetPreset = {
  id: 'sc-twist', name: 'Twist', label: 'TWIST', ...tile, credit: CREDIT_SDF,
  layers: ctx => {
    const { k, ry } = twistAt(ctx.t), plate = scenePlate(K, rows => twistScene(ctx.t, rows))
    return [
      caption('Q=ROT(K*P.Y)*P.XZ'),
      plate.layer,
      ...footer(`K ${k < 0 ? '-' : '+'}${Math.abs(k).toFixed(2)}`, `RING Y ${ry.toFixed(2)}`),
    ]
  },
}
