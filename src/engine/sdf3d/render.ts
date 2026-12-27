/**
 * One frame of a marched scene into plain buffers (#69, docs/IQ-PLAN.md IQ8): per dot, trace the ray, take the
 * tetrahedron normal at the dot's footprint, Aaltonen's soft shadow toward the sun, a one-sample occlusion, the
 * outdoors rig, sun-coloured fog (plus optional height fog), gamma, and keep the luma, the material and t.
 * A board turns those buffers into dot value and tone; this module never touches tones or the grid.
 *
 * Speed, our own: a scene is objects (`sd`) inside a bounding box plus analytic planes (floor, wall). A ray is
 * marched only across the box and only up to the nearest plane, and a shadow ray only across the box, so the
 * floor, the sky and everything the objects can't touch cost a few multiplies instead of a march.
 */
import { calcNormal, cameraRay, softShadowImproved, sphereTrace, type Camera, type V3 } from './march'
import { applyFog, fogAmount, gamma, heightFog, luma, outdoorLight, sunFogColor } from './light'
import type { Sd3 } from './prims'

/** `Frame.mat` for a ray that hit nothing, and for one that hit nothing inside the sun's disc. */
export const SKY = 255, SUN = 254

/** A plane dot(p, n) + h = 0 (n unit) facing the side where dot(p, n) + h > 0. */
export type Plane = [nx: number, ny: number, nz: number, h: number]
/** Axis-aligned box [x0, y0, z0, x1, y1, z1]. */
export type Box = [number, number, number, number, number, number]

export interface Scene {
  /** The objects (everything but the planes). */
  sd: Sd3
  /** A box the objects stay inside; rays that miss it skip the march. Default: unbounded. */
  box?: Box
  /** Analytic planes (they take no part in shadows: keep the sun on their open side). */
  planes?: Plane[]
  cam: Camera
  /** Unit direction toward the sun. */
  sun: V3
  /** Material id (0 … 254) at a hit; `plane` is the plane's index, or −1 for the objects. Default 0. */
  material?: (x: number, y: number, z: number, plane: number) => number
  /** Albedo per material id (the article: keep it near 0.2). Default 0.2. */
  albedo?: (id: number) => number
  /** Far plane and step budget. */
  tmax: number
  steps?: number
  /** Step scale for bounds (twist, bend); 1 for true SDFs. */
  stepScale?: number
  /** The sun's size for the soft shadow (Aaltonen's w), how far the shadow ray looks, its step budget. */
  shadow: { w: number; maxt: number; steps?: number }
  /** One-sample occlusion: how far out along the normal to probe (0 = no occlusion). */
  occ?: number
  /** Fog density, its colour away from and toward the sun (linear RGB), and optional height fog (a, b). */
  fog: { b: number; base: V3; sun: V3; height?: [a: number, b: number] }
  /** Light gains (sun, sky, bounce); default 1, 1, 1. */
  gain?: V3
  /** Exposure before gamma; default 1. */
  exposure?: number
  /** The sun's disc as the cosine of its angular radius: sky rays inside it get `SUN`. Default: no disc. */
  sunDisc?: number
  /**
   * A promise about `sd`, for speed only: outside these boxes it never reads under a point's distance to the nearest
   * one (so the objects lie inside them). Exact SDFs keep it for boxes round their shapes, and so do turns of them and a twist
   * round y whose box holds the untwisted shape's cylinder round y. Smooth blends and cuts (onion, intersection) read
   * under the distance: leave it unset. With it the render skips reads that can't change a value: a ray that passes
   * every box further than its hit test reaches can't hit, and an occlusion probe nearer a plane than every box reads
   * the plane. Tight boxes (built per frame round what moved) skip the most.
   */
  bound?: Box[]
  /**
   * Optional exact primary-ray skip (speed only, never changes a hit): returns true only when `sd` is guaranteed
   * to stay ≥ `eps * t` everywhere along the ray segment `[t0, t1]`, so `sphereTrace` would return −1.
   */
  raySkip?: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t0: number, t1: number, eps: number) => boolean
  /**
   * Optional exact shadow-ray skip (speed only): returns true only when `sd` at `t = st0` is guaranteed to be
   * ≥ `max(st1 - st0, sw * st0, hit) + SLACK`, so `softShadowImproved` returns 1 on its first step.
   */
  shadowSkip?: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, st0: number, st1: number, need: number) => boolean
}

