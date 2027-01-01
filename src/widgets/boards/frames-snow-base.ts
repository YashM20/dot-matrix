/**
 * FRAMES · the filling station in the snow (#934): its light. The picture is light baked in 3D, one light at a time
 * (`./frames-snow-light.ts`): the canopy's lamps, the shop's windows and a faint sky (`still`), the red sign, and three
 * keys of a hidden car's headlights, each as the light on the surfaces plus the light its fog scatters toward us.
 * Light adds up, so a frame's light is a weighted sum of those layers: the lamps out is their weight at 0, the
 * headlights' swing a crossfade of their keys.
 *
 * A sum is toned like a painting, not a meter: a soft glow round the brightest light, the sign's glow round its
 * board, a little local contrast (the log of the light sharpened, so boughs, ruts and drifts stand off their
 * surroundings), then a log curve with a true black floor. Then dots: below the floor none; a short dithered band
 * just above it so faint light thins out; size from light; four greys on dithered thresholds; the sign's light as red.
 *
 * Toned states (lamps on, dim or out; no headlights or one key at full) are built once each, in small phases, and
 * kept with their dots; a frame between two states blends their toned light. Decoding and the first state run in
 * slices before the first draw (`stepLight`); the rest after it, or when a frame first needs one.
 */
import { stbn } from '../../engine/halftone/mask'
import { dexp, dlog, dpow } from '../../engine/noise/dmath'
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Tone } from '../../engine/types'
import { H, W, Y0 } from './frames-skyline'
import { DIM, KEYS, ON, OUT } from './frames-snow'
import { LIGHT, LIGHT_DATA } from './frames-snow-light'

export const COLS = W, ROWS = H + Y0
const N = W * H

/**
 * How much of each light goes into the picture: the lamps per level (out, dim, on), each headlight key (the forest
 * key is far off, so it gets more), the rest fixed. The shop and the sky never change, so the bake folds them into
 * `still` with their own weights (scripts/snow/bake.py).
 */
export const MIX = { lamps: [0, .35, 1] as readonly number[], still: 1, sign: 1, head: [1.8, .5, .22] as readonly number[], fog: .25 }
/** The tone: black floor and white point (light), the toe cut off the log curve, a gamma, the red's own floor. */
const TONE = { black: .004, white: .45, toe: .4, gamma: 1.1, redBlack: .005 }
/**
 * The glow round bright light (over `hot`), the sign's glow (round the board only: its dark bars stay dark), the
 * local contrast. A cell is red where the sign's light is a fair share of the white (`RED_SHARE`).
 */
const GLOW = { r: 1.5, hot: .5, gain: .06, redR: 1.8, redHot: .6, redGain: .35 }, SHARP = { r: 1.5, gain: 1.3 }, RED_SHARE = .45
const SIGN_AT = LIGHT.sign
export const AIR = 4
/** How far the headlights' light on surfaces is softened (cells). */
const HEAD_SOFT = 1.2

// ── decoding ──────────────────────────────────────────────────────────────────
const decoded = new Map<string, Float32Array>()
let bytes: Uint8Array | null = null, next = 0
/** 1 where something stands nearer than the far plane of snow (the station, the near trees): it falls behind them. */
export const near = new Uint8Array(N)
/** Per cell, from blue noise: the light where the thin band above black starts to show a dot, and the grey's jitter. */
const bandAt = new Float32Array(N), jitter = new Float32Array(N)
const offsets: number[] = []
{
  let o = 0
  for (const l of LIGHT.layers) { offsets.push(o); o += l.w * l.h }
  offsets.push(o)
}
function bytesOf(): Uint8Array {
  if (!bytes) {
    const s = atob(LIGHT_DATA)
    bytes = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  }
  return bytes
}
/**
 * Decode layer k: its rows of differences back to log steps, the steps back to light, a half-size layer drawn up to
 * the grid.
 */
