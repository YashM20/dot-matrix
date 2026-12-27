/**
 * The ferrofluid card's look (`workshop-ferro.ts`): a black liquid mirror in a matte dish, as values and tone bands on
 * the card grid. The liquid barely scatters, so its own body is near black and what shows is what it reflects, seen
 * by a camera a little above the dish: below the horizon the dark table; round it a dim studio wall; toward the board
 * light a low softbox (a bright crescent on every flank that faces it); opposite it a low rim strip (the far flanks'
 * rim light); overhead a round lamp toward the light (a soft patch on the flat pool that the dome and the slosh bend).
 * The dish is lit plainly (diffuse and a soft sheen) so it reads as a solid tray round the liquid. No bakes: the dish's
 * shading is kept per light, the cells' geometry once.
 */
import type { Light, Vec3 } from '../../engine/light/shade'
import { createRaster, type Raster } from '../../engine/raster/raster'
import { TILE } from '../types'
import { BOX, BOX_H, BOX_W, FERRO } from './workshop-ferro-model'

const COLS = TILE.cols, N = COLS * TILE.rows, NB = BOX_W * BOX_H
/** Tone indices of `tonedLayer`: faint, mid, idle, value. */
const FAINT = 0, MID = 1, IDLE = 2, VALUE = 3
const DEG = Math.PI / 180
/**
 * The studio (radians): the softbox's elevation follows the board light, clamped low so the steep spike flanks catch
 * it at any hour; its spread; the round lamp's elevation and size; the rim strip's elevation and spread.
 */
const KEY_EL = [14 * DEG, 30 * DEG], KEY_W = 17 * DEG, KEY_AZ = 1.1, LAMP_EL = 79 * DEG, LAMP_W = 10 * DEG, RIM_EL = 8 * DEG, RIM_W = 8 * DEG, RIM_AZ = .55
/** The camera's height over the dish (cells): close enough that the lamp's reflection is a soft patch, not the whole pool. */
const EYE = 220

export interface Studio { az: number; el: number; diffuse: Vec3 }
/** The studio for a board light: the softbox's azimuth and elevation, and the light's own direction for the dish. */
export function studioOf(L: Light): Studio {
  const v = Array.isArray(L) ? L as Vec3 : (L as { at: Vec3 }).at, l = Math.hypot(v[0], v[1], v[2]) || 1
  const el = Math.asin(Math.max(-1, Math.min(1, v[2] / l)))
  return { az: Math.atan2(v[1], v[0]), el: Math.max(KEY_EL[0], Math.min(KEY_EL[1], el * .6)), diffuse: [v[0] / l, v[1] / l, Math.max(.35, v[2] / l)] }
}

/** A studio's constants for the per-cell reflection (sines and cosines instead of angles: no atan2 per cell). */
interface Rig { kx: number; ky: number; ks: number; kw: number; px: number; py: number; pz: number; rs: number; rw: number }
function rigOf(s: Studio): Rig {
  const kx = Math.cos(s.az), ky = Math.sin(s.az), pc = Math.cos(LAMP_EL)
  return { kx, ky, ks: Math.sin(s.el), kw: Math.cos(s.el) * KEY_W, px: pc * kx, py: pc * ky, pz: Math.sin(LAMP_EL), rs: Math.sin(RIM_EL), rw: Math.cos(RIM_EL) * RIM_W }
}
const W_LO = Math.sin(-12 * DEG), W_IN = Math.sin(-6 * DEG), W_OUT = Math.sin(14 * DEG), W_HI = Math.sin(22 * DEG)

