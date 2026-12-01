/**
 * FRAMES · the rain window (#457): one frame of the window as two dot layers.
 *
 * - The lattice (3 cells a dot): the bokeh. Every light is a disc; overlapping discs add like light (screen). Fog
 *   dims a disc to about half, so a clear streak shows the lights at full size. The red traffic light is the one
 *   `active` disc. Sites under a drop are cut, so the drop's own cells show through.
 * - The card cells: everything sharp. Each drop is a lens: its cells read the city flipped (`lensAt`), over a body lit
 *   by the lights round it, with a bright lower crescent, a dark upper rim and a highlight, so every drop is a bright
 *   textured cluster. Under it, the tower windows (fog hides some of them) and a dither of fog and sky glow from the
 *   blue-noise mask: fog thickens round the lights, like a lit mist.
 *
 * Values and tones go into flat tables once a frame; the layer fields only look them up.
 */
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { createRaster } from '../../engine/raster/raster'
import { blur } from '../../engine/raster/ops'
import { stbn } from '../../engine/halftone/mask'
import { clamp } from '../../engine/math'
import { H, W, Y0, beacons, builtAt, disc, lensAt, lightAt, lights, skyGlow, swayCell, windowAt } from './frames-city'
import type { Drop, Wet } from './frames-rain'

/** Card grid: 192 × 108 cells (16:9) at the TILE pitch; the glass is rows 10 to 107. */
export const GRID: GridConfig = { cols: 192, rows: 108, pitch: 2.25 }
const COLS = GRID.cols, ROWS = GRID.rows
/** The bokeh lattice: 3 cells a dot over the glass, 64 × 32 sites. */
export const K = 3, ORIGIN: [number, number] = [0, Y0]
const LC = Math.floor(COLS / K), LR = Math.floor((ROWS - Y0) / K)
const LAT: GridConfig = { cols: LC, rows: LR }
/** Tones by table index. */
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'active']
const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, RED = 5
/** The fog veil's base value: thick enough that a fogged pane reads as a field of small dots. */
const VEIL = .26
const toneByValue = (v: number) => (v > .82 ? VALUE : v > .55 ? IDLE : v > .3 ? MID : FAINT)

/** Look variants for the owner to compare (PR shots): fog strength, bokeh gain, drop lens strength. */
export interface Look { fog: number; bokeh: number; lens: number }
export const LOOK: Look = { fog: 1, bokeh: 1, lens: 1 }

const lat = new Float32Array(LC * LR), latTone = new Uint8Array(LC * LR), red = new Float32Array(LC * LR), clear = new Uint8Array(LC * LR)
const fine = new Float32Array(COLS * ROWS), fineTone = new Uint8Array(COLS * ROWS), wetMask = new Uint8Array(W * H)
const glowR = createRaster(LAT)
let glow = glowR.data
/** Lit-mist level at glass point (x, y): the bokeh round it, blurred. */
const glowAt = (x: number, y: number) => glow[clamp(Math.floor(y / K), 0, LR - 1) * LC + clamp(Math.floor(x / K), 0, LC - 1)]

// ── the bokeh ─────────────────────────────────────────────────────────────────
function bokeh(lt: number) {
  lat.fill(0); red.fill(0)
  for (const l of lights) {
    const [x, y] = lightAt(l, lt), r = l.r, ry = l.refl ? r * 2.2 : r, reach = Math.max(r, ry) + 1
    const i0 = Math.max(0, Math.floor((x - reach - 1) / K)), i1 = Math.min(LC - 1, Math.ceil((x + reach - 1) / K))
    const j0 = Math.max(0, Math.floor((y - reach - 1) / K)), j1 = Math.min(LR - 1, Math.ceil((y + reach - 1) / K))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i * K + 1 - x) / r, dy = (j * K + 1 - y) / ry, v = disc(Math.sqrt(dx * dx + dy * dy), r) * l.v
      if (v <= 0) continue
      const o = j * LC + i, into = l.red ? red : lat
      into[o] = 1 - (1 - into[o]) * (1 - v)
    }
  }
  glowR.data.set(lat)
  glow = blur(glowR, 3).data
}

