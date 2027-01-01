/**
 * FRAMES · the filling station in the snow (#934): its light. The picture is light baked in 3D, one light at a time
 * (`./frames-snow-light.ts`): the canopy's lamps, the shop's windows, the red sign, a faint sky and three keys of a
 * hidden car's headlights, each as the light on the surfaces plus the light its fog scatters toward us. Light adds
 * up, so a frame's light is a weighted sum of those layers: the lamps out is their weight at 0, the headlights' swing
 * a crossfade of their keys.
 *
 * A sum is toned like a painting, not a meter: a soft glow round the brightest light, a little local contrast (the
 * log of the light sharpened, so boughs, ruts and drifts stand off their surroundings), then a log curve with a true
 * black floor. Then dots: below the floor none; a short dithered band just above it so faint light thins out; size
 * from light; four greys on dithered thresholds; the sign's own light as red.
 *
 * Toned states (lamps on, dim or out; no headlights or one key at full) are built once each and kept with their dots;
 * a frame between two states blends their toned light. Decoding and the first state run in slices before the first
 * draw (`stepLight`); the rest after it, or when a frame first needs one.
 */
import { stbn } from '../../engine/halftone/mask'
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Tone } from '../../engine/types'
import { H, W, Y0 } from './frames-skyline'
import { DIM, KEYS, ON, OUT } from './frames-snow'
import { LIGHT, LIGHT_DATA } from './frames-snow-light'

export const COLS = W, ROWS = H + Y0
const N = W * H

/**
 * How much of each light goes into the picture: the lamps per level (out, dim, on), the rest fixed. The shop and the
 * sky never change, so the bake folds them into `still` with their own weights (scripts/snow/bake.py).
 */
export const MIX = { lamps: [0, .35, 1] as readonly number[], still: 1, sign: 1, head: .2, fog: .25 }
/** The tone: black floor and white point (light), the toe cut off the log curve, a gamma, the red's own floor. */
const TONE = { black: .004, white: .45, toe: .4, gamma: 1.1, redBlack: .005 }
/**
 * The glow round bright light (over `hot`), the sign's glow (round the board only: its dark bars stay dark), the
 * local contrast. A sign cell is red where its light is a fair share of the white (`redShare`).
 */
const GLOW = { r: 1.5, hot: .5, gain: .06, redR: 1.8, redHot: .6, redGain: .35 }, SHARP = { r: 1.5, gain: 1.3 }, RED_SHARE = .45
const SIGN_AT = LIGHT.sign
export const AIR = 4

// ── decoding ──────────────────────────────────────────────────────────────────
const decoded = new Map<string, Float32Array>()
let bytes: Uint8Array | null = null, next = 0
/** 1 where something stands nearer than the far plane of snow (the station, the near trees): it falls behind them. */
export const near = new Uint8Array(N)
/** Blue noise per cell, for the thin band above black and the grey thresholds. */
const n0 = new Float32Array(N), n1 = new Float32Array(N)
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
  const l = LIGHT.layers[k], b = bytesOf(), o = offsets[k], L = LIGHT.levels, lut = new Float32Array(L + 1), s = Math.log1p(l.max / LIGHT.low) / L
  for (let q = 0; q <= L; q++) lut[q] = LIGHT.low * (Math.exp(q * s) - 1)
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
  decoded.set(l.name, out)
}
function finish() {
  const b = bytesOf(), o = offsets[offsets.length - 1]
  for (let i = 0; i < N; i++) near[i] = (b[o + (i >> 3)] >> (7 - (i & 7))) & 1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { n0[y * W + x] = stbn(x, y, 3); n1[y * W + x] = stbn(x, y, 9) }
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
/** The weighted sum of the layers for a lamp level and the headlights' keys (weights per key). */
export function rawLight(lamp: number, heads: readonly number[]): Light {
  const lum = new Float32Array(N), red = new Float32Array(N), air = new Float32Array(N), redAir = new Float32Array(N)
  const add = (name: string, w: number, intoRed: boolean) => {
    if (w <= 0) return
    const s = layerOf(`${name}-surf`), f = decoded.get(`${name}-fog`), L = intoRed ? red : lum, A = intoRed ? redAir : air
    for (let i = 0; i < N; i++) L[i] += w * s[i]
    if (f) for (let i = 0; i < N; i++) { L[i] += w * MIX.fog * f[i]; A[i] += w * f[i] }
  }
  add('lamps', MIX.lamps[lamp], false)
  add('still', MIX.still, false)
  for (let k = 0; k < KEYS; k++) add(`head${k}`, MIX.head * (heads[k] ?? 0), false)
  add('sign', MIX.sign, true)
  return { lum, red, air, redAir }
}
const tmp = new Float32Array(N)
/** A separable gaussian blur of `src` into `out`. */
function blur(src: Float32Array, out: Float32Array, r: number) {
  const R = Math.ceil(3 * r), k = new Float32Array(2 * R + 1)
  let ks = 0
  for (let i = -R; i <= R; i++) ks += k[i + R] = Math.exp(-(i * i) / (2 * r * r))
  for (let i = 0; i < k.length; i++) k[i] /= ks
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0
    for (let j = -R; j <= R; j++) a += src[y * W + Math.min(W - 1, Math.max(0, x + j))] * k[j + R]
    tmp[y * W + x] = a
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0
    for (let j = -R; j <= R; j++) a += tmp[Math.min(H - 1, Math.max(0, y + j)) * W + x] * k[j + R]
    out[y * W + x] = a
  }
}
const LOG_SPAN = Math.log(1 + TONE.white / TONE.black), RED_SPAN = Math.log(1 + TONE.white / TONE.redBlack)
/** Light to 0..1: a log curve over a black floor, its toe cut off. */
export const toneOf = (x: number, black = TONE.black, span = LOG_SPAN) => {
  const v = (Math.log(1 + x / black) / span - TONE.toe) / (1 - TONE.toe)
  return v <= 0 ? 0 : Math.min(1, v ** TONE.gamma)
}
export const redToneOf = (x: number) => toneOf(x, TONE.redBlack, RED_SPAN)
/** Tone a light in place: the glow, the local contrast, the curve. Returns its toned white and red. */
export function toneLight(l: Light): { lum: Float32Array; red: Float32Array } {
  const lum = new Float32Array(l.lum), red = new Float32Array(l.red), g = new Float32Array(N), b = new Float32Array(N)
  for (let i = 0; i < N; i++) g[i] = Math.max(0, lum[i] - GLOW.hot)
  blur(g, b, GLOW.r)
  for (let i = 0; i < N; i++) lum[i] += GLOW.gain * b[i]
  for (let i = 0; i < N; i++) g[i] = Math.max(0, red[i] - GLOW.redHot)
  blur(g, b, GLOW.redR)
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i - x) / W
    if (x < SIGN_AT[0] || x > SIGN_AT[2] || y < SIGN_AT[1] || y > SIGN_AT[3]) red[i] += GLOW.redGain * b[i]
  }
  const e = TONE.black * .5
  for (let i = 0; i < N; i++) g[i] = Math.log(lum[i] + e)
  blur(g, b, SHARP.r)
  for (let i = 0; i < N; i++) lum[i] = toneOf(Math.max(0, Math.exp(g[i] + SHARP.gain * (g[i] - b[i])) - e))
  for (let i = 0; i < N; i++) red[i] = redToneOf(red[i])
  return { lum, red }
}

