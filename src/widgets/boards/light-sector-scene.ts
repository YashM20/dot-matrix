/**
 * LIGHT · SECTOR LIGHT (#533): one frame of the night coast as dot layers.
 *
 * A pinhole camera looks out to sea from a low boat deck: world X right, Y up, Z away, sea level Y = 0. The scene is
 * painted on a 2-cell lattice (72 × 72 dots). The lighthouse's beams are cones of lit mist: each beam is a 3D ray
 * whose screen image is a segment; a dot finds its nearest point on that segment, maps it back to a distance s along
 * the beam (perspective-correct), and takes the mist's glow there: forward scatter toward the camera, falling off
 * with s, a Gaussian across a radius that grows with s. So the cone is wide and dim at the far end and bright at the
 * lantern, and turns short and wide as the beam swings toward the viewer.
 *
 * The sea is rows of swell: per lattice row, broken dashes whose world length is fixed, so they lengthen toward the
 * viewer. The one red is the sector: swell crests whose bearing from the light falls in the red arc, over a shoal.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'

export const K = 2
export const COLS = 72, ROWS = 72
/** Camera: horizon row, centre column, focal length (lattice cells), eye height above the sea. */
export const HOR = 46, CX = 36, F = 60, EYE = 2
/** Lattice rows above this stay clear for the label row. */
const TOP = 5
/** The lamp in world units (lattice cell (15, 19) on screen); its foot meets the sea at row 47.5. */
export const LAMP = { X: -28, Y: 38, Z: 80 }
/** The red sector: bearings from the light (radians, 0 = away from the camera, π = toward it). */
export const SECTOR: [number, number] = [150 * Math.PI / 180, 158 * Math.PI / 180]
export const proj = (X: number, Y: number, Z: number): [number, number] => [CX + (F * X) / Z, HOR + (F * (EYE - Y)) / Z]
/** World point on the sea under lattice cell (x, y) (y below the horizon). */
export const seaAt = (x: number, y: number): [number, number] => { const Z = (F * EYE) / Math.max(.25, y - HOR); return [((x - CX) * Z) / F, Z] }
export const bearing = (X: number, Z: number) => Math.atan2(X - LAMP.X, Z - LAMP.Z)
const inSector = (b: number) => (b < 0 ? b + 2 * Math.PI : b)
/** 0..1: how far inside the red arc a bearing sits (soft at the edges). */
export const sectorOf = (b: number) => { const a = inSector(b); return smoothstep(SECTOR[0], SECTOR[0] + .02, a) * (1 - smoothstep(SECTOR[1] - .02, SECTOR[1], a)) }

const NONE = 0, FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const val = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), sky = new Float32Array(COLS * ROWS)
const put = (x: number, y: number, v: number, t: number) => { if (x >= 0 && y >= 0 && x < COLS && y < ROWS) { const i = y * COLS + x; val[i] = v; tone[i] = v > 0 ? t : NONE } }
/** Mist tone by brightness: the cone's halftone ladder. */
const ladder = (v: number) => (v < .1 ? NONE : v < .28 ? FAINT : v < .5 ? MID : v < .8 ? IDLE : VALUE)

// ── land: the headland's top edge per column (lattice rows), the tower's bitmap ─────────────────────────
/** Headland profile: a bluff under the tower, a shoulder, then a long slope down to the sea at column 36. */
const LAND = Array.from({ length: COLS }, (_, x) => {
  if (x > 36) return ROWS
  const top = x < 24 ? 39 + Math.max(0, x - 21) * .4 - (x < 6 ? (6 - x) * .3 : 0) : 40 + (x - 24) ** 1.2 * .45
  return Math.round(Math.min(top, HOR + 1))
})
/** The tower: rows 14..35 round centre column TX. Each row: half width (cells), band (0 white, 1 dark). */
const TX = 15, TOWER: [number, number, number][] = []
for (let y = 22; y <= 39; y++) TOWER.push([y, 2.6 + (y - 22) * .07, Math.floor((y - 22) / 4) % 2])
// ── the beams ───────────────────────────────────────────────────────────────────────────────────────
const TAN = .26, R0 = 2, G = .45
/** Henyey-Greenstein phase for scatter angle cos c, scaled so side-on is about 1. */
const phase = (c: number) => ((1 - G * G) / (1 + G * G - 2 * G * c) ** 1.5) / .6
/** Lit mist of one beam at heading `th` (0 = away from the camera), added into `sky`. */
function beamInto(th: number, gain: number, mist: (x: number, y: number) => number) {
  const dx = Math.sin(th), dz = Math.cos(th), Z0 = LAMP.Z
  const S = dz < 0 ? Math.min(170, (Z0 - 9) / -dz) : 170, Z1 = Z0 + S * dz
  const [x0, y0] = proj(LAMP.X, LAMP.Y, Z0), [x1, y1] = proj(LAMP.X + S * dx, LAMP.Y, Z1)
  const ex = x1 - x0, ey = y1 - y0, L2 = ex * ex + ey * ey
  for (let y = TOP; y < HOR + 1; y++) for (let x = 0; x < COLS; x++) {
    const px = x - x0, py = y - y0
    const t = L2 < 1e-6 ? 0 : clamp((px * ex + py * ey) / L2)
    const s = (t * S / Z1) / ((1 - t) / Z0 + t / Z1), Z = Z0 + s * dz
    const r = (F * (R0 + s * TAN)) / Z, d = Math.hypot(px - t * ex, py - t * ey)
    if (d > 2.6 * r) continue
    // scatter angle: the beam's direction against the way back to the camera
    const wx = -(LAMP.X + s * dx), wy = EYE - LAMP.Y, wz = -Z, wl = Math.hypot(wx, wy, wz)
    const c = (dx * wx + dz * wz) / wl
    const fall = (Math.exp(-s / 260) / (1 + s / 70)) * (1 + 1.6 * Math.exp(-s / 14))
    const v = gain * Math.min(2.2, phase(c)) * fall * Math.exp(-2 * (d / r) ** 2) * mist(x, y)
    const i = y * COLS + x
    if (v > sky[i]) sky[i] = v
  }
}