// ── the drops ─────────────────────────────────────────────────────────────────
/** Mark 2: a drop (the bokeh site over it is cut); 1: a micro droplet (the site over it shrinks, a speck of texture). */
function put(x: number, y: number, v: number, tone: number, mark = 2) {
  if (x < 0 || y < 0 || x >= W || y >= H) return
  const g = y * W + x, c = (y + Y0) * COLS + x
  if (mark > wetMask[g]) wetMask[g] = mark
  if (v > fine[c] || tone === RED) { fine[c] = v; fineTone[c] = tone }
}
function drop(d: Drop, lt: number, look: Look) {
  const g = glowAt(d.x, d.y)
  if (d.r < 1.05) {
    // a micro droplet: one bright point, lit by what is behind it; a fresh landing flashes
    const v = clamp(.5 + .5 * g + .3 * d.glow + .2 * d.r)
    put(Math.round(d.x), Math.round(d.y), v, toneByValue(v), 1)
    return
  }
  const rx = d.run ? d.r * .82 : d.r, ry = d.run ? d.r * 1.2 : d.r * .94, M = clamp(15 / d.r, 3, 8) * look.lens, body = .28 + .34 * g
  for (let y = Math.floor(d.y - ry); y <= Math.ceil(d.y + ry); y++) for (let x = Math.floor(d.x - rx); x <= Math.ceil(d.x + rx); x++) {
    const dx = (x - d.x) / rx, dy = (y - d.y) / ry, q = Math.sqrt(dx * dx + dy * dy)
    if (q > 1) continue
    const [lv, isRed] = lensAt(d.x - (x - d.x) * M, d.y - (y - d.y) * M, lt)
    if (isRed) { put(x, y, .9, RED); continue }
    let v = Math.max(body, Math.min(1, lv * 1.3))
    if (dy > .15 && q > .5) v = Math.max(v, .7 + .5 * (q - .5))
    if (dy < -.2 && q > .78) v = .16
    put(x, y, v, toneByValue(v))
  }
  if (d.r >= 1.8) put(Math.round(d.x - .4 * rx), Math.round(d.y - .45 * ry), 1, VALUE)
  if (d.run) for (let k = 1; k <= 3; k++) put(Math.round(d.x), Math.round(d.y - ry - k * .9), .42 - .1 * k, MID)
}