function decode(k: number) {
  const l = LIGHT.layers[k], b = bytesOf(), o = offsets[k], L = LIGHT.levels, lut = new Float32Array(L + 1), s = dlog(1 + l.max / LIGHT.low) / L
  for (let q = 0; q <= L; q++) lut[q] = LIGHT.low * (dexp(q * s) - 1)
  const src = new Float32Array(l.w * l.h)
  for (let y = 0; y < l.h; y++) {
    let q = 0
    for (let x = 0; x < l.w; x++) { q = (q + b[o + y * l.w + x]) & 127; src[y * l.w + x] = lut[Math.min(L, q)] }
  }
  let out = src
  if (l.w !== W) {
    // half size: bilinear, cell centres
    out = new Float32Array(N)
    const fx = l.w / W, fy = l.h / H
    for (let y = 0; y < H; y++) {
      const sy = Math.min(l.h - 1, Math.max(0, (y + .5) * fy - .5)), y0 = Math.floor(sy), y1 = Math.min(l.h - 1, y0 + 1), v = sy - y0
      for (let x = 0; x < W; x++) {
        const sx = Math.min(l.w - 1, Math.max(0, (x + .5) * fx - .5)), x0 = Math.floor(sx), x1 = Math.min(l.w - 1, x0 + 1), u = sx - x0
        out[y * W + x] = (src[y0 * l.w + x0] * (1 - u) + src[y0 * l.w + x1] * u) * (1 - v) + (src[y1 * l.w + x0] * (1 - u) + src[y1 * l.w + x1] * u) * v
      }
    }
  }
  // the headlights' edges on the trees and the snow go soft: the beam is a wide light, its shadows blurred
  if (l.name.startsWith('head') && l.name.endsWith('-surf')) {
    const t = new Float32Array(N)
    blurPass(out, t, HEAD_SOFT, true); blurPass(t, out, HEAD_SOFT, false)
  }
  decoded.set(l.name, out)
}
function finish() {
  const b = bytesOf(), o = offsets[offsets.length - 1]
  for (let i = 0; i < N; i++) near[i] = (b[o + (i >> 3)] >> (7 - (i & 7))) & 1
  // a dot shows in the band (.03 to .1) where the noise is under ((L - .03) / .07) ** 1.5, that is where L passes bandAt
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { bandAt[y * W + x] = .03 + .07 * dpow(stbn(x, y, 3), 2 / 3); jitter[y * W + x] = .12 * (stbn(x, y, 9) - .5) }
}
/** One slice of decoding (a layer, or the mask and noise at the end); true while more remain. Needs blue noise. */
export function stepDecode(): boolean {
  if (next > LIGHT.layers.length) return false
  if (next < LIGHT.layers.length) decode(next)
  else finish()
  next++
  return next <= LIGHT.layers.length
}
export const decodeReady = () => next > LIGHT.layers.length
/** A decoded layer (`lamps-surf`, `head1-fog`, ...), decoding everything first if it isn't yet. */
export function layerOf(name: string): Float32Array {
  while (stepDecode());
  return decoded.get(name) ?? new Float32Array(N)
}

// ── light: the sum, the tone ──────────────────────────────────────────────────
/** The light of one state, untoned: white light, red light, and the fog's part of each (what lights falling snow). */
export interface Light { lum: Float32Array; red: Float32Array; air: Float32Array; redAir: Float32Array }
/**
 * The headlights on a surface, softly capped: a beam brightens snow and boughs toward a light grey and keeps their
 * grain, never a filled white block (#934: the swing turned the spruce's foot into a white tent).
 */
