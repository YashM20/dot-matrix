/**
 * LIVE · AURORA (#532): the scene, painted on a 2-cell lattice (72 sites across, `SR` rows from card row `Y0`).
 *
 * The curtain is a ribbon hanging from a wavy lower edge. Each ribbon is sampled along its length; every sample adds a
 * column of light from its lower edge upward, brightest at the edge and falling off with height, ragged at the top
 * where each ray has its own reach. Where the ribbon folds back on itself the eye looks along it, so more samples land
 * in the same columns and the fold shows as a bright streak (light adds up along the line of sight). The rays drift
 * and flicker slowly; the folds travel along the ribbon. The summed light is tone mapped (1 − e^−x), so a fold
 * brightens without blowing out.
 *
 * Kp sets the look: the lower edge climbs from just over the peaks to high in the sky, the rays grow longer and
 * brighter, the folds deepen, the curtain reaches across the whole sky, and a second, fainter curtain hangs behind it.
 * A quiet night (Kp 1 or 2) still shows a faint, low arc. From Kp 6- the tops of the rays turn red (oxygen high up):
 * the board's one red, and only then.
 *
 * Under the sky: a snowy range lit faintly by the aurora (brighter as Kp rises), a dark spruce shore in front, and a
 * still lake that mirrors the sky and the range a step dimmer, squeezed and broken by slow ripples.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { dexp, dsin, TAU } from '../../engine/noise/dmath'
import { stbn } from '../../engine/halftone/mask'

/** Lattice pitch (cells), the scene's first card row, sites across and scene rows. */
export const K = 2, Y0 = 9, LC = 72, SR = 43
/** Lattice rows of the card from Y0 (what the sampler sees); rows past the scene stay dark. */
const LR = Math.floor((144 - Y0) / K)
/** The shore row: land above, lake below. */
export const SHORE = 34
const G = new Float32Array(LC * SR), R = new Float32Array(LC * SR), OUT = new Float32Array(LC * LR), TONE = new Uint8Array(LC * LR)
const WAVE = new Float64Array(4 * LC)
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
const PEAKS: readonly Peak[] = [[14, 19, 10, 15], [31, 24, 5, 6], [50, 21, 9, 12], [63, 23, 4, 7], [2, 25, 4, 5], [72, 25, 5, 3]]
export const RANGE = profile(PEAKS, 31, 5321, 3.2)
/** The forested shore: low hills under a row of spruces. */
const HILL = profile([[9, 31, 13, 13], [38, 32, 16, 16], [62, 31, 11, 11]], SHORE - 1, 5322, .8)
export const TREE = new Float32Array(HILL)
{
  // spruces: a spire every 2 to 4 sites, 2 to 4 rows over the hill, widening a site every 2 rows
  for (let i = 1; i < LC; i += 2 + Math.floor(3 * hash01(i, 78))) {
    const top = HILL[i] - 1 - Math.floor(3 * hash01(i, 77))
    for (let k = -2; k <= 2; k++) if (i + k >= 0 && i + k < LC) TREE[i + k] = Math.min(TREE[i + k], top + 2 * Math.abs(k))
  }
}
/**
 * Snow: deep caps on the summits that thin toward the shoulders, with a ragged lower edge and streaks down the gullies.
 * The faces turned left (toward the brighter sky over the big peak) are lit; the faces turned right sit in shadow.
 */
const SNOW = new Float32Array(LC * SHORE)
for (let i = 0; i < LC; i++) {
  let depth = 0
  for (const [c, r, wl, wr] of PEAKS) depth = Math.max(depth, (8 - .9 * (r - 19)) * (1 - Math.abs(i - c) / (1.2 * (i < c ? wl : wr))))
  depth += 2.2 * (valueNoise2(i / 1.6, 3, 5324) - .5)
  const slope = RANGE[Math.min(LC - 1, i + 1)] - RANGE[Math.max(0, i - 1)], face = slope > 0 ? 1 : slope < 0 ? .55 : .8
  for (let d = 0; RANGE[i] + d < SHORE; d++) {
    const streak = valueNoise2(i / 1.1, d / 3.5, 5325) > .62 ? 1 : 0
    if (d >= depth + 4 * streak) break
    SNOW[(RANGE[i] + d) * LC + i] = (d < 1 ? .7 : .6 - .04 * d) * face
  }
}

