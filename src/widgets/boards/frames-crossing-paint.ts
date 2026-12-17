/**
 * FRAMES · the summer railway crossing (#458): one frame of the scene in `./frames-crossing.ts` as dot layers.
 *
 * The still part of a frame (sky, cloud, trees, fields, track, road, the far poles and the wires) depends only on the
 * time of day, so it is painted once per step of the dusk slider and copied each frame. Then, back to front: the
 * train, the near pole, the crossing signal and the barrier.
 *
 * Card cells carry all of it but the signal's lamps and the train's head light, big dots on their own sites. The fields
 * are a few deliberate marks: two dotted rows far off, then furrows running to the road's vanishing point. Near things over a bright cloud get a one-cell dark halo, and
 * the far poles and wires show as dark lines across it, so they read as silhouettes.
 *
 * Tones: white and greys only. The one red is the lit crossing lamp: one big dot, on one lamp at a time.
 */
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { dcos, dsin } from '../../engine/noise/dmath'
import { FULL, H, W, Y0, checkCrop, cropSites, type Crop } from './frames-skyline'
import {
  ARM, BELL, CR, HORIZON, LAMPS, LIFT, PIVOT, POLE, RAIL_F, RAIL_N, ROAD_X, XSIGN,
  cloud, poles, roadHalf, treeTop, wireCells, type Crossing,
} from './frames-crossing'
import { train } from './frames-crossing-train'

export const GRID: GridConfig = { cols: 192, rows: 108, pitch: 2.25 }
const COLS = GRID.cols, ROWS = GRID.rows
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value']
const FAINT = 1, GREY = 2, IDLE = 3, VALUE = 4
/** One step down the ladder, for the near things at dusk. */
const DOWN = [0, FAINT, FAINT, GREY, IDLE]
const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1)
const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
const base = { key: -1, fine: new Float32Array(COLS * ROWS), tone: new Uint8Array(COLS * ROWS) }
let paintedSig = ''
type Pt = [number, number]
/** Big dots this frame: the red lamp, the dark lamp, the train's head light. */
export const big: Record<'r' | 'g' | 'v', Pt[]> = { r: [], g: [], v: [] }

const at = (x: number, y: number) => (y + Y0) * COLS + x
const inFrame = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
/** Set scene cell (x, y) to value v in tone t (0 clears it). */
export function put(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); fine[i] = v; tone[i] = t } }
/** A near thing's halo: clear the cell when what is behind it is bright, so the thing stands out. */
function halo(x: number, y: number) { if (inFrame(x, y) && fine[at(x, y)] > .42) { const i = at(x, y); fine[i] = 0; tone[i] = 0 } }
/** A thin far line (a wire, a far pole): a dark gap across a bright cloud, a grey line over the sky. */
function ink(x: number, y: number, v: number, t: number) {
  if (!inFrame(x, y)) return
  const i = at(x, y)
  if (fine[i] > .42) { fine[i] = 0; tone[i] = 0 } else { fine[i] = v; tone[i] = t }
}
const toneOf = (v: number) => (v > .8 ? VALUE : v > .56 ? IDLE : v > .3 ? GREY : FAINT)
/** The weights of the three looks at time of day s (0 noon, .5 golden, 1 dusk). */
const looks = (s: number): [number, number, number] => (s <= .5 ? [1 - 2 * s, 2 * s, 0] : [0, 2 - 2 * s, 2 * s - 1])
const TREE = Float32Array.from({ length: W }, (_, x) => treeTop(x))
/** Is scene cell (x, y) clear of the road and of the feet of the near pole, the barrier's machine and the signal? */
const open = (x: number, y: number) => Math.abs(x + .5 - ROAD_X) > roadHalf(y) + 1 && !(x >= 18 && x <= 26) && !(x >= PIVOT[0] - 9 && x <= PIVOT[0] + 2) && !(x >= POLE - 3 && x <= POLE + 5)
/** The furrows run to the road's vanishing point, FURROW apart (in cells per row below it), from just off the road's edges. */
const VANISH = 58, EDGE = 58 / 39, FURROW = .6
/** How far (cells, across) scene point (x, y) is from the nearest furrow, against the furrow's half width there. */
function furrow(x: number, y: number): number {
  const d = y - VANISH, side = Math.abs(x - ROAD_X) / d - EDGE, n = Math.round(side / FURROW)
  if (n < 1) return 9
  return Math.abs(side - n * FURROW) * d / Math.max(.5, (EDGE + n * FURROW) / 2)
}

