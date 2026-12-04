/**
 * LIVE · AURORA (#532): the scene, painted on a 2-cell lattice (72 sites across, `SR` rows from card row `Y0`).
 *
 * A curtain is a ribbon hanging from a sharp, bright lower hem. Each ribbon is sampled along its length; every sample
 * lights a column from its hem upward: the hem itself is the brightest line, and above it the rays rise as vertical
 * streaks that fade slowly with height. Rays differ in brightness (each flickers slowly between hashed levels) more
 * than in height, so the curtain reads as one sheet, not a row of bars. Where the ribbon folds back on itself the eye
 * looks along it, so more samples land in the same columns and the fold shows as a brighter streak (light adds up
 * along the line of sight, capped). The rays drift and the folds travel along the ribbon. The summed light is tone
 * mapped (1 − e^−x), so a fold brightens without blowing out.
 *
 * Kp sets the look. A quiet night is a clear, low, steady arc over the peaks with a few faint rays. From about Kp 3 a
 * second curtain hangs in front, higher, with longer and brighter rays and deeper folds, and from Kp 5 it fills most of
 * the sky; as Kp climbs its hem rises and it reaches across the whole sky. From Kp 6- the tops of the rays turn red
 * (oxygen high up): the board's one red, and only then.
 *
 * Under the sky: a range of dark silhouettes, drawn only by its snow-lit ridge lines and a few lit gullies (brighter
 * as Kp rises), and a still lake that mirrors the range and the curtain a step dimmer, broken by slow ripple rows.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { dexp, dsin, TAU } from '../../engine/noise/dmath'

/** Lattice pitch (cells), the scene's first card row, sites across and scene rows. */
export const K = 2, Y0 = 9, LC = 72, SR = 43
/** Lattice rows of the card from Y0 (what the sampler sees); rows past the scene stay dark. */
const LR = Math.floor((144 - Y0) / K)
/** The shore row: land above, lake below. */
export const SHORE = 31
const G = new Float32Array(LC * SR), R = new Float32Array(LC * SR), OUT = new Float32Array(LC * LR), TONE = new Uint8Array(LC * LR)
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6

// ── the land ────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * A profile from hand-placed peaks [column, crest row, left half-width, right half-width] over a floor row (the
 * highest peak wins), roughened by two octaves of noise so the ridges break into crags and notches.
 */
type Peak = readonly [c: number, r: number, wl: number, wr: number]
function profile(peaks: readonly Peak[], floor: number, seed: number, crag: number): Float32Array {
  const out = new Float32Array(LC)
  for (let i = 0; i < LC; i++) {
    let top = floor
    for (const [c, r, wl, wr] of peaks) { const d = Math.abs(i - c) / (i < c ? wl : wr); top = Math.min(top, r + (floor - r) * Math.min(1, d ** 1.2)) }
    const n = .65 * valueNoise2(i / 3.3, 0, seed) + .35 * valueNoise2(i / 1.3, 1, seed)
    out[i] = Math.round(top + crag * (n - .5) * (floor - top) / 6)
  }
  return out
}
/** The range: a tall peak left of centre with a long right shoulder, a lower summit right of centre, small ones at the ends. */
const PEAKS: readonly Peak[] = [[14, 19, 10, 14], [31, 24, 5, 6], [50, 21, 9, 11], [63, 24, 4, 7], [2, 25, 4, 5], [71, 25, 5, 4]]
export const RANGE = profile(PEAKS, SHORE, 5321, 3)
/**
 * Snow, the only light on the dark range: the ridge line (joined down steep steps, so it reads as one line), brighter
 * on the faces turned left toward the big peak, and a few gullies running down from the crest on the high peaks.
 */
const SNOW = new Float32Array(LC * SHORE)
for (let i = 0; i < LC; i++) {
  const top = RANGE[i], high = SHORE - top
  if (high < 2) continue
  const l = RANGE[Math.max(0, i - 1)], r = RANGE[Math.min(LC - 1, i + 1)], face = r > l ? 1 : r < l ? .6 : .8
  const step = Math.max(0, Math.max(l, r) - top - 1)
  for (let d = 0; d <= step && top + d < SHORE; d++) SNOW[(top + d) * LC + i] = (d ? .8 : 1) * face * (high > 4 ? 1 : .6)
  // a small snowfield under the crest on the lit face of each high summit
  for (const [c, r, wl] of PEAKS) if (SHORE - r > 8 && i < c && i > c - .45 * wl) {
    const deep = 1 + Math.round(2.2 * (1 - (c - i) / (.45 * wl)) + valueNoise2(i / 1.2, 4, 5326) - .5)
    for (let d = step + 1; d <= step + deep && top + d < SHORE; d++) SNOW[(top + d) * LC + i] = Math.max(SNOW[(top + d) * LC + i], .7 - .1 * (d - step))
  }
  // gullies: on the high peaks, a streak down from the crest every few columns
  if (high > 6 && valueNoise2(i / 1.4, 2, 5324) > .58) {
    const len = 2 + Math.floor(4 * hash01(i, 5325) * (high / 12))
    for (let d = step + 1; d <= step + len && top + d < SHORE; d++) SNOW[(top + d) * LC + i] = Math.max(SNOW[(top + d) * LC + i], .5 * face * (1 - (d - step) / (len + 1.5)))
  }
}