export const HEAD_CAP = .12
export const capHead = (x: number) => (HEAD_CAP * x) / (HEAD_CAP + x)
/** The weighted sum of the layers for a lamp level and the headlights' keys (weights per key, 0..1). */
export function rawLight(lamp: number, heads: readonly number[]): Light {
  const lum = new Float32Array(N), red = new Float32Array(N), air = new Float32Array(N), redAir = new Float32Array(N)
  const add = (name: string, w: number, intoRed: boolean) => {
    if (w <= 0) return
    const s = layerOf(`${name}-surf`), f = decoded.get(`${name}-fog`), L = intoRed ? red : lum, A = intoRed ? redAir : air
    if (name.startsWith('head')) for (let i = 0; i < N; i++) L[i] += capHead(w * s[i])
    else for (let i = 0; i < N; i++) L[i] += w * s[i]
    if (f) for (let i = 0; i < N; i++) { L[i] += w * MIX.fog * f[i]; A[i] += w * f[i] }
  }
  add('lamps', MIX.lamps[lamp], false)
  add('still', MIX.still, false)
  for (let k = 0; k < KEYS; k++) add(`head${k}`, MIX.head[k] * (heads[k] ?? 0), false)
  add('sign', MIX.sign, true)
  return { lum, red, air, redAir }
}
const kernels = new Map<number, Float32Array>()
function kernel(r: number) {
  let k = kernels.get(r)
  if (!k) {
    const R = Math.ceil(3 * r)
    k = new Float32Array(2 * R + 1)
    let s = 0
    for (let i = -R; i <= R; i++) s += k[i + R] = dexp(-(i * i) / (2 * r * r))
    for (let i = 0; i < k.length; i++) k[i] /= s
    kernels.set(r, k)
  }
  return k
}
/** One pass of a gaussian blur, across the rows or down the columns, edges held. */
function blurPass(src: Float32Array, out: Float32Array, r: number, across: boolean) {
  const k = kernel(r), R = (k.length - 1) / 2, n = across ? W : H, step = across ? 1 : W, lines = across ? H : W, lineStep = across ? W : 1
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep
    for (let p = 0; p < n; p++) {
      let a = 0
      if (p >= R && p < n - R) for (let j = -R, q = base + (p - R) * step; j <= R; j++, q += step) a += src[q] * k[j + R]
      else for (let j = -R; j <= R; j++) a += src[base + Math.min(n - 1, Math.max(0, p + j)) * step] * k[j + R]
      out[base + p * step] = a
    }
  }
}
const LOG_SPAN = dlog(1 + TONE.white / TONE.black), RED_SPAN = dlog(1 + TONE.white / TONE.redBlack)
/** Light to 0..1: a log curve over a black floor, its toe cut off. */
export const toneOf = (x: number, black = TONE.black, span = LOG_SPAN) => {
  const v = (dlog(1 + x / black) / span - TONE.toe) / (1 - TONE.toe)
  return v <= 0 ? 0 : Math.min(1, dpow(v, TONE.gamma))
}
export const redToneOf = (x: number) => toneOf(x, TONE.redBlack, RED_SPAN)
const inSign = (i: number) => { const x = i % W, y = (i - x) / W; return x >= SIGN_AT[0] && x <= SIGN_AT[2] && y >= SIGN_AT[1] && y <= SIGN_AT[3] }
/** Toning as small phases over a light (each one pass over the grid): yields between them, returns toned white and red. */
function* toning(l: Light): Generator<void, { lum: Float32Array; red: Float32Array }> {
  const lum = new Float32Array(l.lum), red = new Float32Array(l.red), g = new Float32Array(N), t = new Float32Array(N), b = new Float32Array(N)
  for (let i = 0; i < N; i++) g[i] = Math.max(0, lum[i] - GLOW.hot)
  blurPass(g, t, GLOW.r, true); yield
  blurPass(t, b, GLOW.r, false)
  for (let i = 0; i < N; i++) { lum[i] += GLOW.gain * b[i]; g[i] = Math.max(0, red[i] - GLOW.redHot) }
  yield
  blurPass(g, t, GLOW.redR, true); yield
  blurPass(t, b, GLOW.redR, false)
  for (let i = 0; i < N; i++) if (!inSign(i)) red[i] += GLOW.redGain * b[i]
  yield
  const e = TONE.black * .5
  for (let i = 0; i < N; i++) g[i] = dlog(lum[i] + e)
  blurPass(g, t, SHARP.r, true); yield
  blurPass(t, b, SHARP.r, false); yield
  for (let i = 0; i < N; i++) { lum[i] = toneOf(Math.max(0, dexp(g[i] + SHARP.gain * (g[i] - b[i])) - e)); red[i] = redToneOf(red[i]) }
  return { lum, red }
}
/** Tone a light: the glow, the sign's glow, the local contrast, the curve. Returns its toned white and red. */
export function toneLight(l: Light): { lum: Float32Array; red: Float32Array } {
  const it = toning(l)
  for (;;) { const r = it.next(); if (r.done) return r.value }
}