/** The liquid's value for a unit normal (x right, y down, z up) seen along the unit view vector v (default straight down). */
export function liquidValue(nx: number, ny: number, nz: number, s: Studio, vx = 0, vy = 0, vz = 1): number {
  return reflect(nx, ny, nz, rigOf(s), vx, vy, vz)
}
function reflect(nx: number, ny: number, nz: number, g: Rig, vx: number, vy: number, vz: number): number {
  const nv = 2 * (nx * vx + ny * vy + nz * vz), rx = nv * nx - vx, ry = nv * ny - vy, rz = nv * nz - vz
  // the reflection's elevation as its sine (rz), its azimuth off the key as a cosine (straight up: neither side)
  const rh = Math.sqrt(rx * rx + ry * ry), cosK = rh > 1e-6 ? (rx * g.kx + ry * g.ky) / rh : 0
  const wall = rz <= W_LO || rz >= W_HI ? 0 : .22 * (1 + .35 * cosK) * Math.min(1, (rz - W_LO) / (W_IN - W_LO), (W_HI - rz) / (W_HI - W_OUT))
  // each lobe's exponent first: past −9 it adds under .0002, so the exp is skipped (most of the flat pool)
  const dk = (rz - g.ks) / g.kw, dr = (rz - g.rs) / g.rw
  const ek = -dk * dk - (2 * (1 - cosK)) / (KEY_AZ * KEY_AZ), er = -dr * dr - (2 * (1 + cosK)) / (RIM_AZ * RIM_AZ)
  const key = ek > -9 ? 1.2 * Math.exp(ek) : 0, rim = er > -9 ? .85 * Math.exp(er) : 0
  // the lamp: round, a gaussian on the angle off its direction (1 − cos ≈ angle² / 2)
  const lamp = .62 * Math.exp((-2 * (1 - (rx * g.px + ry * g.py + rz * g.pz))) / (LAMP_W * LAMP_W))
  return .12 + wall + key + rim + lamp
}

/** A value into its tone band (faint < .3 ≤ mid < .6 ≤ idle < .9 ≤ value). */
const bandOf = (v: number) => (v >= .9 ? VALUE : v >= .6 ? IDLE : v >= .3 ? MID : FAINT)
/** A 4 × 4 Bayer offset (±.05): a soft reflection crosses a band edge as a dithered ramp, not a hard line. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(k => (k / 15 - .5) * .1)
const ditherBand = (v: number, x: number, y: number) => bandOf(v + BAYER[(y & 3) * 4 + (x & 3)])

/** The dish wall's height at radius r (cells above the liquid's rest): a rolled lip, falling away outside. */
export function dishHeight(r: number): number {
  const F = FERRO, w = F.rim - F.liquid, u = (r - F.liquid) / w
  return u <= 0 ? 0 : u >= 1 ? 0 : 4 * Math.sin(Math.PI * u) ** .6
}