// ── the still part, per time of day ──────────────────────────────────────────
function sky(s: number) {
  const [a, b, c] = looks(s)
  for (let y = 0; y < HORIZON; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, cov = y < CR ? cloud.cover[i] : 0
    if (cov) {
      const v = a * cloud.noon[i] + b * cloud.gold[i] + c * cloud.dusk[i], n = stbn(x, y, 1)
      // the fringe is a thin dither; the body is solid, its dots sized by the light, the darkest parts thinned out.
      // The tone steps are dithered, so a slope of light reads as a soft ramp instead of bands
      if (cov < 1) { if (stbn(x, y, 2) < .5) put(x, y, .3 + .55 * v, toneOf(v)); continue }
      if (v < .22 && n > v * 4) continue
      put(x, y, clamp((.38 + .64 * v) * (.9 + .2 * n)), toneOf(v + .16 * (stbn(x, y, 9) - .5)))
      continue
    }
    // the sky: faint and dithered, hazier toward the horizon; at dusk dark up high over a glow behind the cloud
    const g = smoothstep(26, 63, y), dx = (x - 52) / 46, dy = (y - 50) / 30
    const v = a * (.14 + .16 * smoothstep(8, 62, y)) + b * (.12 + .24 * smoothstep(8, 62, y)) + c * (.06 + .6 * g * g + .4 * (1 - smoothstep(0, 1, Math.sqrt(dx * dx + dy * dy))))
    if (stbn(x, y, 0) < 1.3 * v + .02) put(x, y, .3 + .55 * Math.min(1, v), v > .62 ? IDLE : v > .4 ? GREY : FAINT)
  }
}

function ground(s: number) {
  const light = 1 - .45 * s
  // the tree line: a dense band of small dots, the crowns' tops catching the sun
  for (let x = 0; x < W; x++) for (let y = Math.ceil(TREE[x]); y < HORIZON + 1; y++) {
    const edge = y < TREE[x] + 1.5
    if (stbn(x, y, 3) < (edge ? .95 : .85)) put(x, y, edge ? .7 : .55, edge && s < .6 ? GREY : FAINT)
  }
  for (let y = HORIZON + 1; y < H; y++) for (let x = 0; x < W; x++) {
    const off = Math.abs(x + .5 - ROAD_X), hw = roadHalf(y), road = off < hw
    if (y >= RAIL_F - 1 && y <= RAIL_N + 1) {
      // the track: ballast, sleepers, the two rails (glinting at dusk); a smooth deck where the road crosses
      if (y === RAIL_F || y === RAIL_N) { const glint = s > .5 && hash01(x, y, 4571) < .5 * s; put(x, y, glint ? .95 : .8, glint || (y === RAIL_N && s < .6) ? VALUE : IDLE) }
      else if (road) put(x, y, .7, stbn(x, y, 5) < .5 * light ? GREY : FAINT)
      else if (x % 4 === 0 && y > RAIL_F && y < RAIL_N) put(x, y, .75, s < .6 ? GREY : FAINT)
      else if ((y === RAIL_F - 1 || y === RAIL_N + 1) && x % 2 === 0) put(x, y, .5, FAINT)
      continue
    }
    if (road) {
      const z = 600 / (y - 56)
      // edge lines, the centre dashes (longer as they come nearer), the stop lines either side of the crossing, and the
      // surface: an even light dither, so the road reads as asphalt and not as a hole in the fields
      if (off > hw - (y > 80 ? 2.2 : 1.2)) put(x, y, .85, s < .6 ? IDLE : GREY)
      else if (off < (y > 86 ? 1 : .6) && Math.floor(z / 2.5) % 2 === 0) put(x, y, .85, s < .6 ? VALUE : IDLE)
      else if ((y === 84 || y === 85) && x < ROAD_X - 1) put(x, y, .85, s < .6 ? VALUE : IDLE)
      else if (y === 67 && x > ROAD_X + 1) put(x, y, .75, IDLE)
      else if ((x + y) % 2 === 0) put(x, y, .45, s < .6 ? GREY : FAINT)
      continue
    }
    if (!open(x, y)) continue
    // the far meadow: two dotted rows; nearer, the furrows
    if (y < RAIL_F) { if ((y === 66 && x % 3 === 0) || (y === 68 && x % 2 === 0)) put(x, y, .45, FAINT); continue }
    if (furrow(x + .5, y + .5) < 1) put(x, y, .55, s < .6 ? GREY : FAINT)
  }
}