// ── dots ──────────────────────────────────────────────────────────────────────
/** Tone codes, as the paint stores them: none, the four greys, the sign's two reds. */
export const TONES: (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
export const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, RED_DIM = 5, RED = 6
export const TONE_IDX = TONES.map(t => (t ? toneIndex(t, 0) : -1))
/** A grey's code for a value with no dither (a snowflake). */
export const greyOf = (v: number) => (v > .78 ? VALUE : v > .52 ? IDLE : v > .27 ? MID : FAINT)
/** Toned light to dots on the scene grid (`fine` is sizes 0..1, `tone` codes), rows below the title row. */
export function toDots(lum: Float32Array, red: Float32Array, fine: Float32Array, tone: Uint8Array) {
  for (let i = 0; i < N; i++) {
    const L = lum[i], R = red[i], o = i + Y0 * COLS
    let size = 0, t = 0
    if (L >= .1 || (L > .03 && n0[i] < ((L - .03) / .07) ** 1.5)) {
      size = Math.min(1, .22 + .8 * L ** .9)
      t = greyOf(L + .12 * (n1[i] - .5))
    }
    if (R > .06 && R > L * RED_SHARE) { size = Math.min(1, .18 + .85 * R ** .8); t = R > .55 ? RED : RED_DIM }
    fine[o] = size; tone[o] = t
  }
}

// ── states ────────────────────────────────────────────────────────────────────
/** A toned state with its dots: lamps at a level, headlights off (key -1) or one key at full. */
export interface State { lum: Float32Array; red: Float32Array; air: Float32Array; redAir: Float32Array; fine: Float32Array; tone: Uint8Array }
const states = new Map<number, State>()
const keyOf = (lamp: number, head: number) => lamp * 8 + head + 1
export function stateOf(lamp: number, head = -1): State {
  const key = keyOf(lamp, head)
  let s = states.get(key)
  if (!s) {
    const raw = rawLight(lamp, Array.from({ length: KEYS }, (_, k) => (k === head ? 1 : 0))), t = toneLight(raw)
    const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS)
    toDots(t.lum, t.red, fine, tone)
    states.set(key, (s = { lum: t.lum, red: t.red, air: raw.air, redAir: raw.redAir, fine, tone }))
  }
  return s
}
export const stateReady = (lamp: number, head = -1) => states.has(keyOf(lamp, head))
/** The states a visit may need after the first draw, in the order it is likely to need them. */
const LATER: [number, number][] = [[ON, 0], [ON, 1], [ON, 2], [OUT, -1], [DIM, -1], ...[0, 1, 2].flatMap((k): [number, number][] => [[OUT, k], [DIM, k]])]
/** One slice of warming: decoding, then the lamps-on state, then (`all`) the rest. True while more remain. */
export function stepLight(all = false): boolean {
  if (!decodeReady()) return stepDecode() || true
  if (!stateReady(ON)) { stateOf(ON); return all || false }
  if (!all) return false
  const n = LATER.find(([l, h]) => !stateReady(l, h))
  if (!n) return false
  stateOf(n[0], n[1])
  return LATER.some(([l, h]) => !stateReady(l, h))
}
export const lightReady = () => decodeReady() && stateReady(ON)