/** A rendered frame: w × h dots, row-major, row 0 at the top. */
export interface Frame { w: number; h: number; lum: Float32Array; mat: Uint8Array; t: Float32Array }

/** Our one-sample stand-in for the cheap occlusion the rig asks for: how clear the space `d` out along n is. */
export function occlusion(sd: Sd3, x: number, y: number, z: number, n: V3, d: number): number {
  const o = sd(x + n[0] * d, y + n[1] * d, z + n[2] * d) / d
  return o < 0 ? 0 : o > 1 ? 1 : o
}

/** Slab test: the ray's [enter, exit] across `b` into `out`; false when it misses. */
export function rayBox(b: Box, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, out: number[]): boolean {
  out[0] = -Infinity; out[1] = Infinity
  return slab(b[0], b[3], ox, dx, out) && slab(b[1], b[4], oy, dy, out) && slab(b[2], b[5], oz, dz, out) && out[1] >= Math.max(out[0], 0)
}
/**
 * Whether the ray at t in [t0, t1] comes within `m` of a box of `bs` (each grown by m on every side; a point outside
 * the grown box is further than m from the box).
 */
function nearBound(bs: Box[], ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t0: number, t1: number, m: number, out: number[]): boolean {
  for (const b of bs) {
    out[0] = -Infinity; out[1] = Infinity
    if (slab(b[0] - m, b[3] + m, ox, dx, out) && slab(b[1] - m, b[4] + m, oy, dy, out) && slab(b[2] - m, b[5] + m, oz, dz, out) && out[0] <= t1 && out[1] >= t0) return true
  }
  return false
}
/** A point's distance to the nearest box of `bs` (0 inside one). */
function boundDist(bs: Box[], x: number, y: number, z: number): number {
  let d2 = Infinity
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i]
    const ex = x < b[0] ? b[0] - x : x > b[3] ? x - b[3] : 0
    const ey = y < b[1] ? b[1] - y : y > b[4] ? y - b[4] : 0
    const ez = z < b[2] ? b[2] - z : z > b[5] ? z - b[5] : 0
    const s = ex * ex + ey * ey + ez * ez
    if (s < d2) { d2 = s; if (d2 === 0) return 0 }
  }
  return Math.sqrt(d2)
}
/** What a `bound` skip leaves for rounding: a read is skipped only when its bound clears the test by this much. */
const SLACK = 1e-7
function slab(lo: number, hi: number, o: number, d: number, out: number[]): boolean {
  if (d === 0) return o >= lo && o <= hi
  const u = (lo - o) / d, v = (hi - o) / d
  out[0] = Math.max(out[0], Math.min(u, v)); out[1] = Math.min(out[1], Math.max(u, v))
  return true
}

/**
 * The per-ray work that the camera, the sun, the fog, the exposure and the planes decide, kept so a scene whose
 * camera holds still reuses it every frame (a few recent ones are kept): the same numbers, computed once.
 * Two parts, each with its own key. `Rays` is each dot's ray and the nearest plane in front of the eye: the camera's
 * basis and focal length decide the ray, and each plane's offset from the eye, n·eye + h, decides where the ray meets
 * it, so a camera sliding along a plane (the posts walk) keeps it. `Glow` is each ray's sun-coloured fog (× exposure)
 * and the sky's luma (on first need): a sun that moves (the lathe) redoes only this part.
 */