/** The far poles (behind the track) as ink lines with their crossarms, and every wire. */
function far() {
  for (const [x, top, foot, arms] of poles.slice(1)) {
    for (let y = top; y < foot; y++) ink(x, y, .8, GREY)
    for (const [y, hw] of arms) for (let dx = -hw; dx <= hw; dx++) ink(x + dx, y, .8, GREY)
  }
  for (const [x, y] of wireCells) ink(x, y, .62, GREY)
}

function paintBase(s: number) {
  fine.fill(0); tone.fill(0)
  sky(s); ground(s); far()
  base.fine.set(fine); base.tone.set(tone)
}
export const crossingBaseReady = (s: number): boolean => base.key === Math.round(clamp(s) * 40)
export function warmCrossingBase(s: number): void {
  const key = Math.round(clamp(s) * 40)
  if (base.key !== key) { paintBase(key / 40); base.key = key; paintedSig = '' }
}

// ── the near things ───────────────────────────────────────────────────────────
/**
 * The near things draw in two passes: first every cell they will cover clears the bright cells round it (a dark
 * halo, so they stand out against the cloud and the train), then they draw. A halo never eats a near thing's own dots.
 */
let pass = 0, late = false
function near(x: number, y: number, v: number, t: number) {
  if (pass) { put(x, y, v, late && v ? DOWN[t] || FAINT : t); return }
  halo(x - 1, y); halo(x + 1, y); halo(x, y - 1); halo(x, y + 1)
}

/** The near pole, left: concrete, lit on its left side, two crossarms with insulators. */
function nearPole() {
  const [x, top, foot, arms] = poles[0]
  for (let y = top; y < foot; y++) { near(x, y, .9, IDLE); near(x + 1, y, .85, GREY) }
  for (const [y, hw] of arms) {
    for (let dx = -hw; dx <= hw + 1; dx++) near(x + dx, y, .85, GREY)
    for (const dx of [-hw, 0, hw + 1]) near(x + dx, y - 1, .9, VALUE)
  }
}

/** The crossing signal: bell, X sign, the lamp bracket and housings. */
function signal() {
  for (let y = BELL[1] + 2; y < 93; y++) {
    // black and yellow bands low on the pole
    const band = y > 80 && Math.floor(y / 3) % 2 === 0
    near(POLE, y, .92, band ? VALUE : IDLE); near(POLE + 1, y, .9, band ? IDLE : GREY); near(POLE + 2, y, .85, band ? GREY : FAINT)
  }
  // the bell
  for (let y = BELL[1] - 3; y <= BELL[1] + 1; y++) for (let x = BELL[0] - 5; x <= BELL[0] + 5; x++) {
    const q = ((x + .5 - BELL[0]) / 4.2) ** 2 + ((y + .5 - BELL[1] - 1) / 3.6) ** 2
    if (q <= 1) near(x, y, .9, y >= BELL[1] ? VALUE : IDLE)
  }
  // the X sign: two boards four cells wide, striped
  for (const d of [1, -1]) for (let k = -16; k <= 16; k += .5) for (const p of [-1.5, -.5, .5, 1.5]) {
    const x = Math.round(XSIGN[0] + (k - d * p) * .7071 - .5), y = Math.round(XSIGN[1] + (d * k + p) * .7071 - .5)
    const stripe = Math.floor((k + 16) / 4) % 2 === 0
    near(x, y, .92, stripe ? VALUE : FAINT)
  }
  // the bracket and the two lamp housings: a dark plate, a hood over the top; the lamp itself is a big dot
  for (let x = LAMPS[0][0]; x <= LAMPS[1][0]; x++) near(x, LAMPS[0][1] - 7, .85, GREY)
  for (const [lx, ly] of LAMPS) for (let y = ly - 8; y <= ly + 6; y++) for (let x = lx - 7; x <= lx + 7; x++) {
    const r = Math.sqrt((x + .5 - lx) ** 2 + (y + .5 - ly) ** 2)
    if (r <= 2.2) { if (pass) put(x, y, 0, 0) }
    else if (r <= 5.4) near(x, y, .85, FAINT)
    else if (r <= 6.8 && y < ly - 1) near(x, y, .88, IDLE)
  }
}

