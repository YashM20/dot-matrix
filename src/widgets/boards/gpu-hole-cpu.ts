/**
 * The Black hole's two programs (`./gpu-hole-scene.ts`) written out in JS for the CPU: the same expressions in the same
 * order with the IR's own builtins (`irMath`, the lens and disc tables), so a dot comes out as the compiled IR gives it
 * (`scripts/gpu-hole.ts` checks it). The IR evaluates every `let` for every dot; this skips what a dot does not use
 * (the texture where a crossing misses the disc, the sky where one hits), and works out the ink and the red in one pass.
 *
 * What depends on the tilt alone (where each ray crosses the disc, how fast the gas there moves, its brightness from
 * the redshift, the ring) is kept per lattice cell while the tilt holds: the drift only turns the view and moves the
 * texture, so a frame reads the texture and the sky and does the fold.
 */
import { bendU, lensU } from '../../engine/astro/blackhole'
import { discAll, discRow } from '../../engine/astro/disc'
import { irMath } from '../../engine/ir/runtime'
import { centres } from '../../engine/sampler/cells'
import type { Field, FieldCells } from '../../engine/types'
import { CR, FLOOR, FLOW, LOW, RED_B, SHEAR, SPAN, SPAN_Y, SR, UC, UP, VC } from './gpu-hole-scene'
import { ROWS, SUB_ROWS } from './gpu-window'

const { sin, cos, exp, sqrt, atan, floor, abs, min, max, clamp, mix, smoothstep: ss, hash, pow, length, fract } = irMath
const PI = Math.PI, COLS = 144
/** Per crossing: hit, r, azimuth less the turn, Kepler rate, shear, env, glow, dust prefix, .3·rad, bo, the clump's
 * g², the red's radial window, the red's g², the clump's ink and red radial windows, the gas table's row at r. */
const X = 16
/** Per cell, after the four crossings: sky (0/1), sx, sz, lat, star mask, the ink's ring, the red ring's prefix, the
 * shimmer's table row and angle, b. */
const SKY = 4 * X, GEO = SKY + 10

/** What a frame's dots share. */
interface Frame { t: number; D: Record<string, number>; f1: number; f2: number; w1: number; ct: number; st: number; g1: number; r1: number; s1: number }
export function frameOf(t: number, D: Record<string, number>): Frame {
  const g1 = D.k1g, r1 = 3.05 + (D.k1r - 3.05) * exp(0 - g1 / 3.2) - .5 * ss(4.4, 6.2, g1)
  return { t, D, f1: fract(t / FLOW), f2: fract(t / FLOW + .5), w1: .5 - .5 * cos(6.28319 * fract(t / FLOW)), ct: cos(D.turn), st: sin(D.turn), g1, r1, s1: 7 * g1 }
}

/** The slice flags for loop step j (k = 3 − j: the far image, the lower, middle and upper slice). */
const KS = [0, 1, 2, 3].map(j => {
  const k = 3 - j, fa = +(k > 2.5), up = +(k < .5), lw = (+(k > 1.5)) * (+(k < 2.5)), md = (+(k > .5)) * (+(k < 1.5))
  return { fa, up, lw, md, of: up * 1.9 + lw * 3.8, wt: md + fa + .55 * (up + lw), tw: md + fa + .6 * (up + lw) }
})

