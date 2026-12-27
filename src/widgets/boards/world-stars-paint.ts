/**
 * WORLD · PLANISPHERE (#914): the card's cell raster. One 144 × 144 layer holds the cover, the disc's rim and the sky
 * in the window; the stars, lines, ticks and type sit on it as their own layers (`./world-stars.ts`).
 *
 * - The cover is dark brushed metal: dense small dots with a turned grain (rings), a soft fall of light from the upper
 *   left, a lit bevel on its outer edge and on the window's lower-right wall, and a shadow line on the walls that face
 *   away. The window's upper-left wall throws a thin shadow onto the sky.
 * - The rim of the disc shows past the cover as a band of fine printed dots, under the date ticks.
 * - The sky is mostly void. The Milky Way is a texture on the disc itself (baked once in disc coordinates, from each
 *   point's galactic latitude and longitude), with a sprinkle of fainter stars, so both turn with the disc: each frame
 *   looks every window cell up in that texture, turned by the sidereal time.
 *
 * Static tables are built in stages (`paintStep`), a stage a slice of the card's warm-up (#794).
 */
import { galactic } from '../../engine/astro/sky'
import { TONE } from '../../engine/buffer/dotBuffer'
import { hash01 } from '../../engine/math'
import { dexp } from '../../engine/noise/dmath'
import type { Field, Layer } from '../../engine/types'
import { CX, CY, LIGHT, R, RC, RD, fromCard, place, sinAlt, spanOf } from './world-stars-sky'

export const COLS = 144, ROWS = 144, N = COLS * ROWS
/** Tone codes of the raster: none, faint, mid, idle, value. */
export const Tn = { None: 0, Faint: 1, Mid: 2, Idle: 3, Value: 4 } as const
const TN_IDX = [-1, TONE.faint, TONE.mid, TONE.idle, TONE.value]
const TONES = ['faint', 'faint', 'mid', 'idle', 'value'] as const

/** Cell kinds: off the planisphere, the disc's rim, the cover, the window (sky). */
export const K = { Off: 0, Rim: 1, Cover: 2, Sky: 3 } as const
const KIND = new Uint8Array(N)
const BASE_V = new Float32Array(N), BASE_T = new Uint8Array(N)
/** The window's cells, and per cell its radius and the sine and cosine of its hour angle; `SHADE`: under the wall's shadow. */
let WIN = new Int32Array(0), WR = new Float32Array(0), WS = new Float32Array(0), WC = new Float32Array(0), SHADE = new Uint8Array(0)
/** The disc's texture (Milky Way and faint stars), `TS` × `TS` texels round the pole: value and tone code. */
const TH = Math.ceil(R) + 1, TS = 2 * TH + 1
const TEX_V = new Float32Array(TS * TS), TEX_T = new Uint8Array(TS * TS)

/** Value noise for the Milky Way's clumps: smooth, from fixed hashes. */
function vnoise(x: number, y: number, k: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash01(xi, yi, k), b = hash01(xi + 1, yi, k), c = hash01(xi, yi + 1, k), d = hash01(xi + 1, yi + 1, k)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/**
 * How bright the Milky Way is at galactic latitude `b`, longitude `l` (degrees), 0..~1.2: a band that swells toward
 * the centre in Sagittarius, the Cygnus and Carina clouds, the Great Rift's dust just north of the plane from Cygnus to
 * Aquila, and clumps.
 */
export function milkyWay(b: number, l: number): number {
  const lw = l > 180 ? l - 360 : l
  const width = 11 + 8 * dexp(-((lw / 40) ** 2))
  const band = dexp(-((b / width) ** 2))
  const bright = .5 + .6 * dexp(-((lw / 50) ** 2)) + .35 * dexp(-(((lw - 78) / 16) ** 2)) + .3 * dexp(-(((lw + 75) / 16) ** 2))
  const rift = 1 - .75 * dexp(-(((b - 3) / 4) ** 2)) * smooth(4, 14, lw) * (1 - smooth(50, 70, lw))
  const clump = .45 + vnoise(l * .09, b * .18, 0x3a7) + .4 * (vnoise(l * .25, b * .5, 0x1b9) - .5)
  return band * bright * rift * clump
}

// ── the static tables ─────────────────────────────────────────────────────────
let stage = 0, built = false
const ROW_PART = 24
export const paintBuilt = () => built
/** Forget the tables (the checks, after switching hemisphere). */
export function resetPaint() { stage = 0; built = false }
/** One stage of the static tables: false once built (`prepare` runs it a stage a slice; the first paint finishes it). */
export function paintStep(): boolean {
  if (built) return false
  const p = place()
  if (stage === 0) { kinds(p); stage++; return true }
  const y0 = (stage - 1) * ROW_PART
  if (y0 < TS) {
    for (let j = y0; j < Math.min(TS, y0 + ROW_PART); j++) for (let i = 0; i < TS; i++) texel(p, i, j)
    stage++
    return true
  }
  cover()
  built = true
  return false
}
/** Build whatever is left at once. */
export const ready = () => { while (paintStep()) { /* a stage a step */ } }

/** Which part of the planisphere each cell shows; the window's cells and their polar coordinates. */
function kinds(p: ReturnType<typeof place>) {
  const win: number[] = []
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const i = y * COLS + x, dx = x - CX, dy = y - CY, r = Math.sqrt(dx * dx + dy * dy)
    if (r > RD) { KIND[i] = K.Off; continue }
    if (r > RC) { KIND[i] = K.Rim; continue }
    const q = fromCard(p, x, y)
    // the window: above the horizon, with half a cell of cover left at the disc's edge
    if (r <= R - .5 && sinAlt(p.lat, q.dec, q.H) > .004) { KIND[i] = K.Sky; win.push(i) } else KIND[i] = K.Cover
  }
  WIN = Int32Array.from(win); WR = new Float32Array(win.length); WS = new Float32Array(win.length); WC = new Float32Array(win.length); SHADE = new Uint8Array(win.length)
  const mx = p.south ? -1 : 1
  win.forEach((i, k) => {
    const x = i % COLS, y = (i - x) / COLS, dx = mx * (x - CX), dy = y - CY, r = Math.sqrt(dx * dx + dy * dy) || 1e-6
    WR[k] = r; WS[k] = dx / r; WC[k] = dy / r
    // the wall's shadow: cover within 1.5 cells toward the light
    for (const d of [1, 1.5]) {
      const sx = Math.round(x + LIGHT[0] * d), sy = Math.round(y + LIGHT[1] * d)
      if (sx >= 0 && sy >= 0 && sx < COLS && sy < ROWS && KIND[sy * COLS + sx] === K.Cover) SHADE[k] = 1
    }
  })
}