// ── the sky ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Stars: [col, row, brightness], spaced out, well above the range. */
const STARS: [number, number, number][] = []
for (let k = 0; STARS.length < 24 && k < 500; k++) {
  const i = Math.floor(LC * hash01(k, 91)), j = Math.floor(24 * hash01(k, 92)), b = .3 + .7 * hash01(k, 93) ** 2
  if (j < RANGE[i] - 4 && !STARS.some(([x, y]) => Math.abs(x - i) + Math.abs(y - j) < 5)) STARS.push([i, j, b])
}

export interface Look {
  /** Kp, 0 to 9 (eased by the card while it scrubs). */
  kp: number
}
/** One curtain: samples along it, lower edge row and bow, ray height, brightness, fold depth, reach, phase seed, rays, speed, red. */
interface Curtain { n: number; base: number; bow: number; h: number; a: number; fold: number; s0: number; s1: number; seed: number; rays: number; speed: number; red: number }
const N = 360, FOLD = 2.2
/** Red shows from Kp 6- (5.67). */
export const RED_KP = 5.6
/** The curtains Kp asks for (back first). */
function curtains(kp: number): Curtain[] {
  const q = clamp((kp - 1) / 7), red = kp >= RED_KP ? .6 + .4 * clamp((kp - RED_KP) / 3) : 0
  const out: Curtain[] = []
  const back = smoothstep(.2, .55, q)
  if (back > 0) out.push({ n: 200, base: 12 - 6 * q, bow: 3, h: 2.5 + 4.5 * q, a: .38 * back, fold: 1.5 + 3 * q, s0: .02, s1: .98, seed: 11.3, rays: 17, speed: .6, red: red * .8 })
  out.push({ n: N, base: 16.5 - 7.5 * q, bow: 4.5 - 1.5 * q, h: 3 + 7 * q, a: .75 + .9 * q, fold: 1 + 2.4 * q, s0: .16 - .3 * q, s1: .84 + .3 * q, seed: 23.7, rays: 22, speed: 1, red })
  return out
}
/** Paint one curtain at time t into G and R. */
function curtain(c: Curtain, t: number, q: number) {
  const span = LC + 8, w = span / c.n, contrast = .45 + .55 * q
  for (let n = 0; n <= c.n; n++) {
    const s = -.06 + 1.12 * (n / c.n)
    const reach = smoothstep(c.s0, c.s0 + .18, s) * (1 - smoothstep(c.s1 - .18, c.s1, s))
    if (reach <= 0) continue
    // the ribbon's path across the sky: two waves travelling along it; where they turn it back, the curtain folds
    const ph = c.seed + t * .045 * c.speed
    const a1 = TAU * (2.2 * s + ph), a2 = TAU * (4.7 * s - 1.4 * ph + .3)
    const x = -4 + span * s + c.fold * (dsin(a1) + .4 * dsin(a2))
    // how fast the ribbon crosses the sky here: near a fold it barely moves, so its samples pile up in a few columns;
    // each sample's share is capped so a fold is at most `FOLD` times as bright as a flat stretch
    const dx = Math.abs(span + c.fold * TAU * (2.2 * dsin(a1 + TAU / 4) + .4 * 4.7 * dsin(a2 + TAU / 4)))
    const pile = Math.min(1, (FOLD * dx) / span)
    const yr = 1.4 * (valueNoise2(s * c.rays * 1.3, 9, c.seed) - .5)
    const yb = yr + c.base + c.bow * (2 * s - 1) ** 2 + 2.2 * dsin(TAU * (1.3 * s + .6 * ph + .2)) + .9 * dsin(TAU * (3.9 * s - ph))
    // rays: one per unit of u along the ribbon, each a narrow bump with its own brightness that flickers slowly
    // (eased between hashed levels); they drift along the ribbon, and each reaches its own height
    const u = s * c.rays + t * .16 * c.speed, kr = Math.floor(u), f = u - kr, ft = t * .35 + hash01(kr, 5, c.seed) * 4, k0 = Math.floor(ft)
    const lv = hash01(kr, k0, c.seed) + (hash01(kr, k0 + 1, c.seed) - hash01(kr, k0, c.seed)) * smoothstep(0, 1, ft - k0)
    const bump = dexp(-(((f - .5) / .24) ** 2)), rk = (.15 + .85 * lv * lv) * bump
    const tex = (1 - contrast) * .7 + contrast * (.04 + 1.9 * rk)
    const big = .55 + .45 * valueNoise2(s * 3 + t * .03, c.seed, 7102)
    const amp = 2.5 * c.a * reach * big * w * pile
    const h = c.h * (.45 + 1.1 * hash01(kr, 7, c.seed))
    const top = Math.max(0, Math.floor(yb - 4.5 * h)), bottom = Math.min(SHORE - 1, Math.ceil(yb + 6))
    if (top > bottom) continue
    // spread over the two nearest columns, so a fold is a streak, not a one-site spike
    const x0 = Math.floor(x), fx = x - x0, w0 = x0 >= 0 && x0 < LC ? 1 - fx : 0, w1 = x0 + 1 >= 0 && x0 + 1 < LC ? fx : 0
    // walking up from the bottom row, d (rows over the lower edge) grows by one a row, so each exponential is a
    // running product: below the edge a quick fade; above it the bright lower border, then a fall-off with height
    const lit = .4 + .6 * tex, f1 = dexp(-2 / h), f2 = dexp(-1 / (1.4 * h)), fr = dexp(-1 / (1.3 * h)), redAt = .9 * h + 1
    let d = yb - bottom, below = d < 0 ? dexp(d * 1.3) : 0, spill = d < 0 ? .05 * dexp(d / 4) : 0, e1 = -1, e2 = 0, er = -1
    for (let j = bottom; j >= top; j--, d++) {
      let g: number, pr = 0
      if (d < 0) { g = amp * (.55 * below * (tex + lit) + spill * tex); below *= 3.6693; spill *= 1.2840 }
      else {
        if (e1 < 0) { e1 = dexp(-d / (.5 * h)); e2 = dexp(-d / (1.4 * h)) }
        g = amp * ((.8 * e1 + .3 * e2) * tex + (d < 3.5 ? .5 * dexp(-d * d / 1.6) * lit : 0))
        e1 *= f1; e2 *= f2
        const dr = d - redAt
        if (c.red > 0 && dr > 0) {
          if (er < 0) er = dexp(-dr / (1.3 * h))
          pr = c.red * smoothstep(0, 2, dr) * er * tex * amp * 1.3
          er *= fr
        }
      }
      const row = j * LC + x0
      if (w0) { G[row] += g * w0; if (pr > 0) R[row] += pr * w0 }
      if (w1) { G[row + 1] += g * w1; if (pr > 0) R[row + 1] += pr * w1 }
    }
  }
}

