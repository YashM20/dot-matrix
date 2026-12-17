/**
 * FRAMES · the rain window (#457): one frame of the window as dot layers.
 *
 * - The lattice (2 cells a dot): the bokeh. Every light is a round disc with a smooth halftone falloff; overlapping
 *   discs add like light (screen). Fog dims them a little. The red traffic light is the one `active` disc. Where the
 *   glass is clear (a streak, a wipe) the blur goes: the site is dropped and the light shows sharp on the card cells.
 * - The card cells: the sharp things. The tower windows (fog softens them), the rooftop lights, the window frame, a
 *   calm blue-noise dither for the fog (thicker over the sky glow, thinner over the towers, so the skyline reads at
 *   rest), and the drops. A drop of 4 cells and up is a lens: its cells read the city flipped (`lensAt`), with a bright
 *   rim on its lower right, a dark rim elsewhere and a highlight. A small drop is one round dot. Every drop keeps a
 *   one-cell dark moat, so it reads round against the fog and the bokeh.
 *
 * Values and tones go into flat tables once a frame; the layer fields only look them up.
 */
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp } from '../../engine/math'
import { H, MULLION, SILL, W, Y0, beacons, builtAt, disc, lensVal, lightAt, lights, onPane, skyGlow, swayCell, windowAt } from './frames-city'
import type { Drop, Wet } from './frames-rain'
import { FULL, checkCrop, cropSites, type Crop } from './frames-skyline'

/** Card grid: 192 × 108 cells (16:9) at the TILE pitch; the glass is rows 10 to 107. */
export const GRID: GridConfig = { cols: 192, rows: 108, pitch: 2.25 }
const COLS = GRID.cols, ROWS = GRID.rows
/** The bokeh lattice: 2 cells a dot over the glass, 96 × 49 sites. */
export const K = 2, ORIGIN: [number, number] = [0, Y0]
const LC = Math.floor(COLS / K), LR = Math.floor((ROWS - Y0) / K)
/** Tones by table index. */
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'active']
const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, RED = 5
const toneByValue = (v: number) => (v > .82 ? VALUE : v > .55 ? IDLE : v > .3 ? MID : FAINT)
/** Fog dither density over open sky and over a tower (the towers stay darker, so the skyline reads through fog). */
const FOG_SKY = .16, FOG_TOWER = .015

/**
 * Look variants for the owner to compare (PR shots): fog strength, bokeh gain, drop lens strength, and the towers'
 * edges against the glow: 1 exact (the glow beside an edge goes on the card cells), 0 as before (cut out a whole
 * lattice site at a time, so edges step two cells), 2 soft (an edge site's dot shrinks with the tower's share of it).
 */
export interface Look { fog: number; bokeh: number; lens: number; edges: 0 | 1 | 2 }
export const LOOK: Look = { fog: 1, bokeh: 1, lens: 1, edges: 2 }

const lat = new Float32Array(LC * LR), latTone = new Uint8Array(LC * LR), latTones = new Int8Array(LC * LR).fill(-1), red = new Float32Array(LC * LR), clear = new Uint8Array(LC * LR)
/** 1: a site on a tower's edge (part tower, part sky): its glow goes on the card cells, so the edge is exact. */
const edge = new Uint8Array(LC * LR)
const fine = new Float32Array(COLS * ROWS), fineTone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1)
/** Tone code (0..5) → DotBuffer tone index (−1 = none/auto). */
const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
/** Pre-baked blue-noise and sky-glow tables (static across frames, built lazily on first paint or `prepare()`). */
let stbnLat: Float32Array | undefined, stbnFine: Float32Array | undefined
const SKY_GLOW = Float32Array.from({ length: H }, (_, y) => skyGlow(y))
function ensureGlassTables() {
  if (!stbnLat) stbnLat = Float32Array.from({ length: LC * LR }, (_, o) => stbn(o % LC, (o / LC) | 0, 7))
  if (!stbnFine) stbnFine = Float32Array.from({ length: W * H }, (_, g) => stbn(g % W, (g / W) | 0))
}
export const glassReady = (): boolean => stbnLat !== undefined && stbnFine !== undefined
export const warmGlass = (): void => { ensureGlassTables() }
/** 3: a drop's cell; 2: a big drop's dark moat (the bokeh site over it is cut too); 1: a small drop's moat (no fog). */
const wet = new Uint8Array(W * H)
/** Small drops as round dots, by size and brightness. */
type Pt = [number, number]
const small: Record<'s' | 'S' | 'b' | 'B', Pt[]> = { s: [], S: [], b: [], B: [] }
const siteOf = (x: number, y: number) => clamp(Math.floor(y / K), 0, LR - 1) * LC + clamp(Math.floor(x / K), 0, LC - 1)