/** One texel of the disc texture: the Milky Way's dots and the faint stars, in disc coordinates round the pole. */
function texel(p: ReturnType<typeof place>, i: number, j: number) {
  const u = i - TH, v = j - TH, r = Math.sqrt(u * u + v * v), at = j * TS + i
  TEX_V[at] = 0; TEX_T[at] = Tn.None
  if (r > R + 1) return
  // at sidereal time 0 a point at hour angle H0 has right ascension −H0
  const H0 = (Math.atan2(u, v) * 180) / Math.PI, d = 90 - (r * spanOf(p)) / R, dec = p.south ? -d : d // det-ok: baked once per texel
  const ra = ((((-H0 / 15) % 24) + 24) % 24)
  const g = galactic(ra, dec), mw = milkyWay(g.b, g.l), h = hash01(i, j, 0x51a), h2 = hash01(i, j, 0x7d3)
  // the band: small dim dots, denser and a little larger toward its bright clouds
  if (mw > .06 && Math.min(1, mw * 1.5) > h) { TEX_V[at] = .4 + .25 * Math.min(1, mw) * (.5 + .5 * h2); TEX_T[at] = Tn.Idle; return }
  // faint stars, too dim to name: one cell in forty, a few of them a step brighter
  if (h2 < .025) { TEX_V[at] = h2 < .006 ? .62 : .48; TEX_T[at] = Tn.Idle }
}

/** The cover's metal, its bevels and shadows, the rim's printed band. */
function cover() {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const i = y * COLS + x, kind = KIND[i], dx = x - CX, dy = y - CY, r = Math.sqrt(dx * dx + dy * dy) || 1e-6
    BASE_V[i] = 0; BASE_T[i] = Tn.None
    // how much each edge faces the light: the outward normal against the way to the light
    const face = (dx * LIGHT[0] + dy * LIGHT[1]) / r
    if (kind === K.Rim) {
      // the cover's shadow falls on the rim on the side away from the light
      if (r < RC + 1.6 && face < -.15) continue
      // a thin dark gap all round the cover's edge, wider where the cover's shadow falls
      if (r < RC + 1) continue
      if (r > RD - 1 && face > .4) { BASE_V[i] = .5 + .2 * face; BASE_T[i] = Tn.Mid; continue }
      BASE_V[i] = .46 + .08 * hash01(x, y, 0x2e); BASE_T[i] = Tn.Faint
      continue
    }
    if (kind !== K.Cover) continue
    // the outer bevel: lit toward the light (grey, never the type's white: a white arc reads as a clock hand), a dark line away from it
    if (r > RC - .8) {
      if (face > .45) { BASE_V[i] = .55 + .35 * face; BASE_T[i] = Tn.Idle }
      else if (face > -.3) { BASE_V[i] = .55; BASE_T[i] = Tn.Mid }
      continue
    }
    // turned metal: rings of grain, light falling across the plate from the upper left, a little speckle
    const grain = .5 + .5 * Math.sin(r * 2.1 + 2 * vnoise(r * .3, 0, 0x6c1)) // det-ok: baked once
    const lit = .5 + .5 * (dx * LIGHT[0] + dy * LIGHT[1]) / RC
    const v = .34 + .1 * grain + .3 * lit + .06 * (hash01(x, y, 0x9e) - .5)
    BASE_V[i] = v; BASE_T[i] = Tn.Mid
  }
  // the window's walls: the cover's cells next to the sky, lit where the wall faces the light (the lower right of the
  // window), a dark line where it faces away
  for (let k = 0; k < WIN.length; k++) {
    const i = WIN[k], x = i % COLS, y = (i - x) / COLS
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const j = (y + oy) * COLS + x + ox
      if ((!ox && !oy) || KIND[j] !== K.Cover) continue
      // the wall's normal points from the cover into the window: (−ox, −oy)
      const f = (-ox * LIGHT[0] - oy * LIGHT[1]) / Math.sqrt(ox * ox + oy * oy)
      if (f > .3) { BASE_V[j] = .6 + .3 * f; BASE_T[j] = Tn.Idle }
      else if (f < -.3) { BASE_V[j] = 0; BASE_T[j] = Tn.None }
    }
  }
}