// ── dots ──────────────────────────────────────────────────────────────────────
/** Tone codes, as the paint stores them: none, the four greys, the sign's two reds. */
export const TONES: (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
export const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, RED_DIM = 5, RED = 6
export const TONE_IDX = TONES.map(t => (t ? toneIndex(t, 0) : -1))
/** A grey's code for a value with no dither (a snowflake). */
export const greyOf = (v: number) => (v > .78 ? VALUE : v > .52 ? IDLE : v > .27 ? MID : FAINT)
/** Dot sizes from toned light, white and red, in 1/1024 steps. */
const STEPS = 1024, SIZE = new Float32Array(STEPS + 1), RED_SIZE = new Float32Array(STEPS + 1)
for (let s = 0; s <= STEPS; s++) { SIZE[s] = Math.min(1, .22 + .8 * dpow(s / STEPS, .9)); RED_SIZE[s] = Math.min(1, .18 + .85 * dpow(s / STEPS, .8)) }
/** Toned light to dots on the scene grid (`fine` is sizes 0..1, `tone` codes), rows below the title row. */
export function toDots(lum: Float32Array, red: Float32Array, fine: Float32Array, tone: Uint8Array) {
  for (let i = 0; i < N; i++) {
    const L = lum[i], R = red[i], o = i + Y0 * COLS
    let size = 0, t = 0
    if (L >= .1 || L > bandAt[i]) { size = SIZE[(L * STEPS + .5) | 0]; t = greyOf(L + jitter[i]) }
    if (R > .06 && R > L * RED_SHARE) { size = RED_SIZE[(R * STEPS + .5) | 0]; t = R > .55 ? RED : RED_DIM }
    fine[o] = size; tone[o] = t
  }
}

// ── states ────────────────────────────────────────────────────────────────────
/** A toned state with its dots: lamps at a level, headlights off (key -1) or one key at full. */
export interface State { lum: Float32Array; red: Float32Array; air: Float32Array; redAir: Float32Array; fine: Float32Array; tone: Uint8Array }
const states = new Map<number, State>()
const keyOf = (lamp: number, head: number) => lamp * 8 + head + 1
/** A state's build as small phases: the sum, the toning, the dots. */
function* building(lamp: number, head: number): Generator<void, State> {
  const raw = rawLight(lamp, Array.from({ length: KEYS }, (_, k) => (k === head ? 1 : 0)))
  yield
  const t = yield* toning(raw)
  yield
  const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS)
  toDots(t.lum, t.red, fine, tone)
  const s = { lum: t.lum, red: t.red, air: raw.air, redAir: raw.redAir, fine, tone }
  states.set(keyOf(lamp, head), s)
  return s
}
let job: { key: number; it: Generator<void, State> } | null = null
export function stateOf(lamp: number, head = -1): State {
  const key = keyOf(lamp, head)
  const s = states.get(key)
  if (s) return s
  // the build under way, if it is this one, carries on; another is left for later
  const it = job?.key === key ? job.it : building(lamp, head)
  if (job?.key === key) job = null
  for (;;) { const r = it.next(); if (r.done) return r.value }
}
export const stateReady = (lamp: number, head = -1) => states.has(keyOf(lamp, head))
/** The states a visit may need after the first draw, in the order it is likely to need them. */
const LATER: [number, number][] = [[ON, 0], [ON, 1], [ON, 2], [OUT, -1], [DIM, -1], ...[0, 1, 2].flatMap((k): [number, number][] => [[OUT, k], [DIM, k]])]
/**
 * One small slice of warming (a layer's decoding, or one phase of a state's build): decoding, then the lamps-on
 * state, then (`all`) the rest. True while more remain.
 */
export function stepLight(all = false): boolean {
  if (!decodeReady()) { stepDecode(); return true }
  if (!job || states.has(job.key)) {
    const n = !stateReady(ON) ? [ON, -1] : all ? LATER.find(([l, h]) => !stateReady(l, h)) : undefined
    if (!n) return false
    job = { key: keyOf(n[0], n[1]), it: building(n[0], n[1]) }
  }
  if (job.it.next().done) job = null
  return !lightReady() || (all && LATER.some(([l, h]) => !stateReady(l, h)))
}
export const lightReady = () => decodeReady() && stateReady(ON)
