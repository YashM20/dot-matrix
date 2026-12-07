/**
 * LIVE · AURORA (#532): the scene, painted on a 2-cell lattice (72 sites across, `SR` rows from card row `Y0`), in
 * three bands: the sky with the curtain, a range of mountains, and a lake that mirrors both.
 *
 * The curtain hangs from a hem: a soft glow two or three rows tall, brightest at its sharp bottom edge, on a wavy
 * curve that folds as two slow waves travel along it. Above the hem the rays rise as vertical streaks. A slow noise
 * along the curtain sets how bright and how tall they are, so neighbouring rays group into folds; each ray also
 * flickers slowly on its own. The rays fade upward with soft, ragged tops and die away well below the label. Under the
 * hem a diffuse glow fills the lower sky down to the horizon.
 *
 * Kp sets how high the hem sits, how far the waves fold it, how bright it is, and how tall and bright the rays are. A
 * quiet night is a dim, bowed arc low over the peaks with short rays; by Kp 5 the rays fill the sky. From Kp 6- the
 * ray tops carry a thin red fringe (oxygen high up): the board's one red, and only then.
 *
 * The range is a row of dark cut-outs against the lit lower sky: the glow behind it is dense, the bodies stay unlit,
 * and only broken snow patches on the upper slopes and under the summits are lit (a little brighter as Kp rises,
 * since the aurora lights them), so the edge comes from contrast rather than an outline. Below a dark shoreline row,
 * the lake is the scene flipped and squeezed a little, a step dimmer: the silhouettes mirror dark in the mirrored
 * glow. One row in five is a ripple, with gaps in patches along it, travelling toward the viewer; each row sways.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { dexp, dsin, TAU } from '../../engine/noise/dmath'

/** Lattice pitch (cells), the scene's first card row, sites across and scene rows. */
export const K = 2, Y0 = 9, LC = 72, SR = 47
/** Lattice rows of the card from Y0 (what the sampler sees); rows past the scene stay dark. */
const LR = Math.floor((144 - Y0) / K)
/** The range's foot (its last row), the shoreline row (dark) and the lake's first row. */
export const FOOT = 29, SHORE = FOOT + 1, LAKE = SHORE + 1
/** How much the lake squeezes the scene it mirrors. */
const SQUEEZE = 1.45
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
const PEAKS: readonly Peak[] = [[15, 19, 11, 13], [33, 23, 6, 6], [51, 20, 10, 11], [64, 23, 5, 7], [3, 24, 5, 6], [71, 24, 5, 4]]
export const RANGE = profile(PEAKS, SHORE, 5321, 2.4)
/**
 * Snow on the range: only on the upper slopes (the top third of each peak), broken into patches, plus a small cap
 * under each high summit. The lower ridge stays unlit, so the silhouette comes from the glow behind it.
 */
const SNOW = new Float32Array(LC * SHORE)
for (let i = 0; i < LC; i++) {
  const top = RANGE[i]
  let crest = SHORE, best = Infinity
  for (const [c, r, wl, wr] of PEAKS) { const d = Math.abs(i - c) / (i < c ? wl : wr), at = r + (SHORE - r) * Math.min(1, d ** 1.15); if (at < best) { best = at; crest = r } }
  if (top - crest > .35 * (SHORE - crest) || SHORE - top < 4 || hash01(i, 31) < .25) continue
  const step = Math.max(0, Math.min(2, Math.max(RANGE[Math.max(0, i - 1)], RANGE[Math.min(LC - 1, i + 1)]) - top - 1))
  for (let d = 0; d <= step; d++) SNOW[(top + d) * LC + i] = 1
  for (const [c, r] of PEAKS) if (SHORE - r > 8 && Math.abs(i - c) <= 1) SNOW[(top + step + 1) * LC + i] = .8
}

// ── the sky ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Stars: a few, all alike, spaced out in the upper sky; they show only where the sky stays dark. */
const STARS: [number, number][] = []
for (let k = 0; STARS.length < 12 && k < 500; k++) {
  const i = 2 + Math.floor((LC - 4) * hash01(k, 91)), j = 1 + Math.floor(11 * hash01(k, 92))
  if (!STARS.some(([x, y]) => Math.abs(x - i) + Math.abs(y - j) < 9)) STARS.push([i, j])
}
const STAR = .3

export interface Look {
  /** Kp, 0 to 9 (eased by the card while it scrubs). */
  kp: number
}
/**
 * Red shows from Kp 6-. NOAA writes 6- as 5.67 (and the feed may send 5.666...), so the bar sits a little under it: a
 * tolerance for the rounding, with Kp 5+ (5.33) still clear of it.
 */
export const RED_KP = 5.6
/** The ray spacing (sites) and how fast the rays drift along the curtain (sites a second). */
const RAY = 2.3, DRIFT = .3