// ── the bokeh ─────────────────────────────────────────────────────────────────
function bokeh(lt: number) {
  lat.fill(0); red.fill(0)
  for (const l of lights) {
    const [x, y] = lightAt(l, lt), r = l.r, reach = r + 1.5
    const i0 = Math.max(0, Math.floor((x - reach) / K)), i1 = Math.min(LC - 1, Math.ceil((x + reach) / K))
    const j0 = Math.max(0, Math.floor((y - reach) / K)), j1 = Math.min(LR - 1, Math.ceil((y + reach) / K))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i * K + .5 - x, dy = j * K + .5 - y, v = disc(Math.sqrt(dx * dx + dy * dy) / r, r) * l.v
      if (v <= 0) continue
      const o = j * LC + i, into = l.red ? red : lat
      into[o] = 1 - (1 - into[o]) * (1 - v)
    }
  }
}

// ── the drops ─────────────────────────────────────────────────────────────────
function put(x: number, y: number, v: number, tone: number) {
  if (x < 0 || y < 0 || x >= W || y >= H || !onPane(x, y)) return
  const c = (y + Y0) * COLS + x
  wet[y * W + x] = 3
  if (v > fine[c] || tone === RED) { fine[c] = v; fineTone[c] = tone }
}
function moat(x0: number, y0: number, rx: number, ry: number, mark: number) {
  for (let y = Math.floor(y0 - ry - 1.5); y <= Math.ceil(y0 + ry + 1.5); y++) for (let x = Math.floor(x0 - rx - 1.5); x <= Math.ceil(x0 + rx + 1.5); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H || wet[y * W + x]) continue
    const dx = (x - x0) / (rx + 1.2), dy = (y - y0) / (ry + 1.2)
    if (dx * dx + dy * dy <= 1) wet[y * W + x] = mark
  }
}
function drop(d: Drop, lt: number, look: Look) {
  if (d.r < 1.95) {
    // a small drop: one round dot, bright when a light is behind it, with a moat
    if (d.r < .6 || !onPane(Math.round(d.x), Math.round(d.y))) return
    const lv0 = lensVal(d.x, d.y, lt), lit = (lv0 < 0 ? 1 : lv0) > .35 || d.glow > 0, big = d.r > 1.45
    small[lit ? (big ? 'B' : 'b') : big ? 'S' : 's'].push([d.x, d.y + Y0])
    moat(d.x, d.y, d.r * .7, d.r * .7, 1)
    return
  }
  const rx = d.run ? d.r * .88 : d.r, ry = d.run ? d.r * 1.15 : d.r, M = clamp(14 / d.r, 2.5, 6) * look.lens, rim = 1 - .9 / d.r
  for (let y = Math.floor(d.y - ry); y <= Math.ceil(d.y + ry); y++) for (let x = Math.floor(d.x - rx); x <= Math.ceil(d.x + rx); x++) {
    const dx = (x - d.x) / rx, dy = (y - d.y) / ry, q = Math.sqrt(dx * dx + dy * dy)
    if (q > 1) continue
    if (q > rim) {
      // the rim: bright on the lower right, where the street's light gathers; dark (empty) elsewhere
      if (dy > .1 && dx > -.2 && dx + dy > .55) put(x, y, .95, VALUE)
      else if (onPane(x, y)) wet[y * W + x] = 3
      continue
    }
    const lv = lensVal(d.x - (x - d.x) * M, d.y - (y - d.y) * M, lt)
    if (lv < 0) { put(x, y, .9, RED); continue }
    // the body: a mid-grey lens, the flipped city's lights bright in it, lighter toward the bottom where light gathers
    const v = clamp(.56 + .1 * dy + .45 * lv)
    put(x, y, v, toneByValue(v))
  }
  if (d.r >= 2.4) put(Math.round(d.x - .42 * rx), Math.round(d.y - .42 * ry), 1, VALUE)
  moat(d.x, d.y, rx, ry, 2)
}