/** Each box cell's kind (0 none, 1 dish, 2 liquid), the dish's normals and the liquid's view vectors: fixed, made once. */
const KIND_NONE = 0, KIND_DISH = 1, KIND_LIQUID = 2
let geoMade: { kind: Uint8Array; ax: Float32Array; ay: Float32Array; az: Float32Array } | null = null
/** Whether the cells' geometry is made (the card's warm-up makes it before the first draw). */
export const geoReady = () => geoMade !== null
export function geo() {
  if (geoMade) return geoMade
  const F = FERRO, kind = new Uint8Array(NB), ax = new Float32Array(NB), ay = new Float32Array(NB), az = new Float32Array(NB)
  for (let by = 0, o = 0; by < BOX_H; by++) for (let bx = 0; bx < BOX_W; bx++, o++) {
    const ex = BOX[0] + bx - F.cx, ey = BOX[1] + by - F.cy, r = Math.hypot(ex, ey)
    if (r <= F.liquid) {
      const l = Math.hypot(ex, ey, EYE)
      kind[o] = KIND_LIQUID; ax[o] = -ex / l; ay[o] = -ey / l; az[o] = EYE / l
    } else if (r <= F.rim && r >= F.liquid + .9) {
      // the dish (the 0.9 cells inside it stay dark: the seam where the liquid meets the wall)
      const g = (dishHeight(r + .5) - dishHeight(r - .5)) / Math.max(r, 1e-6), l = Math.hypot(g * ex, g * ey, 1)
      kind[o] = KIND_DISH; ax[o] = -g * ex / l; ay[o] = -g * ey / l; az[o] = 1 / l
    } else kind[o] = KIND_NONE
  }
  return (geoMade = { kind, ax, ay, az })
}
/** The dish's values and tones under the last light (it doesn't move, so a light keeps it). */
let dishFor = '', dishV = new Float32Array(0), dishT = new Uint8Array(0)
/** Whether the dish is shaded under this studio's light already. */
export const dishReady = (s: Studio) => dishFor === s.diffuse.join(',')
/** Drop the geometry and the dish's shading (the checks start a warm-up cold). */
export const forgetShade = () => { geoMade = null; dishFor = '' }
export function dishUnder(s: Studio) {
  const key = s.diffuse.join(',')
  if (key === dishFor) return
  const G = geo(), [lx, ly, lz] = s.diffuse, ll = Math.hypot(lx, ly, lz), Lx = lx / ll, Ly = ly / ll, Lz = lz / ll
  // the sheen: Blinn's half vector between the light and the view (straight above)
  const hl = Math.hypot(Lx, Ly, Lz + 1), hx = Lx / hl, hy = Ly / hl, hz = (Lz + 1) / hl
  dishV = new Float32Array(NB); dishT = new Uint8Array(NB)
  for (let o = 0; o < NB; o++) {
    if (G.kind[o] !== KIND_DISH) continue
    const nx = G.ax[o], ny = G.ay[o], nz = G.az[o], dif = Math.max(0, nx * Lx + ny * Ly + nz * Lz), spec = Math.max(0, nx * hx + ny * hy + nz * hz) ** 40
    const v = Math.min(1, .3 + .4 * dif + .6 * spec)
    dishV[o] = v; dishT[o] = ditherBand(v, BOX[0] + (o % BOX_W), BOX[1] + Math.floor(o / BOX_W))
  }
  dishFor = key
}

export interface Shaded { values: Raster; tones: Uint8Array }
/** The scratch a frame shades into (values and tones are rewritten over the dish box every frame). */
export function shadeScratch(): Shaded {
  return { values: createRaster(TILE, 'card', [BOX[0], BOX[1], BOX[2], BOX[3]]), tones: new Uint8Array(N) }
}

/** The dish and the liquid (heights `h` over the dish box) under a studio, into `out`. */
export function shadeFerro(h: Float32Array, s: Studio, out: Shaded): Shaded {
  const V = out.values.data, T = out.tones, G = geo(), g = rigOf(s)
  dishUnder(s)
  for (let by = 0, o = 0; by < BOX_H; by++) {
    const y = BOX[1] + by
    for (let bx = 0, i = y * COLS + BOX[0]; bx < BOX_W; bx++, o++, i++) {
      if (G.kind[o] !== KIND_LIQUID) { V[i] = dishV[o]; T[i] = dishT[o]; continue }
      // normals from the height field's central differences; a neighbour outside the liquid reads 0: use this cell
      const c = h[o], xp = h[o + 1] || c, xm = h[o - 1] || c, yp = h[o + BOX_W] || c, ym = h[o - BOX_W] || c
      const ddx = (xp - xm) / 2, ddy = (yp - ym) / 2, nl = 1 / Math.sqrt(ddx * ddx + ddy * ddy + 1)
      const v = reflect(-ddx * nl, -ddy * nl, nl, g, G.ax[o], G.ay[o], G.az[o])
      // three times the dish's dither, on the size and the tone alike: a lamp fades over the calm pool with no contour lines
      const d = v + 3 * BAYER[(y & 3) * 4 + ((BOX[0] + bx) & 3)]
      // the body: a dim, even stipple on alternate cells, so the black liquid reads as a surface (and half its dots to draw)
      V[i] = d > 1 ? 1 : v > .18 && d > .16 ? d : (BOX[0] + bx + y) & 1 ? 0 : .16; T[i] = bandOf(d)
    }
  }
  return out
}