interface Rays { key: string; rd: Float64Array; t: Float64Array; hit: Int16Array }
interface Glow { key: string; fc: Float64Array; sky: Float64Array }
const raysKept: Rays[] = [], glowKept: Glow[] = []
/** The entry under `key` in a most-recent-first list of up to 4, moved to the front; undefined when absent. */
function kept<T extends { key: string }>(list: T[], key: string): T | undefined {
  const at = list.findIndex(r => r.key === key)
  if (at < 0) return undefined
  const r = list[at]
  if (at) { list.splice(at, 1); list.unshift(r) }
  return r
}
function keep<T>(list: T[], r: T): T {
  list.unshift(r)
  if (list.length > 4) list.pop()
  return r
}
/**
 * A floor or wall dot's lit luma, kept across frames for a scene with `bound`. A plane dot's point, normal, fog and
 * fog colour come from the camera and the planes alone, and once its occlusion probe reads only the planes (`bound`
 * clears it) its luma depends on nothing else but the albedo and the shadow. Nearly every plane dot is fully lit or
 * fully shadowed, so per dot the luma at shadow 0 and 1 is kept (NaN until first use), with the albedo it was lit
 * with, and the fog amount. Keyed by the glow, the eye, the fog density, the gains and the probe distance.
 */
interface Lit { key: string; lum: Float64Array; alb: Float64Array; amt: Float64Array }
const litKept: Lit[] = []
function litFor(scene: Scene, glowKey: string, n: number): Lit {
  const { cam, fog } = scene, g = scene.gain
  const key = [glowKey, cam.ox, cam.oy, cam.oz, fog.b, fog.height?.[0], fog.height?.[1], g?.[0], g?.[1], g?.[2], scene.occ ?? 0].join(',')
  return kept(litKept, key) ?? keep(litKept, { key, lum: new Float64Array(2 * n).fill(NaN), alb: new Float64Array(n).fill(NaN), amt: new Float64Array(n).fill(NaN) })
}
/**
 * Static-geometry G-buffer for scenes whose camera, objects, planes and fog density stay identical while only the
 * sun moves (`sc-lathe`): keeps primary hit `t`, `hit`, surface normal, occlusion, material id, albedo and fog amount
 * keyed by function identity (`sd`, `material`, `albedo`) plus camera/box/fog parameters.
 */
