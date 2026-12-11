/**
 * Two rooms (src/engine/sdf3d): POSTS, a field of posts walked through toward a low red sun, their long soft shadows
 * streaming back through fog that thickens with distance; and CHAIN, four elongated-torus links and a red bob
 * swinging in front of a wall that catches their shadow. Both pure functions of t.
 */
import { dcos, dsin } from '../../engine/noise/dmath'
import { normalize, type V3 } from '../../engine/sdf3d/march'
import { sdBox, sdSphere } from '../../engine/sdf3d/prims'
import type { Box, Scene } from '../../engine/sdf3d/render'
import type { WidgetPreset } from '../types'
import { ACCENT, CREDIT_FOG, CREDIT_SHADOW, FLOOR, GROUND, STONE, albedo, camera, caption, footer, pad, phase, scenePlate, tile } from './scenes-kit'

const K = 2

// ── 03 POSTS ── a field of posts (vertical capsules, repeated 1.6 apart, nine across and forty deep) on a flat
// floor, walked through down the middle lane at a steady pace; the walk loops after one row, so it never ends. The
// sun sits just over the horizon at the end of the lane: its disc is the red, the fog thickens with distance and
// warms toward it, a thin height fog lies on the floor, and every post throws a long soft shadow back toward the eye.
// The eye stands at 1.7, a little under the post tops, and looks a touch down, so the sun sits on the horizon, the
// far post tops show and the sky above is quiet (#254). A shadow ray looks 10 ahead: further back the fog has eaten the penumbra.
const ROW = 1.6, PACE = .35
/** Inlined `opLimitedRepetition(sdVerticalCapsule(2, .13), 1.6, 4, 0, 40)`: exact bit-for-bit match without closures. */
function posts(x: number, y: number, z: number): number {
  let ix = Math.round(x / ROW); if (ix < -4) ix = -4; else if (ix > 4) ix = 4
  let iz = Math.round(z / ROW); if (iz < -40) iz = -40; else if (iz > 40) iz = 40
  const dx = x - ROW * ix, dz = z - ROW * iz, dy = y < 0 ? y : y > 2 ? y - 2 : 0
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - .13
}
/**
 * Exact 2D X-Z skip for `posts`: every post is a vertical capsule at `(1.6·ix, [0..2], 1.6·iz)` with radius .13.
 * A primary ray over `[t0, t1]` can hit only if it passes within `R = .13 + eps·t1 + 1e-6` of some post column
 * (`|ix| ≤ 4, 0 ≤ iz ≤ 40`). Testing the at most 9 X-columns takes ~9 arithmetic ops instead of 120 march steps.
 */
function postsRaySkip(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t0: number, t1: number, eps: number): boolean {
  const R = .13 + eps * t1 + 1e-6, R2 = R * R
  const xa = ox + dx * t0, xb = ox + dx * t1
  const xMin = xa < xb ? xa : xb, xMax = xa < xb ? xb : xa
  const ix0 = Math.max(-4, Math.ceil((xMin - R) / ROW)), ix1 = Math.min(4, Math.floor((xMax + R) / ROW))
  if (ix0 > ix1) return true
  const adx = Math.abs(dx)
  if (adx < 1e-9) {
    // ray nearly parallel to Z (middle lane!): only columns within R of ox can ever be hit
    for (let ix = ix0; ix <= ix1; ix++) {
      const ex = ox - ix * ROW
      if (ex * ex <= R2) return false
    }
    return true
  }
  const invDx = 1 / dx, halfT = R / adx
  for (let ix = ix0; ix <= ix1; ix++) {
    const px = ix * ROW, tc = (px - ox) * invDx
    const ta = tc - halfT > t0 ? tc - halfT : t0, tb = tc + halfT < t1 ? tc + halfT : t1
    if (ta > tb) continue
    // check height slab [−R, 2 + R] over [ta, tb]
    const ya = oy + dy * ta, yb = oy + dy * tb
    if ((ya > 2 + R && yb > 2 + R) || (ya < -R && yb < -R)) continue
    const za = oz + dz * ta, zb = oz + dz * tb
    const zMin = za < zb ? za : zb, zMax = za < zb ? zb : za
    const iz0 = Math.max(-40, Math.ceil((zMin - R) / ROW)), iz1 = Math.min(40, Math.floor((zMax + R) / ROW))
    for (let iz = iz0; iz <= iz1; iz++) {
      // closest approach in XZ on segment [ta, tb] to (px, pz)
      const pz = iz * ROW, rx = ox - px, rz = oz - pz
      const den = dx * dx + dz * dz
      let ts = den > 0 ? -(rx * dx + rz * dz) / den : ta
      if (ts < ta) ts = ta; else if (ts > tb) ts = tb
      const ex = rx + dx * ts, ez = rz + dz * ts
      if (ex * ex + ez * ez <= R2) return false
    }
  }
  return true
}
const POSTS_SUN = normalize([0, .07, 1]) as V3
const POSTS_MAT = (_x: number, _y: number, _z: number, plane: number) => (plane >= 0 ? FLOOR : STONE)
const POSTS_BOX: Box = [-6.6, 0, -2, 6.6, 2.15, 66]
export const scPosts: WidgetPreset = {
  id: 'sc-posts', name: 'Posts', label: 'POSTS', ...tile, credit: CREDIT_FOG,
  layers: ctx => {
    const walked = ctx.t * PACE, z = phase(walked, ROW) * ROW
    const plate = scenePlate(K, (r): Scene => ({
      sd: posts, box: POSTS_BOX, planes: [GROUND], tmax: 60, steps: 120, raySkip: postsRaySkip,
      cam: camera([.8, 1.7, z], [.8, 1.4, z + 10], 1.9, r), sun: POSTS_SUN, sunDisc: dcos(.065),
      material: POSTS_MAT, albedo, shadow: { w: .05, maxt: 10 }, occ: .25,
      fog: { b: .085, base: [.002, .0025, .003], sun: [.15, .12, .085], height: [.03, 1.4] }, gain: [2.4, 2, 1.5], exposure: 1.6,
    }))
    return [
      caption('FOG=1-EXP(-T*B)'),
      plate.layer,
      ...footer(`ROW ${pad(walked / ROW + 1, 3)}`, 'B .085'),
    ]
  },
}