// ── the sky ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Stars: [col, row, brightness], spaced out, well above the range. */
const STARS: [number, number, number][] = []
for (let k = 0; STARS.length < 26 && k < 500; k++) {
  const i = Math.floor(LC * hash01(k, 91)), j = Math.floor(22 * hash01(k, 92)), b = .3 + .7 * hash01(k, 93) ** 2
  if (j < RANGE[i] - 4 && !STARS.some(([x, y]) => Math.abs(x - i) + Math.abs(y - j) < 5)) STARS.push([i, j, b])
}

export interface Look {
  /** Kp, 0 to 9 (eased by the card while it scrubs). */
  kp: number
}
/**
 * One curtain: samples along it, hem row and bow, ray length (rows to fall to 1/e), brightness, fold depth, reach,
 * phase seed, rays, speed, how much the rays stand out from the sheet, red.
 */
interface Curtain { n: number; base: number; bow: number; wave: number; h: number; a: number; fold: number; s0: number; s1: number; seed: number; rays: number; speed: number; contrast: number; glow: number; hemW: number; hemA?: number; red: number }
const FOLD = 2.2
/** Red shows from Kp 6- (5.67). */
export const RED_KP = 5.6
/** The curtains Kp asks for (back first): the low arc always, the tall curtain in front from about Kp 3. */
function curtains(kp: number): Curtain[] {
  const q = clamp((kp - 1) / 7), red = kp >= RED_KP ? .6 + .4 * clamp((kp - RED_KP) / 3) : 0
  // the tall curtain takes over from the arc as Kp rises
  const front = smoothstep(.2, .5, q)
  const out: Curtain[] = [{ n: 220, base: 19 - 1.5 * q, bow: 2.6, wave: 1.2, h: 2.6 + 3 * q, a: (.95 + .25 * q) * (1 - .55 * front), fold: .8 + 1.6 * q, s0: -.1, s1: 1.1, seed: 11.3, rays: 18, speed: .5, contrast: .6 + .3 * q, glow: .24 - .04 * front, hemW: .8, red: 0 }]
  if (front > 0) out.push({ n: 340, base: 16.5 - 4.5 * q, bow: 3.2, wave: 3.2, h: 4 + 9 * q, a: (.6 + .8 * q) * front, fold: 2 + 4 * q, s0: .14 - .3 * q, s1: .86 + .3 * q, seed: 23.7, rays: 15, speed: 1, contrast: .95, glow: 0, hemW: 1.5, hemA: 2.2, red })
  return out
}
/** Paint one curtain at time t into G and R. */
function curtain(c: Curtain, t: number) {
  const span = LC + 8, w = span / c.n
  for (let n = 0; n <= c.n; n++) {
    const s = -.06 + 1.12 * (n / c.n)
    const reach = smoothstep(c.s0, c.s0 + .16, s) * (1 - smoothstep(c.s1 - .16, c.s1, s))
    if (reach <= 0) continue
    // the ribbon's path across the sky: two waves travelling along it; where they turn it back, the curtain folds
    const ph = c.seed + t * .045 * c.speed
    const a1 = TAU * (2.2 * s + ph), a2 = TAU * (4.7 * s - 1.4 * ph + .3)
    const x = -4 + span * s + c.fold * (dsin(a1) + .4 * dsin(a2))
    // how fast the ribbon crosses the sky here: near a fold it barely moves, so its samples pile up in a few columns;
    // each sample's share is capped so a fold is at most `FOLD` times as bright as a flat stretch
    const dx = Math.abs(span + c.fold * TAU * (2.2 * dsin(a1 + TAU / 4) + .4 * 4.7 * dsin(a2 + TAU / 4)))
    const pile = Math.min(1, (FOLD * dx) / span)
    // the hem: an arc (higher in the middle) bent by two slow waves
    const yb = c.base + c.bow * (2 * s - 1) ** 2 + c.wave * (dsin(TAU * (1.3 * s + .6 * ph + .2)) + .4 * dsin(TAU * (3.9 * s - ph)))
    // rays: one per unit of u along the ribbon, each a narrow bump with its own brightness that flickers slowly
    // (eased between hashed levels); they drift along the ribbon
    const u = s * c.rays + t * .16 * c.speed, kr = Math.floor(u), f = u - kr, ft = t * .3 + hash01(kr, 5, c.seed) * 4, k0 = Math.floor(ft)
    const lv = hash01(kr, k0, c.seed) + (hash01(kr, k0 + 1, c.seed) - hash01(kr, k0, c.seed)) * smoothstep(0, 1, ft - k0)
    const rk = (.25 + .75 * lv * lv) * dexp(-(((f - .5) / .22) ** 2))
    const ray = (1 - c.contrast) * .5 + c.contrast * 2.3 * rk
    const amp = c.a * reach * w * pile * (.75 + .25 * valueNoise2(s * 3 + t * .03, c.seed, 7102))
    // the hem is bright everywhere, a little brighter under a strong ray
    const hem = (c.hemA ?? 1.5) * (.75 + .25 * lv)
    // a ray's length varies a little, never enough to read as a row of bars
    const h = c.h * (.85 + .3 * hash01(kr, 7, c.seed))
    const top = Math.max(0, Math.floor(yb - 3.2 * h)), bottom = c.glow ? SHORE - 1 : Math.min(SHORE - 1, Math.ceil(yb + 2))
    if (top > bottom) continue
    // spread over the two nearest columns, so a fold is a streak, not a one-site spike
    const x0 = Math.floor(x), fx = x - x0, w0 = x0 >= 0 && x0 < LC ? 1 - fx : 0, w1 = x0 + 1 >= 0 && x0 + 1 < LC ? fx : 0
    // walking up from the bottom row, d (rows over the hem) grows by one a row, so the ray's fall-off is a running
    // product; below the hem the light stops sharply
    const fr = dexp(-1 / h), redFrom = .3 * h, redTo = .95 * h
    let d = yb - bottom, body = -1
    for (let j = bottom; j >= top; j--, d++) {
      let g: number, pr = 0
      // under the hem the light stops sharply; the low arc leaves a faint glow down to the horizon behind the range
      if (d < 0) g = amp * (hem * dexp(2.4 * d) + c.glow * smoothstep(-1, -2.5, d))
      else {
        if (body < 0) body = dexp(-d / h)
        const lift = body * ray
        g = amp * (hem * dexp(-d * d / c.hemW) + lift)
        body *= fr
        if (c.red > 0 && d > redFrom) {
          const m = c.red * smoothstep(redFrom, redTo, d)
          pr = amp * lift * m * 1.9
          g -= amp * lift * m * .85
        }
      }
      const row = j * LC + x0
      if (w0) { G[row] += g * w0; if (pr > 0) R[row] += pr * w0 }
      if (w1) { G[row + 1] += g * w1; if (pr > 0) R[row + 1] += pr * w1 }
    }
  }
}