// ── a frame ───────────────────────────────────────────────────────────────────
// Each painted frame owns its raster: a page that samples a frame's layers in idle slices (followFacts) reads that
// frame, even when the card draws another instant in between. A new one is painted only when the instant shown moves.
let val = new Float32Array(N), tone = new Uint8Array(N)
/** A cell box knocked out of the raster (type sits there): [x0, y0, x1, y1], inclusive. */
export type Box = [number, number, number, number]
export interface PaintFrame {
  /** Local sidereal time (degrees). */
  lstDeg: number
  /** Bright stars in the window: card point and glow reach (cells). */
  glows: { x: number; y: number; reach: number; v: number }[]
  /** Boxes cleared for type. */
  knock: Box[]
}
/** Paint a frame into a raster of its own, and return it as one layer. */
export function paint(f: PaintFrame): Layer {
  ready()
  val = new Float32Array(N); tone = new Uint8Array(N)
  const toneIdx = new Int8Array(N)
  val.set(BASE_V); tone.set(BASE_T)
  const cL = Math.cos((f.lstDeg * Math.PI) / 180), sL = Math.sin((f.lstDeg * Math.PI) / 180) // det-ok: two calls a frame
  for (let k = 0; k < WIN.length; k++) {
    const i = WIN[k]
    if (SHADE[k]) { val[i] = 0; tone[i] = Tn.None; continue }
    // the cell's hour angle less the sidereal time is its place on the disc
    const r = WR[k], s = WS[k] * cL - WC[k] * sL, c = WC[k] * cL + WS[k] * sL
    const at = (Math.round(r * c) + TH) * TS + Math.round(r * s) + TH
    val[i] = TEX_V[at]; tone[i] = TEX_T[at]
  }
  for (const g of f.glows) {
    const x0 = Math.max(0, Math.floor(g.x - g.reach)), x1 = Math.min(COLS - 1, Math.ceil(g.x + g.reach))
    const y0 = Math.max(0, Math.floor(g.y - g.reach)), y1 = Math.min(ROWS - 1, Math.ceil(g.y + g.reach))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * COLS + x, d = Math.sqrt((x - g.x) ** 2 + (y - g.y) ** 2)
      if (KIND[i] !== K.Sky || d > g.reach) continue
      const v = .38 + g.v * (1 - d / g.reach)
      if (v > val[i]) { val[i] = v; tone[i] = d < g.reach * .55 ? Tn.Idle : Tn.Mid }
    }
  }
  for (const [x0, y0, x1, y1] of f.knock) for (let y = Math.max(0, y0); y <= Math.min(ROWS - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(COLS - 1, x1); x++) {
    const i = y * COLS + x
    val[i] = 0; tone[i] = Tn.None
  }
  for (let i = 0; i < N; i++) toneIdx[i] = TN_IDX[tone[i]]
  const data = val, codes = tone
  const field: Field = Object.assign((u: number, v: number) => data[atUV(u, v)], { cells: { cols: COLS, rows: ROWS, data, tones: toneIdx } })
  return { field, toneOf: (_v: number, u: number, v: number) => TONES[codes[atUV(u, v)]] }
}
const atUV = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))

/** For the checks and the card: the kind of cell (x, y) (rounded), and the last frame's value and tone code there. */
export const kindAt = (x: number, y: number) => { const cx = Math.round(x), cy = Math.round(y); return cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS ? K.Off : KIND[cy * COLS + cx] }
export const valAt = (x: number, y: number) => val[y * COLS + x]
export const toneAt = (x: number, y: number) => tone[y * COLS + x]