/** A cell's tilt-only part at (u, v), into `g` from `o` (tilt I, `hi` the ring's width). */
function geoOf(u: number, v: number, I: number, hi: number, g: Float64Array, o: number): void {
  const x0 = (u - UC) * SPAN, y0 = (VC - v) * SPAN_Y
  const x = CR * x0 + SR * y0, y = CR * y0 - SR * x0
  const b = max(length(x, y), .0001), ca = x / b, sa = y / b
  const pu = atan(cos(I + UP), 0 - sa * sin(I + UP)), pm = atan(cos(I), 0 - sa * sin(I)), pl = atan(cos(I - LOW), 0 - sa * sin(I - LOW))
  const wa = lensU(b, min(pu, pl) * 1), wm = lensU(b, pm * 1), wb = lensU(b, max(pu, pl) * 1), wf = lensU(b, (pm + PI) * 1)
  const wu = pu < pl ? wa : wb, wl = pu < pl ? wb : wa, db = b - 2.59808
  let ms = 1
  for (let j = 0; j < 4; j++) {
    const { fa, up, lw, md } = KS[j], q = o + j * X
    const w = fa > 0 ? wf : up > 0 ? wu : md > 0 ? wm : wl, p = fa > 0 ? pm + PI : up > 0 ? pu : md > 0 ? pm : pl
    const hit = abs(w - .2733) < .2145
    if (hit) ms = 0
    g[q] = +hit * (+(hi + md + fa > .5))
    if (!(g[q] > 0)) continue
    const ci = cos(I + up * UP - lw * LOW), si = sin(I + up * UP - lw * LOW), r = 1 / max(w, .0001)
    const om = sqrt(.5 * w * w * w), gg = sqrt(max(1 - 1.5 * w, .02)) / max(1 + om * x * si, .21)
    const rad = ss(3.05, 3.6, r) * exp(0 - pow(max(r - 3.1, 0) / 7.5, 1.2)) * pow(3.1 / max(r, 3), .7) * ss(17, 12.5, r)
    const c3 = clamp(gg, .4, 2.4), env = rad * (c3 * c3 * c3 + .05) * (KS[j].wt + 1.1 * md * (1 - hi)) * (fa > 0 ? 1.7 + .6 * ss(-.6, 2.4, y) : 1)
    const c2 = clamp(gg, .7, 1.3), c45 = clamp(gg, .45, 2)
    g[q + 1] = r; g[q + 2] = atan(ci * sin(p) * sa - si * cos(p), sin(p) * ca); g[q + 3] = om; g[q + 4] = (.02 + .9 * om) * SHEAR
    g[q + 5] = env; g[q + 6] = .35 * max(env - .6, 0); g[q + 7] = (1 - fa) * (.8 + .2 * md) * ss(3.8, 5.5, r) * ss(16, 10, r)
    g[q + 8] = .3 * rad; g[q + 9] = ss(.7, 1.25, gg); g[q + 10] = c2 * c2
    g[q + 11] = ss(2.2, 2.6, r) * ss(3.2, 2.95, r); g[q + 12] = c45 * c45; g[q + 13] = ss(3, 3.4, r); g[q + 14] = ss(3.4, 3, r); g[q + 15] = discRow(r)
  }
  const s = o + SKY, dfl = bendU(ms > .5 ? b : 0)
  g[s] = +(dfl > 0)
  if (dfl > 0) {
    const be = b / 24 - dfl, sx = sin(be) * ca, sy0 = sin(be) * sa, sz0 = 0 - cos(be)
    g[s + 1] = sx; g[s + 2] = sy0 * cos(I) + sz0 * sin(I); g[s + 3] = (sy0 * sin(I) - sz0 * cos(I)) * 14; g[s + 4] = ss(.3, .6, db)
  }
  const ring = (+(db > -.015)) * exp(0 - pow(max(db, 0) / (.1 - .045 * hi), 1.15))
  g[s + 5] = ring; g[s + 6] = ring * (.3 + 1.4 * ss(2.6, -2.5, x)); g[s + 7] = discRow(4 + 2 * ca); g[s + 8] = atan(sa, ca) * 3; g[s + 9] = b
}

/** The clump's light at a crossing (its weight `hot` written out by the caller), as the programs' `clump`. */
function clumpOf(F: Frame, r: number, ph: number, om: number): number {
  const { g1, r1, s1 } = F, k1p = F.D.k1p, a = (r - r1) / (.3 + .08 * g1)
  const d = ph - k1p - om * s1, e = r * atan(sin(d), cos(d)) / (.5 + 1.5 * g1)
  return exp(0 - a * a) * exp(0 - e * e)
}