// ── the window frame ──────────────────────────────────────────────────────────
function frame() {
  const mark = (x: number, y: number, v: number, tone: number) => { const c = (y + Y0) * COLS + x; fine[c] = v; fineTone[c] = tone }
  for (let y = 0; y < SILL; y += 2) { mark(0, y, .34, FAINT); mark(W - 1, y, .34, FAINT); mark(MULLION[0], y, .34, FAINT); mark(MULLION[1], y, .34, FAINT) }
  for (let x = 0; x < W; x += 2) { mark(x, 0, .3, FAINT); mark(x, SILL, .34, FAINT) }
  // the sill's front edge catches the street light
  for (let x = 1; x < W; x += 2) mark(x, SILL + 2, .5, MID)
}

// ── one frame ─────────────────────────────────────────────────────────────────
/** The layer tables for loop time lt over the wet glass `w`. */
export function paint(lt: number, w: Wet, look: Look = LOOK) {
  ensureGlassTables()
  const STBN_LAT = stbnLat!, STBN_FINE = stbnFine!
  const { fog } = w, off = [swayCell(0, lt), swayCell(1, lt), swayCell(2, lt)]
  bokeh(lt)
  fine.fill(0); fineTone.fill(0); wet.fill(0)
  for (const k of Object.values(small)) k.length = 0
  for (const d of w.drops) drop(d, lt, look)
  // the lattice: fog dims each disc; a site over a drop or its moat, or off the panes, is cut; clear glass drops it
  for (let j = 0; j < LR; j++) for (let i = 0; i < LC; i++) {
    const o = j * LC + i, x = i * K, y = j * K, f = Math.min(1, fog[Math.min(H - 1, y) * W + x] * look.fog)
    clear[o] = f < .3 + .3 * STBN_LAT[o] ? 1 : 0
    let cut = !onPane(x, y) || !onPane(x + 1, Math.min(H - 1, y + 1))
    for (let yy = y; yy <= y + 1 && yy < H && !cut; yy++) for (let xx = x; xx <= x + 1; xx++) if (wet[yy * W + xx] >= 2) { cut = true; break }
    // the sky glows behind the skyline as a halftone ramp, the towers cut out of it dark; fog lifts it a little. A
    // site that is part tower carries only its bokeh: the glow there goes on the card cells beside the tower
    const yb = Math.min(H - 1, y + 1), built = +builtAt(x, y, off) + +builtAt(x + 1, y, off) + +builtAt(x, yb, off) + +builtAt(x + 1, yb, off)
    edge[o] = !cut && look.edges === 1 && built > 0 && built < 4 ? 1 : 0
    const part = look.edges === 2 ? Math.sqrt(1 - built / 4) : 1
    const sky = built === 4 || edge[o] || (!look.edges && builtAt(x, y, off)) ? 0 : part * SKY_GLOW[y] * (.75 + .3 * f), b = clear[o] ? 0 : lat[o] * (1.2 - .3 * f) * look.bokeh
    const v = cut ? 0 : clear[o] ? sky * .2 : 1 - (1 - b) * (1 - sky), rv = cut || clear[o] ? 0 : red[o] * (1.05 - .2 * f)
    if (rv > .15 && rv >= v * .6) { lat[o] = Math.min(1, rv); latTone[o] = RED } else { lat[o] = v < .1 ? 0 : Math.min(1, v); latTone[o] = b < sky ? (v > .42 ? MID : FAINT) : v > .7 ? VALUE : toneByValue(v) }
    latTones[o] = TONE_IDX[latTone[o]]
  }
  // the card cells: windows, then the calm fog dither (thicker over the sky glow than over the towers)
  for (let y = 0; y < SILL - 1; y++) for (let x = 0; x < W; x++) {
    const g = y * W + x, c = (y + Y0) * COLS + x
    if (wet[g] || !onPane(x, y)) continue
    const f = Math.min(1, fog[g] * look.fog), win = windowAt(x, y, off)
    if (win > 0) { const v = win * (1 - .2 * f); fine[c] = v; fineTone[c] = v > .88 ? VALUE : v > .5 ? IDLE : MID; continue }
    const inTower = builtAt(x, y, off), density = inTower ? f * FOG_TOWER : f * FOG_SKY
    if (STBN_FINE[g] < density) { fine[c] = .42; fineTone[c] = FAINT }
    // the glow beside a tower's edge: one dot a cell, half the lattice dot's size, so it carries the same light
    if (!inTower && edge[siteOf(x, y)]) {
      const o = siteOf(x, y), v = SKY_GLOW[y] * (.75 + .3 * f) * (clear[o] ? .2 : 1)
      if (v >= .1 && v > fine[c]) { fine[c] = v; fineTone[c] = v > .42 ? MID : FAINT }
    }
  }
  // the lights through clear glass: small sharp discs (the red one stays red)
  for (const l of lights) {
    const [lx, ly] = lightAt(l, lt), s = l.red ? 2.2 : Math.max(.8, l.r * .25)
    for (let y = Math.max(0, Math.floor(ly - s)); y <= Math.min(H - 1, ly + s); y++) for (let x = Math.max(0, Math.floor(lx - s)); x <= Math.min(W - 1, lx + s); x++) {
      if ((x - lx) ** 2 + (y - ly) ** 2 > s * s || wet[y * W + x] || !onPane(x, y) || !clear[siteOf(x, y)]) continue
      const c = (y + Y0) * COLS + x
      fine[c] = l.red ? .95 : Math.max(fine[c], Math.min(1, l.v + .1)); fineTone[c] = l.red ? RED : toneByValue(fine[c])
    }
  }
  for (const [x, y, ph] of beacons) {
    const bx = x + off[0]
    if (((lt + ph) % 2.5) < .5 && bx >= 0 && bx < W && y >= 0 && onPane(bx, y) && !wet[y * W + bx]) { fine[(y + Y0) * COLS + bx] = .95; fineTone[(y + Y0) * COLS + bx] = VALUE }
  }
  frame()
  for (let i = Y0 * COLS; i < fineTone.length; i++) fineTones[i] = TONE_IDX[fineTone[i]]
}