/** Is card cell (x, y) inside a readout box, and how far in (0 at its soft edge, 1 inside)? */
function under(boxes: readonly Box[], x: number, y: number) {
  let m = 0
  for (const [x0, y0, x1, y1] of boxes) m = Math.max(m, Math.min(smoothstep(x0 - 4, x0, x), smoothstep(x1 + 4, x1, x), smoothstep(y0 - 4, y0, y), smoothstep(y1 + 4, y1, y)))
  return m
}
export type Box = [x0: number, y0: number, x1: number, y1: number]
/** Paint the scene at time t for Kp; the sky dims under the `quiet` boxes [x0, y0, x1, y1] (card cells) where text sits. */
export function paintSky(t: number, look: Look, quiet: readonly Box[] = []) {
  G.fill(0); R.fill(0); OUT.fill(0); TONE.fill(0)
  const kp = clamp(look.kp, 0, 9), q = clamp((kp - 1) / 7)
  for (const c of curtains(kp)) curtain(c, t, q)
  const lit = .5 + .7 * q
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) {
    const k = j * LC + i
    if (j >= TREE[i]) { G[k] = 0; R[k] = 0 } // the dark shore
    else if (j >= RANGE[i]) { G[k] = SNOW[k] * lit; R[k] = 0 } // snow caps, lit by the sky
    // the sky: the curtains tone mapped, the faintest spill dropped so the gaps between rays stay dark, dimmer toward the top
    else G[k] = 1 - dexp(-1.3 * Math.max(0, G[k] * (.5 + .5 * smoothstep(0, 9, j)) - .05))
  }
  // the lake first, from the sky without stars or readouts: mirrored about the shore, squeezed, dimmer, rippled
  // sin(a + b) = sin a cos b + cos a sin b: the waves' column and row parts in tables, not a sine per site
  for (let i = 0; i < LC; i++) { const a = TAU * (t * .09 + i * .045), b = TAU * (i * .015 - t * .1); WAVE[i] = dsin(a); WAVE[LC + i] = dsin(a + TAU / 4); WAVE[2 * LC + i] = dsin(b); WAVE[3 * LC + i] = dsin(b + TAU / 4) }
  for (let j = SHORE; j < SR; j++) {
    const z = j - SHORE + .5, sj = Math.floor(SHORE - z * 3)
    if (sj < 0) continue
    const sway = .8 * dsin(TAU * (t * .15 + j * .37)), a = TAU * j * .21, sa = dsin(a), ca = dsin(a + TAU / 4), b = TAU * j * .43, sb = dsin(b), cb = dsin(b + TAU / 4)
    for (let i = 0; i < LC; i++) {
      const shift = Math.round(sway + .6 * (WAVE[i] * ca + WAVE[LC + i] * sa))
      const si = Math.max(0, Math.min(LC - 1, i + shift)), src = sj * LC + si
      const ripple = .7 + .3 * (sb * WAVE[3 * LC + i] + cb * WAVE[2 * LC + i])
      const v = G[src] * .8 * ripple, r = R[src] * .7 * ripple
      if (v < .1 + .25 * stbn(i, j, 3) * (z / (SR - SHORE))) continue
      settle(i, j, v, r)
    }
  }
  // stars where the sky stays dark, twinkling slowly
  for (const [i, j, b] of STARS) {
    const k = j * LC + i
    if (G[k] < .2) G[k] = Math.max(G[k], b * (.75 + .25 * dsin(TAU * (t * .21 + hash01(i, j, 94)))))
  }
  for (let j = 0; j < SHORE; j++) for (let i = 0; i < LC; i++) {
    if (j >= RANGE[i] && j < TREE[i]) { const v = G[j * LC + i]; if (v > .05) { OUT[j * LC + i] = .5 + .45 * clamp(v); TONE[j * LC + i] = v > .5 ? IDLE : MID } continue }
    const k = j * LC + i, m = quiet.length ? 1 - under(quiet, K * i + .5, Y0 + K * j + .5) : 1
    settle(i, j, G[k] * m, R[k] * m)
  }
}
/** A site's value and tone from its light: the red wins where it outshines the white. */
function settle(i: number, j: number, g: number, r: number) {
  const k = j * LC + i
  if (r > .16 && r > 1.1 * g) { OUT[k] = .3 + .7 * clamp(r * 1.1); TONE[k] = r > .5 ? RED : DIM; return }
  // the faintest light thins out on a blue-noise mask instead of a carpet of specks
  if (g < .1 || (g < .24 && stbn(i, j, 7) > (g - .1) / .14)) return
  OUT[k] = .3 + .7 * clamp(g)
  TONE[k] = g > .84 ? VALUE : g > .55 ? IDLE : g > .28 ? MID : FAINT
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