interface GBuf {
  key: string; sd: Sd3; material: Scene['material']; albedo: Scene['albedo']
  t: Float64Array; hit: Int16Array; nor: Float64Array; occ: Float64Array; mat: Uint8Array; alb: Float64Array; amt: Float64Array
}
const gbufKept: GBuf[] = []
/** Last geometry key seen: only allocate a G-buffer once a scene repeats the same geometry (static-camera scenes). */
let seenGbufKey = ''
function gbufKey(scene: Scene, raysKey: string, box: Box): string {
  const { cam, fog } = scene
  return [raysKey, cam.ox, cam.oy, cam.oz, box[0], box[1], box[2], box[3], box[4], box[5],
    scene.steps ?? 96, scene.stepScale ?? 1, scene.occ ?? 0, fog.b, fog.height?.[0], fog.height?.[1]].join(',')
}
function findGBuf(scene: Scene, key: string): GBuf | undefined {
  const at = gbufKept.findIndex(g => g.key === key && g.sd === scene.sd && g.material === scene.material && g.albedo === scene.albedo)
  if (at < 0) return undefined
  const g = gbufKept[at]
  if (at) { gbufKept.splice(at, 1); gbufKept.unshift(g) }
  return g
}
/** Drop every kept ray, glow, lit and G-buffer table (a check compares warm frames with cold ones). */
export function forgetRays(): void { raysKept.length = 0; glowKept.length = 0; litKept.length = 0; gbufKept.length = 0; seenGbufKey = '' }
/** Each plane's n·eye + h (summed in the order the hit below needs), and the key of the rays they and the camera decide. */
function raysKeyOf(scene: Scene, w: number, h: number, aspect: number): { key: string; offsets: number[] } {
  const { cam, tmax } = scene, planes = scene.planes ?? []
  const offsets = planes.map(p => p[0] * cam.ox + p[1] * cam.oy + p[2] * cam.oz + p[3])
  const key = [w, h, aspect, cam.ux, cam.uy, cam.uz, cam.vx, cam.vy, cam.vz, cam.wx, cam.wy, cam.wz, cam.fl, tmax,
    ...planes.flatMap((p, q) => [p[0], p[1], p[2], offsets[q]])].join(',')
  return { key, offsets }
}
function raysFor(scene: Scene, w: number, h: number, aspect: number): Rays & Glow & { raysKey: string } {
  const { cam, sun, fog, tmax } = scene, planes = scene.planes ?? [], exposure = scene.exposure ?? 1
  const { key, offsets } = raysKeyOf(scene, w, h, aspect)
  const n = w * h
  let rays = kept(raysKept, key)
  if (!rays) {
    rays = keep(raysKept, { key, rd: new Float64Array(3 * n), t: new Float64Array(n), hit: new Int16Array(n) })
    const rd: V3 = new Float64Array(3), half = w / h * aspect
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, sx = (2 * (i + .5) / w - 1) * half, sy = 1 - 2 * (j + .5) / h
      cameraRay(cam, sx, sy, rd)
      // the nearest plane in front of the eye
      let t = tmax, hp = -2
      for (let q = 0; q < planes.length; q++) {
        const p = planes[q], dn = p[0] * rd[0] + p[1] * rd[1] + p[2] * rd[2]
        if (dn >= 0) continue
        const tp = -offsets[q] / dn
        if (tp > 0 && tp < t) { t = tp; hp = q }
      }
      rays.rd.set(rd, 3 * k); rays.t[k] = t; rays.hit[k] = hp
    }
  }
  const glowKey = [key, sun[0], sun[1], sun[2], fog.base[0], fog.base[1], fog.base[2], fog.sun[0], fog.sun[1], fog.sun[2], exposure].join(',')
  let glow = kept(glowKept, glowKey)
  if (!glow) {
    glow = keep(glowKept, { key: glowKey, fc: new Float64Array(3 * n), sky: new Float64Array(n).fill(NaN) })
    const rd: V3 = new Float64Array(3), fc: V3 = new Float64Array(3)
    for (let k = 0; k < n; k++) {
      rd[0] = rays.rd[3 * k]; rd[1] = rays.rd[3 * k + 1]; rd[2] = rays.rd[3 * k + 2]
      sunFogColor(rd, sun, fog.base, fog.sun, fc)
      glow.fc[3 * k] = fc[0] * exposure; glow.fc[3 * k + 1] = fc[1] * exposure; glow.fc[3 * k + 2] = fc[2] * exposure
    }
  }
  return { key: glowKey, raysKey: key, rd: rays.rd, t: rays.t, hit: rays.hit, fc: glow.fc, sky: glow.sky }
}