export interface SceneState {
  t: number
  /** Beam headings (radians) and the glare toward the viewer (0..1+). */
  beams: number[]
  glare: number
  /** The boat's waterline centre (lattice cells) and whether it sits in the red sector. */
  boat: [number, number]
  red: boolean
  /** Mist density: 1 the usual sea mist, more for fog. */
  fog: number
}

/** Paint one frame into the lattice tables. */
export function paint(s: SceneState) {
  val.fill(0); tone.fill(0); sky.fill(0)
  const t = s.t, drift = t * .35
  const mist = (x: number, y: number) => Math.max(.3, .85 + s.fog * .55 * (valueNoise2(x * .09 + drift, y * .16, 7) - .5) + .3 * (valueNoise2(x * .22 - drift * 1.6, y * .33, 11) - .5))
  for (const th of s.beams) beamInto(th, 1.1, mist)
  // the lantern's glare (a halo that steps down the ladder) and the low mist bank over the horizon
  const [lx, ly] = proj(LAMP.X, LAMP.Y, LAMP.Z), g = s.glare
  for (let y = TOP; y <= HOR; y++) for (let x = 0; x < COLS; x++) {
    const d = Math.hypot(x - lx, (y - ly) * 1.15)
    const bank = s.fog * .55 * smoothstep(HOR - 18, HOR, y) * Math.max(0, .5 + 1.2 * (valueNoise2(x * .08 + drift * .4, y * .25, 3) - .5))
    sky[y * COLS + x] += (1.4 + 1.5 * g) * Math.exp(-((d / (1.8 + 2 * g)) ** 2)) + (.45 + .5 * g) * Math.exp(-d / (3.5 + 5 * g)) * mist(x, y) + (s.fog * .45 - .3) * Math.exp(-d / 16) * mist(x, y) + bank
  }
  for (let y = TOP; y <= HOR; y++) for (let x = 0; x < COLS; x++) { const v = 1 - Math.exp(-1.5 * sky[y * COLS + x]); put(x, y, v, ladder(v)) }
  sea(s)
  land(s)
}

function sea(s: SceneState) {
  const t = s.t
  for (let y = HOR + 1; y < ROWS; y++) {
    const near = (y - HOR) / (ROWS - HOR), seed = y * 7.13
    for (let x = 0; x < COLS; x++) {
      const [X, Z] = seaAt(x + .5, y + .5)
      // a swell crest: broken dashes of a fixed world length, drifting slowly along the row
      const n = valueNoise2(X * .5 + t * .25 + seed, y * 3.1, 5), crest = smoothstep(.3, .55, n)
      if (crest <= 0) continue
      // light on the water: the mist above, mirrored and smeared, plus the lantern's path under the light
      const my = Math.max(TOP, Math.min(HOR, Math.round(HOR - (y - HOR) * 1.2))), above = sky[my * COLS + x]
      const path = Math.exp(-(((x - TX) / (1.5 + near * 8)) ** 2)) * (.3 + .6 * s.glare) * (1 - near * .4)
      const sec = sectorOf(bearing(X, Z)), redLit = sec * (1 - .4 * smoothstep(10, 90, Math.hypot(X - LAMP.X, Z - LAMP.Z)))
      const v = crest * Math.min(1, .34 + .2 * near + .5 * above + path)
      if (redLit > .2) put(x, y, Math.min(1, crest * (.4 + .45 * redLit)), crest * redLit > .65 ? RED : DIM)
      else put(x, y, v, v < .45 ? FAINT : v < .62 ? MID : IDLE)
    }
  }
  // the shoal: broken white water inside the red arc
  const [sx, sy] = proj(1.3, 0, 20)
  for (let y = Math.round(sy) - 1; y <= Math.round(sy) + 2; y++) for (let x = Math.round(sx) - 7; x <= Math.round(sx) + 7; x++) {
    const e = ((x - sx) / 7.5) ** 2 + ((y - sy - .5) / 2.2) ** 2, n = valueNoise2(x * .6 + s.t * .9, y * .9, 13)
    if (e < 1 && n > .4 + e * .3) put(x, y, .55 + .35 * n, n > .7 ? VALUE : IDLE)
  }
}