// ── 04 CHAIN ── a link is a torus elongated along y (opElongate), every other one turned 60 degrees round y so
// they interlock and still show their hole (a quarter turn left them edge-on, a one-dot stalk, #254). Four hang from
// a bracket with a red bob at the end; the whole chain swings like a pendulum and turns slowly on itself. The sun
// comes from front left, so the shadow falls on the wall behind, sharp where the chain is near the wall and soft
// further out (Aaltonen's soft shadow). The box spans the swing's reach (about ±.9), and 80 steps reach every surface it holds.
const R = .21, TUBE = .062, LE = .13, PITCH = 2 * (LE + R - TUBE) + .006, LINKS = 4, PIVOT = 3, WALL_Z = .95
/** Inlined `opElongate((x, y, z) => sdTorus(x, z, y, R, TUBE), 0, LE, 0)`: exact bit-for-bit match. */
const link = (x: number, y: number, z: number) => {
  const ey = y < -LE ? y + LE : y > LE ? y - LE : 0
  const rx = Math.sqrt(x * x + ey * ey) - R
  return Math.sqrt(rx * rx + z * z) - TUBE
}
// turned against the spin: at t = 0 and 1.3 s every link sits within 45 degrees of facing the eye
const TURN = -Math.PI / 3, TURN_C = dcos(TURN), TURN_S = dsin(TURN)
const CHAIN_SUN = normalize([-.72, .5, -.48]) as V3
// `Scene.bound`: every part reads its exact distance (the links and the bob turned into chain space, the bracket), so
// none reads under its distance to a box round it. In chain space each link lies within COL of the axis (the spin
// turns it round it) and HY of its centre, the bob within .26 of its own; the bracket stands still. PAD keeps
// rounding inside the promise
const HY = LE + R + TUBE, COL = Math.max(R + TUBE, .26), PAD = 1e-3, BOB_Y = (PIVOT - LINKS * PITCH - .16) - PIVOT
const PARTS: [number, number][] = [...Array.from({ length: LINKS }, (_, n): [number, number] => [-(n + .5) * PITCH - HY, -(n + .5) * PITCH + HY]), [BOB_Y - .26, BOB_Y + .26]]
const BRACKET: Box = [-.14 - PAD, PIVOT + .03 - PAD, -.02 - PAD, .14 + PAD, PIVOT + .17 + PAD, .96 + PAD]
/** The world box of chain-space slab |qx| ≤ COL, qy in [y0, y1], swung back round the pivot (x = cs·qx − ss·qy, y = PIVOT + ss·qx + cs·qy). */
function swungBox(cs: number, ss: number, y0: number, y1: number): Box {
  const qx = COL + PAD, a = y0 - PAD, b = y1 + PAD
  const x0 = cs * qx - ss * a, x1 = cs * qx - ss * b, x2 = -cs * qx - ss * a, x3 = -cs * qx - ss * b
  const v0 = ss * qx + cs * a, v1 = ss * qx + cs * b, v2 = -ss * qx + cs * a, v3 = -ss * qx + cs * b
  return [Math.min(x0, x1, x2, x3), PIVOT + Math.min(v0, v1, v2, v3), -qx, Math.max(x0, x1, x2, x3), PIVOT + Math.max(v0, v1, v2, v3), qx]
}
/** CHAIN's scene at `t` for a picture `rows` dots tall (scripts/verify/frame-cache.ts checks its `bound`). */
export function chainScene(t: number, rows: number): Scene {
  const swing = .32 * dsin(t * 1.15), spin = t * .25
  const cs = dcos(swing), ss = dsin(swing), cy = dcos(spin), sy = dsin(spin)
  // chain space: origin at the pivot, swung round z by `swing` and spun round its own axis by `spin`
  const local = (x: number, y: number, z: number, out: V3) => {
    const px = x, py = y - PIVOT, qx = cs * px + ss * py, qy = -ss * px + cs * py
    out[0] = cy * qx - sy * z; out[1] = qy; out[2] = sy * qx + cy * z
    return out
  }
  const q: V3 = new Float64Array(3)
  // the chain and the bob read the point in chain space, `q` (`local` fills it)
  const chainQ = () => {
    const q0 = q[0], q1 = q[1], q2 = q[2]
    const i = Math.min(LINKS - 1, Math.max(0, Math.floor(-q1 / PITCH)))
    const n0 = i > 0 ? i - 1 : 0, n1 = i < LINKS - 1 ? i + 1 : LINKS - 1
    let d = 1e9, tx = 0, tz = 0, turned = false
    for (let n = n0; n <= n1; n++) {
      const ly = q1 + (n + .5) * PITCH
      // exact lower bound: a link lies within HY of its centre along y
      if (Math.abs(ly) - HY >= d) continue
      let v: number
      if (n & 1) {
        if (!turned) { tx = TURN_C * q0 + TURN_S * q2; tz = TURN_C * q2 - TURN_S * q0; turned = true }
        v = link(tx, ly, tz)
      } else v = link(q0, ly, q2)
      if (v < d) d = v
    }
    return d
  }
  const bobQ = () => sdSphere(q[0], q[1] - BOB_Y, q[2], .26)
  const chain = (x: number, y: number, z: number) => { local(x, y, z, q); return chainQ() }
  const bob = (x: number, y: number, z: number) => { local(x, y, z, q); return bobQ() }
  const bracket = (x: number, y: number, z: number) => sdBox(x, y - PIVOT - .1, z - .47, .14, .07, .49)
  // one turn into chain space per read, skipping bob / bracket when their exact box lower bound cannot beat `d`
  const sd = (x: number, y: number, z: number) => {
    local(x, y, z, q)
    let d = chainQ()
    if (Math.abs(q[1] - BOB_Y) - .26 < d) { const b = bobQ(); if (b < d) d = b }
    if (PIVOT + .03 - y < d && y - (PIVOT + .17) < d) { const br = bracket(x, y, z); if (br < d) d = br }
    return d
  }
  return {
    sd, box: [-1, 0, -.6, 1, PIVOT + .2, WALL_Z], bound: [...PARTS.map(([y0, y1]) => swungBox(cs, ss, y0, y1)), BRACKET], planes: [GROUND, [0, 0, -1, WALL_Z]],
    cam: camera([0, 1.6, -4.3], [.15, 1.55, 0], 2.15, rows), sun: CHAIN_SUN, tmax: 14, steps: 80,
    material: (x, y, z, plane) => (plane >= 0 ? FLOOR : bob(x, y, z) < chain(x, y, z) ? ACCENT : STONE),
    albedo, shadow: { w: .05, maxt: 8 }, occ: .2,
    fog: { b: .05, base: [.002, .0025, .003], sun: [.12, .1, .08] }, gain: [1.8, 2.2, 1.8], exposure: 1.6,
  }
}
export const scChain: WidgetPreset = {
  id: 'sc-chain', name: 'Chain', label: 'CHAIN', ...tile, credit: CREDIT_SHADOW,
  layers: ctx => {
    const swing = .32 * dsin(ctx.t * 1.15), plate = scenePlate(K, r => chainScene(ctx.t, r))
    return [
      plate.layer,
      ...footer(`SWING ${swing < 0 ? '-' : '+'}${pad(Math.abs(swing) * 180 / Math.PI, 2)}`, `${LINKS} LINKS`),
    ]
  },
}