const tex = new Float64Array(16)
/** A cell's ink and red for a frame, from its tilt-only part. */
function shade(g: Float64Array, o: number, F: Frame, hi: number, out: [number, number]): [number, number] {
  const s = o + SKY, { f1, f2, w1, D } = F
  // the stars, where every crossing misses
  let L = 0
  if (g[s] > 0) {
    const sx = g[s + 1], sz = g[s + 2], lat = g[s + 3], ct = F.ct, st = F.st
    const lon = atan(sx * ct - sz * st, 0 - sx * st - sz * ct) * 14, cx = floor(lon), cy = floor(lat)
    if (hash(cx, cy) > .8) {
      const dx = lon - cx - .2 - .6 * hash(cy, cx + 17), dy = lat - cy - .2 - .6 * hash(cx - 5, cy)
      L = exp(0 - (dx * dx + dy * dy) / .004) * (.3 + .9 * hash(cx + 3, cy + 9)) * g[s + 4]
    }
  }
  // past about 2 rs from the ring its light has underflowed below anything the fold can show (< 1e-30): no read
  let ringR = 0
  if (g[s + 6] > 1e-30) { discAll(g[s + 7], g[s + 8] + D.turn, tex, 0); ringR = g[s + 6] * (.75 + .45 * tex[0]) * 3.3 }
  const lk = g[s + 9] < RED_B + 2 * (+(F.g1 >= 0))
  let R = 0
  for (let j = 0; j < 4; j++) {
    const q = o + j * X, K = KS[j], wt = K.wt + 1.1 * K.md * (1 - hi)
    if (!(g[q] > 0)) { R = R + K.lw * ringR; continue }
    const r = g[q + 1], ph = g[q + 2] + D.turn, om = g[q + 3], sh = g[q + 4]
    const a1 = ph - sh * (f1 - .5), a2 = ph - sh * (f2 - .5) + 2.4
    // two texture reads for the programs' eight (each gives every channel; the dust is read without the slice's
    // offset, the same place on the middle slice and the far image, the only crossings the CPU draws)
    const fi = g[q + 15]
    discAll(fi, a2 + K.of, tex, 0); discAll(fi, a1 + K.of, tex, 4)
    if (K.of !== 0) { discAll(fi, a2, tex, 8); discAll(fi, a1, tex, 12) } else { tex[10] = tex[2]; tex[14] = tex[6] }
    const T = mix(tex[0], tex[4], w1), C = mix(tex[1], tex[5], w1), S = mix(tex[3], tex[7], w1), Dd = mix(tex[10], tex[14], w1)
    const c = ss(.32, .78, C), du = g[q + 7] * ss(.56, .72, Dd)
    const tau = min(2.6, (g[q + 8] * (.35 + c) + 2.6 * du) * (K.tw + 1.2 * K.md * (1 - hi))), pass = exp(0 - tau)
    const cl = F.g1 >= 0 ? clumpOf(F, r, ph, om) : 0
    // the ink
    const th = ss(.16, .7, T), bo = g[q + 9], env = g[q + 5]
    const fire = (.03 + 3.1 * th * th * (.6 + .9 * ss(.2, .8, C))) * (1 - .75 * bo) + ((.04 + 1.7 * pow(c, 1.5)) * (.12 + 2.1 * th * th) + 2.2 * S * c) * .9 * bo
    const ck = F.g1 >= 0 ? cl * (.1 + 2 * T * T * T) * g[q + 10] * 4 * wt * g[q + 13] : 0
    L = env * fire * (1 - .92 * du) + g[q + 6] + ck + L * pass
    // the red
    const base = R + K.lw * ringR
    if (!lk) { R = base; continue }
    const er = g[q + 11] === 0 ? 0 : g[q + 11] * pow(ss(.4, .8, T), 1.6) * (.7 + 1.8 * S) * g[q + 12] * 4.5 * wt
    const cr = F.g1 >= 0 ? cl * (.1 + 2 * T * T * T) * g[q + 10] * 6 * wt * g[q + 14] : 0
    R = er + cr + base * pass
  }
  const z = max(L - .02, 0) * .9, ink = min(1, z * (1 + .2 * z) / (1 + z)) * (1 - ss(.03, .15, g[s + 5]))
  const qi = ink === 0 ? 0 : hi > .5 ? (ink < .26 ? .503 * pow(ink, .49) : ink) : ink < .467 ? .697 * pow(ink, .5265) : ink
  const zr = max(R - .02, 0) * 1.1, red = min(1, zr * (1 + .2 * zr) / (1 + zr)), qr = red === 0 ? 0 : red < .467 ? .697 * pow(red, .5265) : red
  out[0] = qi * (+(qi > FLOOR)); out[1] = qr * (+(qr > FLOOR))
  return out
}

