/**
 * LIVE · AURORA (#532): the scene, painted on a 2-cell lattice (72 sites across, `SR` rows from card row `Y0`), in
 * three bands: the sky with the curtain, a range of mountains, and a lake that mirrors both.
 *
 * The curtain hangs from a hem: a wavy curve across the sky that folds as two slow waves travel along it. Above the
 * hem the rays rise as vertical streaks packed side by side, each with its own brightness (it flickers slowly) and its
 * own height, fading upward. The hem is the brightest line, and it brightens again where it bends steeply, since there
 * the eye looks along the curtain. Kp sets how high the hem sits, how far the waves fold it, and how tall and bright
 * the rays are: a quiet night is a thin, low arc just over the peaks with short rays; by Kp 5 the rays fill the sky.
 * From Kp 6- the tops of the rays turn red (oxygen high up): the board's one red, and only then.
 *
 * The range is a solid mass of faint dots, darker than the lit sky behind it, with a lit snow ridgeline and a few snow
 * patches (brighter as Kp rises, since the aurora lights them). Below a dark shoreline row, the lake is the scene
 * flipped and squeezed, a step dimmer, with ripple rows travelling toward the viewer and a slow sideways sway.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { dexp, dsin, TAU } from '../../engine/noise/dmath'

/** Lattice pitch (cells), the scene's first card row, sites across and scene rows. */
export const K = 2, Y0 = 9, LC = 72, SR = 44
/** Lattice rows of the card from Y0 (what the sampler sees); rows past the scene stay dark. */
const LR = Math.floor((144 - Y0) / K)
/** The range's foot (its last row), the shoreline row (dark) and the lake's first row. */
export const FOOT = 31, SHORE = FOOT + 1, LAKE = SHORE + 1
const G = new Float32Array(LC * SR), R = new Float32Array(LC * SR), OUT = new Float32Array(LC * LR), TONE = new Uint8Array(LC * LR)
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6

// ── the land ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A profile from hand-placed peaks [column, crest row, left half-width, right half-width], roughened into crags. */
type Peak = readonly [c: number, r: number, wl: number, wr: number]
function profile(peaks: readonly Peak[], floor: number, seed: number, crag: number): Float32Array {
  const out = new Float32Array(LC)
  for (let i = 0; i < LC; i++) {
    let top = floor
    for (const [c, r, wl, wr] of peaks) { const d = Math.abs(i - c) / (i < c ? wl : wr); top = Math.min(top, r + (floor - r) * Math.min(1, d ** 1.15)) }
    const n = .65 * valueNoise2(i / 3.3, 0, seed) + .35 * valueNoise2(i / 1.3, 1, seed)
    out[i] = Math.round(top + crag * (n - .5) * (floor - top) / 6)
  }
  return out
}
/** The range: a tall peak left of centre with a long right shoulder, a second summit right of centre, lower ones between. */
const PEAKS: readonly Peak[] = [[15, 17, 11, 13], [33, 22, 6, 6], [51, 19, 10, 11], [64, 22, 5, 7], [3, 23, 5, 6], [71, 23, 5, 4]]
export const RANGE = profile(PEAKS, FOOT + 1, 5321, 2.6)
/** Snow on the range: the ridgeline (joined down steep steps) and a few patches on the faces turned left. */
const SNOW = new Float32Array(LC * SHORE)
for (let i = 0; i < LC; i++) {
  const top = RANGE[i], high = SHORE - top
  if (high < 3) continue
  const l = RANGE[Math.max(0, i - 1)], r = RANGE[Math.min(LC - 1, i + 1)], face = r > l ? 1 : r < l ? .7 : .85
  const step = Math.max(0, Math.max(l, r) - top - 1)
  for (let d = 0; d <= step; d++) SNOW[(top + d) * LC + i] = face * (high > 8 ? 1 : .75)
  // patches: on the high faces turned left, a few blots below the ridge
  if (high > 9 && face === 1) for (let d = step + 2; d < Math.min(high - 3, step + 9); d++) {
    if (valueNoise2(i / 2.1, d / 1.6, 5326) > .64) SNOW[(top + d) * LC + i] = .55
  }
}