/** Paint the curtain and the lower sky's glow for Kp at time t into G (white light) and R (the red fringe). */
function curtain(kp: number, t: number) {
  const q = clamp((kp - 1) / 7), red = kp >= RED_KP ? .5 + .5 * clamp((kp - RED_KP) / 3) : 0
  // the hem: a bowed arc, high in the middle, folded by two travelling waves that deepen with Kp
  const base = 16 - 5 * q, bow = 8 - 4 * q, a1 = .3 + 1.2 * q, a2 = .1 + .5 * q
  const H = 1.5 + 9.5 * q, hemA = .35 + .9 * q, rayA = .25 + 1.3 * q, glowA = .3 + .2 * q
  for (let i = 0; i < LC; i++) {
    const s = i / (LC - 1)
    const y = base + bow * (2 * s - 1) ** 2 + a1 * dsin(TAU * (s * 2.1 + t * .028)) + a2 * dsin(TAU * (s * 6.3 - t * .05 + .3))
    // folds: a slow noise along the curtain sets the rays' brightness and height, so neighbours group together
    const fold = valueNoise2(i / 6 + t * .03, 1.7, 811), tall = valueNoise2(i / 5 - t * .02, 3.1, 812)
    // the rays: one every RAY sites, drifting; each flickers slowly between hashed levels
    const u = (i + t * DRIFT) / RAY, k = Math.floor(u), f = u - k
    const ft = t * .3 + 4 * hash01(k, 5), k0 = Math.floor(ft)
    const lv = hash01(k, k0, 23) + (hash01(k, k0 + 1, 23) - hash01(k, k0, 23)) * smoothstep(0, 1, ft - k0)
    const streak = .06 + dexp(-(((f - .5) / .28) ** 2)) * (.4 + .6 * lv)
    const ray = rayA * (.06 + .94 * smoothstep(.2, .75, fold)) * streak
    const h = H * (.45 + .9 * tall) * (.85 + .3 * hash01(k, 7))
    const hem = hemA * (.35 + .65 * fold)
    const fr = dexp(-1 / h), fh = dexp(-1 / 1.1), redLo = .9 * h, redHi = 1.25 * h, redOut = 1.7 * h
    // under the hem: a sharp bottom edge, then the diffuse glow down to the horizon
    for (let j = Math.min(FOOT, Math.ceil(y)); j <= FOOT; j++) {
      const d = j - y
      G[j * LC + i] += hem * dexp(-3.2 * d) + glowA * (.75 + .25 * smoothstep(y, FOOT, j))
    }
    // above it, walking up: the hem's soft glow and the ray, each a running product
    let d = Math.ceil(y) - 1 - y, body = dexp(d / h), glow = hem * dexp(d / 1.1)
    for (let j = Math.ceil(y) - 1; j >= 0; j--, d--) {
      const k2 = j * LC + i, up = -d, lift = ray * body * smoothstep(1.5, 7, j)
      let g = glow + lift
      if (red > 0 && up > redLo && fold > .45) {
        const m = red * smoothstep(redLo, redHi, up) * (1 - smoothstep(redHi, redOut, up))
        R[k2] += lift * m * 1.6
        g -= lift * m * .9
      }
      G[k2] += g
      body *= fr; glow *= fh
    }
  }
}

/** Paint the scene at time t for Kp. */
export function paintSky(t: number, look: Look) {
  G.fill(0); R.fill(0); OUT.fill(0); TONE.fill(0)
  const kp = clamp(look.kp, 0, 9), q = clamp((kp - 1) / 7)
  curtain(kp, t)
  // tone map (1 − e^−x), so a fold brightens without blowing out; the range is dark but for its snow
  const snowLit = .55 + .15 * q
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) {
    const k = j * LC + i
    if (j >= RANGE[i]) { G[k] = SNOW[k] * snowLit; R[k] = 0; continue }
    G[k] = 1 - dexp(-1.3 * G[k]); R[k] = 1 - dexp(-1.3 * R[k])
  }
  // the lake, from the scene before the stars: flipped about the shoreline, squeezed a little, a step dimmer. One row
  // in five is a ripple, travelling toward the viewer, with gaps only in patches along it; each row sways a little
  for (let j = LAKE; j < SR; j++) {
    const z = j - LAKE, sj = Math.round(FOOT - z * SQUEEZE)
    if (sj < 0) continue
    const ripple = (((z - t * .4) % 5) + 5) % 5 < 1
    const sway = Math.round(.7 * dsin(TAU * (t * .1 + z * .29)) + .4 * dsin(TAU * (t * .06 - z * .47)))
    for (let i = 0; i < LC; i++) {
      if (ripple && valueNoise2(i / 5 + t * .15, z * 1.7, 77) > .42) continue
      const si = Math.max(0, Math.min(LC - 1, i + sway)), src = sj * LC + si
      settle(j * LC + i, G[src] * (sj >= RANGE[si] ? .6 : .72), 0)
    }
  }
  // stars, all alike, only where the sky stays dark
  for (const [i, j] of STARS) { const k = j * LC + i; if (G[k] < .04 && R[k] < .04) G[k] = STAR }
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) settle(j * LC + i, G[j * LC + i], R[j * LC + i])
}
/** A site's value and tone from its light: the red wins where it outshines the white. */
function settle(k: number, g: number, r: number) {
  if (r > .14 && r > g) { OUT[k] = .3 + .5 * clamp(r); TONE[k] = r > .45 ? RED : DIM; return }
  if (g < .12) return
  OUT[k] = .3 + .7 * clamp(g)
  TONE[k] = g > .72 ? VALUE : g > .48 ? IDLE : g > .26 ? MID : FAINT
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