// ── one frame ─────────────────────────────────────────────────────────────────
/** The two layer tables for loop time lt over the wet glass `wet`; `beat` is board time for the beacons. */
export function paint(lt: number, wet: Wet, look: Look = LOOK) {
  const { fog } = wet, off = [swayCell(0, lt), swayCell(1, lt), swayCell(2, lt)]
  bokeh(lt)
  fine.fill(0); fineTone.fill(0); wetMask.fill(0)
  for (const d of wet.drops) drop(d, lt, look)
  // the lattice: fog dims each disc; sites over a drop are cut
  for (let j = 0; j < LR; j++) for (let i = 0; i < LC; i++) {
    const o = j * LC + i, cx = i * K + 1, cy = j * K + 1, f = fog[Math.min(H - 1, cy) * W + Math.min(W - 1, cx)] * look.fog
    let cut = false, lit = false, dew = 1
    for (let y = cy - 1; y <= cy + 1 && !cut; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (y >= H) continue
      const m = wetMask[y * W + x]
      if (m === 2) { cut = true; break }
      if (m === 1) dew = .6
      if (!lit && windowAt(x, y, off) > 0) lit = true
    }
    // the fog is a lit veil: thin everywhere, brighter round the lights; a window shines through it
    const ff = Math.min(1, f), b = lat[o] * (1.25 - .3 * ff) * (.86 + .14 * stbn(i, j, 3)) * look.bokeh
    // a building lit from behind scatters less light into the fog than the sky glow does: towers read as dark columns
    let veil = lit && b < .3 ? 0 : ff * (VEIL + .35 * glow[o]) * (builtAt(cx, cy, off) ? .45 : 1)
    // thin veil: dithered presence at a fixed small dot (blue noise), so dark fog reads as grain, not a grid
    if (veil < .34) veil = stbn(i, j, 5) < veil / .34 * .8 ? .3 : 0
    // clear glass (a streak, a wipe) has no blur: the site goes, and the city shows sharp on the card cells below
    clear[o] = ff < .3 + .3 * stbn(i, j, 7) ? 1 : 0
    if (clear[o]) { lat[o] = 0; latTone[o] = 0; continue }
    const v = cut ? 0 : (1 - (1 - b) * (1 - veil)) * dew, rv = cut ? 0 : red[o] * (1 - .25 * ff) * dew
    if (rv > .15 && rv >= v * .6) { lat[o] = rv; latTone[o] = RED } else { lat[o] = v < .12 ? 0 : Math.min(1, v); latTone[o] = b < veil ? (v > .42 ? MID : FAINT) : toneByValue(v) }
  }
  // the card cells: windows, then the dither of fog and sky glow
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = y * W + x, c = (y + Y0) * COLS + x
    if (wetMask[g]) continue
    const f = Math.min(1, fog[g] * look.fog), w = windowAt(x, y, off)
    if (w > 0 && stbn(x, y, 1) >= f * .3) { const v = w * (1 - .12 * f); fine[c] = v; fineTone[c] = v > .9 ? VALUE : IDLE; continue }
    const density = builtAt(x, y, off) ? 0 : skyGlow(y)
    if (stbn(x, y) < density) { fine[c] = .34; fineTone[c] = FAINT }
  }
  // the lights through clear glass: small sharp discs (the red one stays red)
  for (const l of lights) {
    if (l.refl) continue
    const [lx, ly] = lightAt(l, lt), s = Math.max(.8, l.r * .22)
    for (let y = Math.max(0, Math.floor(ly - s)); y <= Math.min(H - 1, ly + s); y++) for (let x = Math.max(0, Math.floor(lx - s)); x <= Math.min(W - 1, lx + s); x++) {
      if ((x - lx) ** 2 + (y - ly) ** 2 > s * s || wetMask[y * W + x] || !clear[Math.min(LR - 1, Math.floor(y / K)) * LC + Math.min(LC - 1, Math.floor(x / K))]) continue
      const c = (y + Y0) * COLS + x
      fine[c] = l.red ? .95 : Math.max(fine[c], Math.min(1, l.v + .1)); fineTone[c] = l.red ? RED : toneByValue(fine[c])
    }
  }
  for (const [x, y, ph] of beacons) {
    const bx = x + off[0]
    if (((lt + ph) % 2) < .4 && bx >= 0 && bx < W && !wetMask[y * W + bx]) { fine[(y + Y0) * COLS + bx] = .95; fineTone[(y + Y0) * COLS + bx] = VALUE }
  }
}

const latField: Field = (u, v) => lat[Math.round(v * (LR - 1)) * LC + Math.round(u * (LC - 1))] ?? 0
const latToneOf = (_: number, u: number, v: number) => TONES[latTone[Math.round(v * (LR - 1)) * LC + Math.round(u * (LC - 1))] ?? 0]
const fineField: Field = (u, v) => fine[Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))] ?? 0
const fineToneOf = (_: number, u: number, v: number) => TONES[fineTone[Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))] ?? 0]
/** The painted frame as layers: the bokeh lattice, then the sharp card cells. */
export const glassLayers = (): Layer[] => [
  { field: latField, lattice: K, origin: ORIGIN, toneOf: latToneOf },
  { field: fineField, toneOf: fineToneOf },
]
/** Read-only views for the checks: the red sites and red cells this frame. */
export const redCount = () => { let n = 0; for (let i = 0; i < latTone.length; i++) if (latTone[i] === RED && lat[i] > 0) n++; return n }
export const redCells = () => { let n = 0; for (let i = 0; i < fineTone.length; i++) if (fineTone[i] === RED && fine[i] > 0) n++; return n }