/** Paint the scene at time t for Kp. */
export function paintSky(t: number, look: Look) {
  G.fill(0); R.fill(0); OUT.fill(0); TONE.fill(0)
  const kp = clamp(look.kp, 0, 9), q = clamp((kp - 1) / 7)
  for (const c of curtains(kp)) curtain(c, t)
  // the sky tone mapped; the range dark but for its snow, lit by the aurora (brighter as Kp rises)
  const lit = .6 + .5 * q
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) {
    const k = j * LC + i
    if (j >= RANGE[i]) { G[k] = SNOW[k] * lit; R[k] = 0 }
    // the sky fades a little toward the top of the card, so the rays die away instead of running into the label
    else { const top = .55 + .45 * smoothstep(0, 10, j); G[k] = 1 - dexp(-1.35 * top * G[k]); R[k] = 1 - dexp(-1.35 * top * R[k]) }
  }
  // the lake, from the sky before the stars: mirrored about the shore, squeezed, dimmer; each row sways sideways on
  // a slow swell, and a few darker ripple rows travel down toward the viewer
  const roll = t * .5
  for (let j = SHORE; j < SR; j++) {
    const z = j - SHORE + .5, sj = Math.floor(SHORE - .5 - z * 2.6)
    if (sj < 0) continue
    const sway = Math.round(.9 * dsin(TAU * (t * .12 + j * .31)) + .5 * dsin(TAU * (t * .07 - j * .53)))
    const rip = (((j - roll) % 3.4) + 3.4) % 3.4, dark = rip < 1 ? .4 + .6 * rip : 1
    const dim = .7 * dark * (1 - .25 * (z / (SR - SHORE)))
    for (let i = 0; i < LC; i++) {
      const si = Math.max(0, Math.min(LC - 1, i + sway)), src = sj * LC + si
      // the range mirrors as a dark shape, its snow only a glint; the red fringe stays in the sky
      settle(i, j, G[src] * (sj >= RANGE[si] ? dim * .45 : dim), 0)
    }
  }
  // stars where the sky stays dark, twinkling slowly
  for (const [i, j, b] of STARS) {
    const k = j * LC + i
    if (G[k] < .15) G[k] = Math.max(G[k], b * (.75 + .25 * dsin(TAU * (t * .21 + hash01(i, j, 94)))))
  }
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) {
    const k = j * LC + i
    if (j >= RANGE[i]) { const v = G[k]; if (v > .05) { OUT[k] = .35 + .6 * clamp(v); TONE[k] = v > .55 ? IDLE : v > .3 ? MID : FAINT } continue }
    settle(i, j, G[k], R[k])
  }
}
/** A site's value and tone from its light: the red wins where it outshines the white. */
function settle(i: number, j: number, g: number, r: number) {
  const k = j * LC + i
  if (r > .16 && r > 1.1 * g) { OUT[k] = .3 + .7 * clamp(r * 1.1); TONE[k] = r > .5 ? RED : DIM; return }
  if (g < .13) return
  OUT[k] = .3 + .7 * clamp(g)
  TONE[k] = g > .8 ? VALUE : g > .52 ? IDLE : g > .26 ? MID : FAINT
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