// ── the sky ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Stars: [col, row, brightness], spaced out, above the range. */
const STARS: [number, number, number][] = []
for (let k = 0; STARS.length < 22 && k < 500; k++) {
  const i = Math.floor(LC * hash01(k, 91)), j = Math.floor(16 * hash01(k, 92)), b = .35 + .65 * hash01(k, 93) ** 2
  if (j < RANGE[i] - 3 && !STARS.some(([x, y]) => Math.abs(x - i) + Math.abs(y - j) < 5)) STARS.push([i, j, b])
}

export interface Look {
  /** Kp, 0 to 9 (eased by the card while it scrubs). */
  kp: number
}
/** Red shows from Kp 6- (5.67). */
export const RED_KP = 5.6
/** The ray spacing (sites) and how fast the rays drift along the curtain (sites a second). */
const RAY = 2.3, DRIFT = .35

/** Paint the curtain for Kp at time t into G (white light) and R (the red fringe). */
function curtain(kp: number, t: number) {
  const q = clamp((kp - 1) / 7), red = kp >= RED_KP ? .6 + .4 * clamp((kp - RED_KP) / 3) : 0
  // the hem: high in the middle, folded by two travelling waves that deepen with Kp
  const base = 14.5 - 5 * q, bow = 2.2, a1 = .7 + 2.4 * q, a2 = .25 + 1 * q
  const H = 1.5 + 11 * q, hemA = 1 + .4 * q, rayA = .5 + 1.6 * q
  let prev = 0
  for (let i = -1; i < LC; i++) {
    const s = i / (LC - 1)
    const y = base + bow * (2 * s - 1) ** 2 + a1 * dsin(TAU * (s * 2.1 + t * .028)) + a2 * dsin(TAU * (s * 6.3 - t * .05 + .3))
    const slope = Math.abs(y - prev); prev = y
    if (i < 0) continue
    // edge on: where the hem bends steeply the eye looks along the curtain, so it piles up brighter
    const fold = 1 + .9 * clamp(slope / 1.6)
    // the rays: one every RAY sites, drifting; each its own level (eased between hashed ones) and height
    const u = (i + t * DRIFT) / RAY, k = Math.floor(u), f = u - k
    const ft = t * .3 + 4 * hash01(k, 5), k0 = Math.floor(ft)
    const lv = hash01(k, k0, 23) + (hash01(k, k0 + 1, 23) - hash01(k, k0, 23)) * smoothstep(0, 1, ft - k0)
    const bump = dexp(-(((f - .5) / .32) ** 2))
    const ray = rayA * (.18 + .82 * bump * (.25 + .75 * lv)) * fold
    const h = H * (.35 + 1.3 * hash01(k, 7) ** 1.5) * (.8 + .4 * lv)
    const fr = dexp(-1 / h), redFrom = .35 * h, redTo = 1.1 * h
    // walk up from just under the hem
    const bottom = Math.min(FOOT, Math.ceil(y + 2))
    let d = y - bottom, body = -1
    for (let j = bottom; j >= 0; j--, d++) {
      const k2 = j * LC + i
      if (d < 0) { G[k2] += hemA * fold * (dexp(2.6 * d) + .12 * dexp(.7 * d)); continue }
      if (body < 0) body = dexp(-d / h)
      const lift = ray * body
      let g = hemA * fold * dexp(-d * d / .9) + lift
      if (red > 0 && d > redFrom) {
        const m = red * smoothstep(redFrom, redTo, d)
        R[k2] += lift * m * 1.9
        g -= lift * m * .85
      }
      G[k2] += g
      body *= fr
    }
  }
}