const dots = (sites: Pt[], size: number, v: number, tone: Tone): Layer => ({ field: () => v, sites, size, tone })
/** A crop's lookups into the frame's tables, built once per crop (the layers keep stable fields). */
function view(crop: Crop) {
  checkCrop(crop, K)
  const { x0, cols } = crop
  const lc = Math.floor(cols / K), lx = x0 / K
  const latAt = (u: number, v: number) => Math.round(v * (LR - 1)) * LC + lx + Math.round(u * (lc - 1))
  const fineAt = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + x0 + Math.round(u * (cols - 1))
  const latField: Field = (u, v) => lat[latAt(u, v)] ?? 0, latToneOf = (_: number, u: number, v: number) => TONES[latTone[latAt(u, v)] ?? 0]
  const fineField: Field = (u, v) => fine[fineAt(u, v)] ?? 0, fineToneOf = (_: number, u: number, v: number) => TONES[fineTone[fineAt(u, v)] ?? 0]
  const full = x0 === 0 && cols === COLS
  const cLat = full ? lat : new Float32Array(lc * LR), cLatTones = full ? latTones : new Int8Array(lc * LR).fill(-1)
  const cFine = full ? fine : new Float32Array(cols * ROWS), cFineTones = full ? fineTones : new Int8Array(cols * ROWS).fill(-1)
  latField.cells = { cols: lc, rows: LR, data: cLat, tones: cLatTones }
  fineField.cells = { cols, rows: ROWS, data: cFine, tones: cFineTones }
  const shift = (sites: Pt[]) => cropSites(crop, sites)
  return (): Layer[] => {
    if (!full) {
      for (let j = 0; j < LR; j++) {
        const s = j * LC + lx, d = j * lc
        cLat.set(lat.subarray(s, s + lc), d)
        cLatTones.set(latTones.subarray(s, s + lc), d)
      }
      for (let y = Y0; y < ROWS; y++) {
        const s = y * COLS + x0, d = y * cols
        cFine.set(fine.subarray(s, s + cols), d)
        cFineTones.set(fineTones.subarray(s, s + cols), d)
      }
    }
    return [
      { field: latField, lattice: K, origin: ORIGIN, toneOf: latToneOf },
      { field: fineField, toneOf: fineToneOf },
      dots(shift(small.s), 2.2, .7, 'idle'), dots(shift(small.S), 2.8, .7, 'idle'), dots(shift(small.b), 2.2, .95, 'value'), dots(shift(small.B), 2.8, .95, 'value'),
    ]
  }
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`: the bokeh lattice, the sharp card cells, then the small drops. */
export function glassLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