/**
 * The barrier at the road's left edge: its machine (a box, the pivot near its top), and the striped arm hinged there,
 * across the near lane when down (0) and lifted to a steep slant when up (1), its counterweight on the short end.
 */
function barrier(arm: number) {
  const [px, py] = PIVOT
  for (let y = py - 2; y <= py + 11; y++) for (let x = px - 6; x <= px + 1; x++) {
    const edge = y === py - 2 || y === py + 11 || x === px - 6 || x === px + 1
    near(x, y, edge ? .88 : .7, edge ? GREY : FAINT)
  }
  const a = arm * LIFT, ca = dcos(a), sa = dsin(a)
  for (let k = -6; k <= ARM; k += .5) {
    const x = px + k * ca, y = py - k * sa
    for (const p of [0, 1]) {
      const cx = Math.round(x + p * sa), cy = Math.round(y + p * ca)
      if (k <= 0) near(cx, cy, .88, GREY)
      else { const stripe = Math.floor(k / 5) % 2 === 0; near(cx, cy, .92, stripe ? VALUE : GREY) }
    }
  }
  near(px, py, 1, VALUE)
}

/** Paint one frame: time of day s (0 noon to 1 dusk), the crossing's moment c, the frame index. */
export function paintCrossing(s: number, c: Crossing, fi: number) {
  const key = Math.round(clamp(s) * 40), sk = key / 40
  const sig = `${key}|${c.lamp}|${c.bell}|${c.arm}|${c.front === null ? '' : `${c.front}|${fi}`}`
  if (paintedSig === sig) return
  if (base.key !== key) { paintBase(sk); base.key = key }
  fine.set(base.fine); tone.set(base.tone)
  big.r.length = 0; big.g.length = 0; big.v.length = 0
  if (c.front !== null) train(c.front, fi, sk, put, big.v)
  late = sk > .6
  for (pass = 0; pass < 2; pass++) { nearPole(); signal(); barrier(c.arm) }
  // the bell's ring while it sounds: two arcs either side, near then far, on the beat
  if (c.bell >= 0) for (const side of [-1, 1]) for (let k = -3; k <= 3; k++) {
    const a = k * .2, r = c.bell ? 9 : 6.5
    put(Math.round(BELL[0] - .5 + side * r * dcos(a)), Math.round(BELL[1] + r * dsin(a)), .8, IDLE)
  }
  for (const [k, [lx, ly]] of LAMPS.entries()) (c.lamp === k ? big.r : big.g).push([lx, ly + Y0])
  for (let i = Y0 * COLS; i < tone.length; i++) fineTones[i] = TONE_IDX[tone[i]]
  paintedSig = sig
}

/** A crop's lookups into the frame's tables, built once per crop (the layers keep stable fields). */
function view(crop: Crop) {
  checkCrop(crop, 1)
  const { x0, cols } = crop
  const fineAt = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + x0 + Math.round(u * (cols - 1))
  const fineField: Field = (u, v) => fine[fineAt(u, v)] ?? 0, fineToneOf = (_: number, u: number, v: number) => TONES[tone[fineAt(u, v)] ?? 0]
  const full = x0 === 0 && cols === COLS
  const cFine = full ? fine : new Float32Array(cols * ROWS), cFineTones = full ? fineTones : new Int8Array(cols * ROWS).fill(-1)
  fineField.cells = { cols, rows: ROWS, data: cFine, tones: cFineTones }
  const shift = (sites: Pt[]) => cropSites(crop, sites)
  return (): Layer[] => {
    if (!full) {
      for (let y = Y0; y < ROWS; y++) {
        const s = y * COLS + x0, d = y * cols
        cFine.set(fine.subarray(s, s + cols), d)
        cFineTones.set(fineTones.subarray(s, s + cols), d)
      }
    }
    return [
      { field: fineField, toneOf: fineToneOf },
      { field: () => .95, sites: shift(big.v), size: 1.6, tone: 'value' },
      { field: () => .75, sites: shift(big.g), size: 2.2, tone: 'mid' },
      { field: () => 1, sites: shift(big.r), size: 2.4, tone: 'active' },
    ]
  }
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`: the card cells, then the big dots. */
export function crossingLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