/** Paint the scene at time t for Kp. */
export function paintSky(t: number, look: Look) {
  G.fill(0); R.fill(0); OUT.fill(0); TONE.fill(0)
  const kp = clamp(look.kp, 0, 9), q = clamp((kp - 1) / 7)
  curtain(kp, t)
  // tone map the sky (1 − e^−x), so a fold brightens without blowing out
  // (the top rows a little dimmer, so the rays die away under the label)
  for (let j = 0; j < SHORE; j++) {
    const top = .55 + .45 * smoothstep(0, 5, j)
    for (let k = j * LC; k < (j + 1) * LC; k++) { G[k] = 1 - dexp(-1.3 * top * G[k]); R[k] = 1 - dexp(-1.3 * top * R[k]) }
  }
  // stars where the sky stays dark, twinkling slowly
  for (const [i, j, b] of STARS) { const k = j * LC + i; if (G[k] < .12) G[k] = b * (.75 + .25 * dsin(TAU * (t * .21 + hash01(i, j, 94)))) }
  // the range over the sky: a faint solid mass, its snow lit by the aurora
  const snowLit = .65 + .45 * q
  for (let i = 0; i < LC; i++) for (let j = RANGE[i]; j <= FOOT; j++) {
    const k = j * LC + i, sn = SNOW[k]
    if (sn > 0) { G[k] = sn * snowLit; R[k] = 0; put(k, .35 + .6 * clamp(G[k]), G[k] > .8 ? VALUE : G[k] > .5 ? IDLE : MID) }
    else { G[k] = -1; R[k] = 0; put(k, MASS_OUT, FAINT) }
  }
  for (let j = 0; j <= FOOT; j++) for (let i = 0; i < LC; i++) if (j < RANGE[i]) settle(j * LC + i, G[j * LC + i], R[j * LC + i])
  // the lake: the scene flipped about the shoreline and squeezed, a step dimmer; ripple rows travel toward the viewer
  // and each row sways a little; the range's mass mirrors dark, its snow as a glint
  for (let j = LAKE; j < SR; j++) {
    const z = j - LAKE, sj = Math.round(FOOT - z * 2.5)
    if (sj < 0) continue
    const rip = (((z - t * .45) % 3) + 3) % 3, dim = (rip < .9 ? .25 : .62) * (1 - .2 * z / (SR - LAKE))
    const sway = Math.round(.8 * dsin(TAU * (t * .1 + z * .29)) + .4 * dsin(TAU * (t * .06 - z * .47)))
    for (let i = 0; i < LC; i++) {
      const src = sj * LC + Math.max(0, Math.min(LC - 1, i + sway)), g = G[src]
      if (g < 0) { if (rip >= .9) put(j * LC + i, LAKE_MASS, FAINT) } else settle(j * LC + i, g * dim, 0)
    }
  }
}
/** The range's mass: one faint level everywhere, so it reads as a solid shape. */
const MASS_OUT = .42, LAKE_MASS = .3
function put(k: number, out: number, tone: number) { OUT[k] = out; TONE[k] = tone }
/** A sky or lake site's value and tone from its light: the red wins where it outshines the white. */
function settle(k: number, g: number, r: number) {
  if (r > .16 && r > 1.1 * g) { put(k, .35 + .65 * clamp(r * 1.1), r > .5 ? RED : DIM); return }
  if (g < .12) return
  put(k, .3 + .7 * clamp(g), g > .78 ? VALUE : g > .5 ? IDLE : g > .27 ? MID : FAINT)
}

const at = (u: number, v: number) => Math.round(v * (LR - 1)) * LC + Math.round(u * (LC - 1))
const field: Field = (u, v) => OUT[at(u, v)] ?? 0
// only the scene's rows are ever lit: the sampler skips the rest of the lattice
field.bounds = [0, 0, LC - 1, SR - 1]
// the table is the lattice itself, so the sampler reads it directly instead of calling the field per site
field.cells = { data: OUT, cols: LC, rows: LR }
const toneOf = (_: number, u: number, v: number) => TONES[TONE[at(u, v)] ?? 0]
const LAYERS: Layer[] = [{ field, lattice: K, origin: [0, Y0], toneOf }]
/** The painted scene as one lattice layer (a stable field over the tables `paintSky` fills). */
export const skyLayers = (): Layer[] => LAYERS
/** Scene light at lattice site (i, j), for checks. */
export const skyAt = (i: number, j: number): { v: number; tone: Tone | undefined } => ({ v: OUT[j * LC + i], tone: TONES[TONE[j * LC + i]] })