const one = new Float64Array(GEO)
/** Both programs at (u, v): the ink and the red, as the IR gives them. */
export function holeAt(u: number, v: number, t: number, D: Record<string, number>, out: [number, number]): [number, number] {
  geoOf(u, v, D.incl, D.hi, one, 0)
  return shade(one, 0, frameOf(t, D), D.hi, out)
}

const inWindow = (v: number) => v * (SUB_ROWS - 1) <= ROWS - .5
const CELLS = COLS * SUB_ROWS
/** The tilt-only part of every lattice cell, for the tilt and ring width `geoKey`; `geoAt` holds each cell's u, v. */
const geo = new Float64Array(CELLS * GEO), geoAt = new Float64Array(CELLS * 2).fill(NaN)
let geoKey = '', built = 0
/** Cells whose tilt-only part has been worked out so far (the checks count them). */
export const geoCount = () => built
/**
 * The ink and red fields for one frame's (t, data). Both hand the sampler their lattice as `cells` (the values the
 * field gives there), filled together on the first read: no call per cell, and nothing at all on the GPU path. A
 * point off the lattice is worked out whole.
 */
export function holeFields(t: number, D: Record<string, number>): { ink: Field; edge: Field } {
  const F = frameOf(t, D), hi = D.hi, pair: [number, number] = [0, 0], key = `${D.incl} ${hi} ${discRow(18)}`
  if (key !== geoKey) { geoKey = key; geoAt.fill(NaN) }
  /** The cell's offset into `geo`, its tilt-only part worked out if it wasn't; -1 off the lattice. */
  const at = (u: number, v: number) => {
    const i = Math.round(v * (SUB_ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
    if (!(i >= 0 && i < CELLS)) return -1
    if (geoAt[2 * i] !== u || geoAt[2 * i + 1] !== v) {
      if (geoAt[2 * i] === geoAt[2 * i]) return -1 // a point off the lattice, in a cell the lattice point holds
      geoOf(u, v, D.incl, hi, geo, i * GEO); geoAt[2 * i] = u; geoAt[2 * i + 1] = v; built++
    }
    return i * GEO
  }
  const point = (u: number, v: number, k: 0 | 1) => {
    if (!inWindow(v)) return 0
    const o = at(u, v)
    if (o >= 0) return shade(geo, o, F, hi, pair)[k]
    geoOf(u, v, D.incl, hi, one, 0)
    return shade(one, 0, F, hi, pair)[k]
  }
  const ink: Field = (u, v) => point(u, v, 0), edge: Field = (u, v) => point(u, v, 1)
  // the lattice (`centres`, the sampler's own cell centres) in one pass; rows below the window stay 0
  let cells: [Float64Array, Float64Array] | null = null
  const fill = () => {
    const us = centres(COLS), vs = centres(SUB_ROWS), a = new Float64Array(CELLS), b = new Float64Array(CELLS)
    for (let r = 0; r < SUB_ROWS && inWindow(vs[r]); r++) for (let c = 0; c < COLS; c++) {
      const o = at(us[c], vs[r]), k = r * COLS + c
      if (o < 0) { geoOf(us[c], vs[r], D.incl, hi, one, 0); shade(one, 0, F, hi, pair) } else shade(geo, o, F, hi, pair)
      a[k] = pair[0]; b[k] = pair[1]
    }
    return (cells = [a, b])
  }
  const cellsOf = (k: 0 | 1): FieldCells => ({ cols: COLS, rows: SUB_ROWS, data: (cells ?? fill())[k] })
  Object.defineProperty(ink, 'cells', { get: () => cellsOf(0) })
  Object.defineProperty(edge, 'cells', { get: () => cellsOf(1) })
  return { ink, edge }
}
