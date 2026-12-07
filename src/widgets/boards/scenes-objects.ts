/**
 * Two objects on a floor (src/engine/sdf3d): LATHE, a vase turned from a 2D profile (revolution, onion) under a sun
 * that circles it, and TWIST, a star column extruded from a 2D hexagram and twisted, with a red ring riding up and
 * down it. Both pure functions of t.
 */
import { dcos, dsin } from '../../engine/noise/dmath'
import { sdCircle, sdTrapezoid } from '../../engine/sdf/basic'
import { sdHexagram } from '../../engine/sdf/polygons'
import { sminQuad } from '../../engine/sdf/smin'
import type { V3 } from '../../engine/sdf3d/march'
import { onion, opExtrusion, opRevolution, opRound, opTwist } from '../../engine/sdf3d/ops'
import { sdTorus } from '../../engine/sdf3d/prims'
import type { Box, Scene } from '../../engine/sdf3d/render'
import type { WidgetPreset } from '../types'
import { ACCENT, CREDIT_SDF, FLOOR, GROUND, STONE, albedo, camera, caption, footer, pad, scenePlate, tile } from './scenes-kit'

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
export const scLathe: WidgetPreset = {
  id: 'sc-lathe', name: 'Lathe', label: 'LATHE', ...tile, credit: CREDIT_SDF,
  layers: ctx => {
    const az = ctx.t * (Math.PI * 2 / 14) - 2.8
    const plate = scenePlate(K, (rows): Scene => ({
      ...room, sd: vase, box: [-.56, 0, -.56, .56, MOUTH + .01, .56],
      cam: camera([0, 2.75, -3.2], [0, .62, 0], 2.75, rows), sun: sunAt(az, .62),
      material: (x, y, z, plane) => (plane >= 0 ? FLOOR : solid(x, y, z) < 0 ? ACCENT : STONE),
      shadow: { w: .08, maxt: 6 },
    }))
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
const star = (a: number, b: number) => sdHexagram(a, b, .19)
const prism = opRound(opExtrusion(star, .95), .035)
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
  const column = opTwist((x, y, z) => prism(x, z, y - 1.05), k)
  const ct = dcos(tilt), st = dsin(tilt)
  const ring = (x: number, y: number, z: number) => { const yy = y - ry; return sdTorus(ct * x + st * yy, -st * x + ct * yy, z, .64, .06) }
  return { column, ring, ry, ct, st }
}
/** TWIST's scene at `t` for a picture `rows` dots tall (scripts/verify/frame-cache.ts checks its `bound` and `sd`). */
export function twistScene(t: number, rows: number): Scene {
  const { column, ring, ry, ct, st } = twistParts(t)
  // the ring is a few multiplies and two roots; the column two table sines and the star. Where the ring is nearer than
  // the column's box (the cylinder round y above, which the column never reads under), the column can't be the min:
  // the same value without reading it
  const sd = (x: number, y: number, z: number) => {
    const r = ring(x, y, z), out = Math.max(Math.sqrt(x * x + z * z) - COL, COLUMN[1] - y, y - COLUMN[4])
    return out > r + 1e-7 ? r : Math.min(column(x, y, z), r)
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