/** One dot's sun-free part: the hit's t and plane (−1 the objects, −2 none), normal, fog, occlusion, material, albedo. */
interface Geo { t: number; hit: number; nor: V3; amt: number; occ: number; id: number; alb: number; objects: boolean }
const newGeo = (): Geo => ({ t: 0, hit: -2, nor: new Float64Array(3), amt: 0, occ: 1, id: 0, alb: 0, objects: true })
const newGBuf = (scene: Scene, key: string, n: number): GBuf => ({
  key, sd: scene.sd, material: scene.material, albedo: scene.albedo, t: new Float64Array(n), hit: new Int16Array(n),
  nor: new Float64Array(3 * n), occ: new Float64Array(n), mat: new Uint8Array(n), alb: new Float64Array(n), amt: new Float64Array(n),
})
function storeGeo(b: GBuf, k: number, g: Geo): void {
  b.hit[k] = g.hit
  if (g.hit === -2) return
  b.t[k] = g.t; b.nor[3 * k] = g.nor[0]; b.nor[3 * k + 1] = g.nor[1]; b.nor[3 * k + 2] = g.nor[2]
  b.occ[k] = g.occ; b.mat[k] = g.id; b.alb[k] = g.alb; b.amt[k] = g.amt
}
function loadGeo(b: GBuf, k: number, g: Geo): void {
  g.hit = b.hit[k]
  if (g.hit === -2) return
  g.t = b.t[k]; g.nor[0] = b.nor[3 * k]; g.nor[1] = b.nor[3 * k + 1]; g.nor[2] = b.nor[3 * k + 2]
  g.occ = b.occ[k]; g.id = b.mat[k]; g.alb = b.alb[k]; g.amt = b.amt[k]
}

/**
 * A frame's two halves for one scene: `geometry` (a dot's march, normal, fog, occlusion and material, which the sun
 * doesn't touch) and `shade` (its shadow toward the sun and its light). A frame runs both per dot; a G-buffer keeps the
 * first, so a scene whose geometry stands still runs only `shade`; a warm-up runs only `geometry`.
 */