function land(s: SceneState) {
  // headland: rock in faint dots with a lit crest, cut out of the sea and sky
  for (let x = 0; x < COLS; x++) {
    const top = LAND[x]
    for (let y = top; y <= HOR + 1; y++) {
      const edge = y === top && x < 25, lit = Math.exp(-Math.abs(x - TX) / 10) * (.5 + .5 * s.glare)
      const strata = (y + Math.floor(x / 5)) % 3 === 0 ? .06 : 0
      put(x, y, edge ? .7 : .5 + strata + .15 * lit * (1 - (y - top) / 8), edge ? (lit > .45 ? IDLE : MID) : FAINT)
    }
  }
  // tower: banded, lit from the right (the mist the beams light), gallery rail and lantern on top
  for (const [y, hw, band] of TOWER) for (let x = Math.round(TX - hw); x <= Math.round(TX + hw); x++) {
    const side = clamp((x - (TX - hw)) / (2 * hw))
    if (band) put(x, y, .7, side > .75 ? MID : FAINT)
    else put(x, y, .85 + .15 * side, side > .7 ? VALUE : IDLE)
  }
  for (let x = TX - 4; x <= TX + 4; x++) put(x, 21, .75, IDLE)
  for (let x = TX - 4; x <= TX + 4; x += 2) put(x, 20, .6, MID)
  const lens = s.red ? RED : VALUE
  for (let y = 17; y <= 20; y++) for (let x = TX - 2; x <= TX + 2; x++) if (y < 20 || Math.abs(x - TX) < 2) put(x, y, Math.abs(x - TX) === 2 ? .5 : 1, Math.abs(x - TX) === 2 ? MID : lens)
  for (let x = TX - 3; x <= TX + 3; x++) put(x, 16, .7, MID)
  for (let x = TX - 2; x <= TX + 2; x++) put(x, 15, .65, MID)
  put(TX, 14, .6, MID)
  boatInto(s)
}

/** The boat: a small fishing boat, waterline centre at s.boat, drawn on the lattice (mast light, lit wheelhouse, hull). */
const BOAT = [
  '...........v...........',
  '...........i...........',
  '...........i...........',
  '...........i...........',
  '.....mmmmmmi...........',
  '.....mwwwwmi...........',
  '.....mwwwwmi.......i...',
  '.....mmmmmmm.......ihhh',
  'hhhhhhhhhhhhhhhhhhhhhhh',
  '.hhhhhhhhhhhhhhhhhhhhh.',
  '..mmmmmmmmmmmmmmmmmmm..',
  '....fffffffffffffff....',
]
const BW = BOAT[0].length, BH = BOAT.length
/** Cells within one cell of the boat: the water there is cleared, so the hull keeps a dark edge on the swell. */
const MOAT = (() => {
  const out: [number, number][] = []
  for (let j = -1; j <= BH; j++) for (let i = -1; i <= BW; i++) {
    let near = false
    for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1; di++) if ((BOAT[j + dj]?.[i + di] ?? '.') !== '.') { near = true; break }
    if (near) out.push([i, j])
  }
  return out
})()
function boatInto(s: SceneState) {
  const bx = Math.round(s.boat[0] - BW / 2), by = Math.round(s.boat[1] - BH + 1)
  for (const [i, j] of MOAT) put(bx + i, by + j, 0, NONE)
  BOAT.forEach((row, j) => [...row].forEach((c, i) => {
    if (c === '.') return
    const [v, tn] = c === 'v' ? [1, VALUE] : c === 'w' ? [.9, VALUE] : c === 'h' ? [.85, IDLE] : c === 'i' ? [.75, IDLE] : c === 'f' ? [.55, FAINT] : [.95, MID]
    put(bx + i, by + j, v, tn)
  }))
  // the lights' broken reflection under the hull
  for (let k = 0; k < 3; k++) if (hash01(k, Math.floor(s.t * 3), 3) > .3) put(bx + 9 + k * 2, by + BH + 1 + (k % 2), .45, FAINT)
}

const at = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
const field: Field = (u, v) => val[at(u, v)]
const toneOf = (_: number, u: number, v: number) => TONES[tone[at(u, v)]]
/** The painted frame as one multi-tone lattice layer. */
export const sceneLayers = (): Layer[] => [{ field, lattice: K, origin: [0, 0], toneOf }]