function framer(scene: Scene, w: number, h: number, aspect: number) {
  const { sd, cam, sun, fog } = scene, steps = scene.steps ?? 96, scale = scene.stepScale ?? 1, planes = scene.planes ?? []
  const box: Box = scene.box ?? [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity]
  const albedo = scene.albedo ?? (() => .2), exposure = scene.exposure ?? 1, occD = scene.occ ?? 0
  const sw = scene.shadow.w, smax = scene.shadow.maxt, ssteps = scene.shadow.steps ?? 32
  const bound = scene.bound, eps = cam.cell * .4
  // the objects and the planes: with `bound`, a point further from every box than from a plane reads the plane
  // (`objects` says whether the last read took `sd`)
  let objects = true
  const all: Sd3 = !planes.length ? sd : bound ? (x, y, z) => {
    let d = Infinity
    for (const p of planes) d = Math.min(d, p[0] * x + p[1] * y + p[2] * z + p[3])
    const b = boundDist(bound, x, y, z)
    objects = !(b > 0 && b > d + SLACK)
    return objects ? Math.min(sd(x, y, z), d) : d
  } : (x, y, z) => { let d = sd(x, y, z); for (const p of planes) d = Math.min(d, p[0] * x + p[1] * y + p[2] * z + p[3]); return d }
  const lin: V3 = new Float64Array(3), fc: V3 = new Float64Array(3), span = [0, 0], near = [0, 0]
  const rays = raysFor(scene, w, h, aspect), { rd } = rays
  /** Dot k's geometry into `g` (a plane dot's fog amount read from and kept in `lit` when given). */
  const geometry = (k: number, g: Geo, lit?: Lit): void => {
    // this dot's ray and the nearest plane in front of the eye (raysFor)
    const dx = rd[3 * k], dy = rd[3 * k + 1], dz = rd[3 * k + 2]
    let t = rays.t[k], hit = rays.hit[k]
    // the objects, across the box and short of that plane; the stop test is .4 of the footprint (eps·t). With `bound`,
    // a ray that stays further than eps·t1 from every box reads more than that at every step, so it can't hit: skipped
    if (rayBox(box, cam.ox, cam.oy, cam.oz, dx, dy, dz, span) && span[0] < t) {
      const t0 = Math.max(.01, span[0]), t1 = Math.min(t, span[1])
      if ((!bound || nearBound(bound, cam.ox, cam.oy, cam.oz, dx, dy, dz, t0, t1, eps * t1 + SLACK, near))
        && (!scene.raySkip || !scene.raySkip(cam.ox, cam.oy, cam.oz, dx, dy, dz, t0, t1, eps))) {
        const to = sphereTrace(sd, cam.ox, cam.oy, cam.oz, dx, dy, dz, t0, t1, eps, steps, scale)
        if (to > 0) { t = to; hit = -1 }
      }
    }
    g.hit = hit
    if (hit === -2) return
    g.t = t
    const px = cam.ox + dx * t, py = cam.oy + dy * t, pz = cam.oz + dz * t, nor = g.nor
    if (hit >= 0) { const p = planes[hit]; nor[0] = p[0]; nor[1] = p[1]; nor[2] = p[2] } else calcNormal(sd, px, py, pz, cam.cell * t, nor)
    let amt = lit && hit >= 0 ? lit.amt[k] : NaN
    if (amt !== amt) {
      amt = fogAmount(t, fog.b)
      if (fog.height) amt = Math.min(1, amt + heightFog(t, cam.oy, dy, fog.height[0], fog.height[1]))
      if (lit && hit >= 0) lit.amt[k] = amt
    }
    g.amt = amt
    objects = true
    g.occ = occD > 0 ? occlusion(all, px, py, pz, nor, occD) : 1
    g.objects = objects
    g.id = scene.material ? scene.material(px, py, pz, hit) : 0
    g.alb = albedo(g.id)
  }
  /** Dot k's shadow and light from its geometry `g`, into `f` (a plane dot's lit luma kept in `lit` when given). */
  const shade = (k: number, g: Geo, f: Frame, lit?: Lit): void => {
    const dx = rd[3 * k], dy = rd[3 * k + 1], dz = rd[3 * k + 2]
    fc[0] = rays.fc[3 * k]; fc[1] = rays.fc[3 * k + 1]; fc[2] = rays.fc[3 * k + 2]
    if (g.hit === -2) {
      f.lum[k] = rays.sky[k] === rays.sky[k] ? rays.sky[k] : (rays.sky[k] = gamma(luma(fc))); f.t[k] = Infinity
      f.mat[k] = scene.sunDisc !== undefined && dx * sun[0] + dy * sun[1] + dz * sun[2] > scene.sunDisc ? SUN : SKY
      return
    }
    const t = g.t, nor = g.nor, amt = g.amt, px = cam.ox + dx * t, py = cam.oy + dy * t, pz = cam.oz + dz * t, foot = cam.cell * t
    // the shadow ray starts two footprints off the surface and is marched only across the box. Where the fog has all
    // but swallowed the point its shadow can't show, and a face turned from the sun takes no sun light (`outdoorLight`
    // scales the shadow by n·sun, clamped to 0), so its shadow can't show either: both skip the shadow ray
    const lift = Math.max(foot * 2, 2e-3), sx0 = px + nor[0] * lift, sy0 = py + nor[1] * lift, sz0 = pz + nor[2] * lift
    let sha = 1
    if (amt < .96 && nor[0] * sun[0] + nor[1] * sun[1] + nor[2] * sun[2] > 0 && rayBox(box, sx0, sy0, sz0, sun[0], sun[1], sun[2], span) && span[0] < smax) {
      const st0 = Math.max(.02, span[0]), st1 = Math.min(smax, span[1])
      // exact step-0 shadow cull: at i = 0, ph = 1e20 so y ≈ 0; if sd(p(st0)) ≥ max(st1 - st0, sw*st0, hit), step 0 exits with res = 1
      const need = Math.max(st1 - st0, sw * st0, foot * .5) + SLACK
      const skipS = (bound && boundDist(bound, sx0 + sun[0] * st0, sy0 + sun[1] * st0, sz0 + sun[2] * st0) >= need)
        || (scene.shadowSkip && scene.shadowSkip(sx0, sy0, sz0, sun[0], sun[1], sun[2], st0, st1, need))
      if (!skipS) sha = softShadowImproved(sd, sx0, sy0, sz0, sun[0], sun[1], sun[2], st0, st1, sw, ssteps, foot * .5)
    }
    f.mat[k] = g.id; f.t[k] = t
    // a plane dot whose probe read only the planes, fully lit or fully shadowed: its kept luma (`Lit`)
    const at = lit && g.hit >= 0 && !(occD > 0 && g.objects) && (sha === 0 || sha === 1) ? 2 * k + sha : -1
    if (at >= 0 && lit!.alb[k] === g.alb && lit!.lum[at] === lit!.lum[at]) { f.lum[k] = lit!.lum[at]; return }
    outdoorLight(nor, sun, sha, g.occ, lin, scene.gain)
    const ae = g.alb * exposure
    lin[0] *= ae; lin[1] *= ae; lin[2] *= ae
    applyFog(lin, fc, amt)
    const lum = gamma(luma(lin))
    f.lum[k] = lum
    if (at >= 0) {
      if (lit!.alb[k] !== g.alb) { lit!.alb[k] = g.alb; lit!.lum[2 * k] = lit!.lum[2 * k + 1] = NaN }
      lit!.lum[at] = lum
    }
  }
  return { rays, gk: gbufKey(scene, rays.raysKey, box), geometry, shade }
}

/**
 * Render `scene` at w × h dots into `frame` (reused when its size matches). Screen x spans ±w/h·`aspect`
 * (`aspect` = a dot's width over its height, 1 for round lattice dots), screen y ±1.
 */
export function renderScene(scene: Scene, w: number, h: number, frame?: Frame, aspect = 1): Frame {
  const n = w * h
  const f: Frame = frame && frame.w === w && frame.h === h ? frame : { w, h, lum: new Float32Array(n), mat: new Uint8Array(n), t: new Float32Array(n) }
  const { rays, gk, geometry, shade } = framer(scene, w, h, aspect), g = newGeo()
  // static geometry kept (`sc-lathe`, where only the sun moves): no primary march, normal, occlusion, material or fog
  const still = findGBuf(scene, gk)
  if (still) {
    for (let k = 0; k < n; k++) { loadGeo(still, k, g); shade(k, g, f) }
    return f
  }
  const lit = scene.bound ? litFor(scene, rays.key, n) : undefined
  // a scene drawn twice with the same geometry keeps it from the second draw on
  const gNew = gk === seenGbufKey ? keep(gbufKept, newGBuf(scene, gk, n)) : undefined
  seenGbufKey = gk
  for (let k = 0; k < n; k++) {
    geometry(k, g, lit)
    if (gNew) storeGeo(gNew, k, g)
    shade(k, g, f, lit)
  }
  return f
}

/**
 * The sun-free half of `scene`'s frame ahead of its first draw (`WidgetPreset.prepare`, #794): a step builds the ray
 * tables, then each one marches `rows` rows into a G-buffer, kept at the end as a second draw keeps it. A scene whose
 * geometry stands still (only its sun moves) then draws its first frame from it, which costs what its later frames
 * cost. Undefined when that G-buffer is kept already. Speed only: `renderScene` draws the same frame either way.
 */
export function warmScene(scene: Scene, w: number, h: number, aspect = 1, rows = 1): (() => boolean) | undefined {
  const box: Box = scene.box ?? [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity]
  if (findGBuf(scene, gbufKey(scene, raysKeyOf(scene, w, h, aspect).key, box))) return undefined
  const n = w * h, g = newGeo()
  let fr: ReturnType<typeof framer> | undefined, buf: GBuf | undefined, k = 0
  return () => {
    if (!fr) { fr = framer(scene, w, h, aspect); buf = newGBuf(scene, fr.gk, n); return true }
    for (const end = Math.min(n, k + rows * w); k < end; k++) { fr.geometry(k, g); storeGeo(buf!, k, g) }
    if (k < n) return true
    if (!findGBuf(scene, fr.gk)) keep(gbufKept, buf!)
    seenGbufKey = fr.gk
    return false
  }
}
