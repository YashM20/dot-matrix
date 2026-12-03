/**
 * FRAMES · the summer railway crossing (#458): one frame of the scene in `./frames-crossing.ts` as dot layers.
 *
 * The still part of a frame (sky, cloud, trees, fields, track, road, the far poles and the wires) depends only on the
 * time of day, so it is painted once per step of the dusk slider and copied each frame. Then, back to front: the
 * train, the near pole, the crossing signal, the barrier, and the cloud shadow over the ground.
 *
 * Card cells carry nearly all of it. The near grass is a 2-cell lattice of bigger tufts; the signal's lamps and the
 * train's head light are big dots on their own sites. Near things over a bright cloud get a one-cell dark halo, and
 * the far poles and wires show as dark lines across it, so they read as silhouettes.
 *
 * Tones: white and greys only. The one red is the lit crossing lamp: one big dot, on one lamp at a time.
 */
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { dcos, dsin } from '../../engine/noise/dmath'
import { fbm2 } from '../../engine/noise/gradient'
import { FULL, H, W, Y0, checkCrop, cropSites, type Crop } from './frames-skyline'
import {
  ARM, BELL, CR, GRASS, HORIZON, LAMPS, PIVOT, POLE, RAIL_F, RAIL_N, ROAD_X, XSIGN,
  cloud, poles, roadHalf, treeTop, wireCells, type Crossing,
} from './frames-crossing'
import { train } from './frames-crossing-train'

export const GRID: GridConfig = { cols: 192, rows: 108, pitch: 2.25 }
const COLS = GRID.cols, ROWS = GRID.rows
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value']
const FAINT = 1, GREY = 2, IDLE = 3, VALUE = 4
/** One step down the ladder, for the cloud shadow. */
const DOWN = [0, 0, FAINT, GREY, IDLE]
export const K = 2
const LC = COLS / K, LR = Math.floor((ROWS - Y0) / K)
/** Scene rows from which the near grass is a lattice of tufts. */
const NEAR_Y = 86
const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), lat = new Float32Array(LC * LR)
const base = { key: -1, fine: new Float32Array(COLS * ROWS), tone: new Uint8Array(COLS * ROWS), lat: new Float32Array(LC * LR) }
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
/** Is scene cell (x, y) of the near grass on the lattice (not the road, not the feet of the near pole or the signal)? */
const tuft = (x: number, y: number) => y >= NEAR_Y && Math.abs(x + .5 - ROAD_X) > roadHalf(y) + 1 && !(x >= 145 && x <= 175) && !(x >= 18 && x <= 26)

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
    const g = GRASS[y * W + x], near = smoothstep(HORIZON, H, y), off = Math.abs(x + .5 - ROAD_X), hw = roadHalf(y), road = off < hw
    if (y >= RAIL_F - 1 && y <= RAIL_N + 1) {
      // the track: ballast, sleepers, the two rails (glinting at dusk); a smooth deck where the road crosses
      if (y === RAIL_F || y === RAIL_N) { const glint = s > .5 && hash01(x, y, 4571) < .5 * s; put(x, y, glint ? .95 : .8, glint || (y === RAIL_N && s < .6) ? VALUE : IDLE) }
      else if (road) put(x, y, .7, stbn(x, y, 5) < .5 * light ? GREY : FAINT)
      else if (x % 4 === 0 && y > RAIL_F && y < RAIL_N) put(x, y, .75, s < .6 ? GREY : FAINT)
      else if (stbn(x, y, 5) < .62) put(x, y, .45 + .2 * stbn(x, y, 10), FAINT)
      continue
    }
    if (road) {
      const z = 600 / (y - 56)
      // edge lines, the centre dashes (longer as they come nearer), the stop lines either side of the crossing
      if (off > hw - (y > 80 ? 2.2 : 1.2)) put(x, y, .85, s < .6 ? IDLE : GREY)
      else if (off < (y > 86 ? 1 : .6) && Math.floor(z / 5) % 2 === 0) put(x, y, .85, s < .6 ? VALUE : IDLE)
      else if ((y === 84 || y === 85) && x < ROAD_X - 1) put(x, y, .85, s < .6 ? VALUE : IDLE)
      else if (y === 67 && x > ROAD_X + 1) put(x, y, .75, IDLE)
      else if (stbn(x, y, 6) < .1) put(x, y, .4, FAINT)
      continue
    }
    // fields: crop rows far off, tufts nearer, brighter where the grass catches the sun
    if (tuft(x, y)) continue
    if (stbn(x, y, 4) < .42 + .5 * g) { const v = .5 + .4 * g * (.5 + .5 * near), lit = g * light; put(x, y, v, lit > .66 ? IDLE : lit > .36 ? GREY : FAINT) }
  }
  // the near grass: big tufts on the lattice
  for (let j = NEAR_Y / K; j < LR; j++) for (let i = 0; i < LC; i++) {
    const x = i * K, y = j * K
    if (!tuft(x, y) || !tuft(x + 1, y)) continue
    const g = GRASS[y * W + x]
    if (stbn(i, j, 7) < .3 + .6 * g) lat[j * LC + i] = (.35 + .6 * g) * light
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
  fine.fill(0); tone.fill(0); lat.fill(0)
  sky(s); ground(s); far()
  base.fine.set(fine); base.tone.set(tone); base.lat.set(lat)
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

/** The crossing signal: bell, X sign, the lamp bracket and housings, the mechanism box. */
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
  // the mechanism box at the pole's foot
  for (let y = 72; y < 92; y++) for (let x = PIVOT[0] - 4; x <= PIVOT[0] + 3; x++) {
    const edge = y === 72 || y === 91 || x === PIVOT[0] - 4 || x === PIVOT[0] + 3
    near(x, y, edge ? .88 : .7, edge ? GREY : FAINT)
  }
}

/** The barrier: a striped arm swinging from the pivot (1 up, 0 down), its counterweight behind. */
function barrier(arm: number) {
  const a = arm * Math.PI / 2, ca = dcos(a), sa = dsin(a), [px, py] = PIVOT
  for (let k = -7; k <= ARM; k += .5) {
    const x = px - k * ca, y = py - k * sa
    for (const p of [0, 1]) {
      const cx = Math.round(x - p * sa), cy = Math.round(y + p * ca)
      if (k <= 0) near(cx, cy, .88, GREY)
      else { const stripe = Math.floor(k / 5) % 2 === 0; near(cx, cy, .92, stripe ? VALUE : FAINT) }
    }
  }
  near(px, py, 1, VALUE)
}

/** The cloud shadow over the ground at column cx: everything under it a step darker. */
const SHADOW_N = Float32Array.from({ length: H }, (_, y) => 1 + .3 * fbm2(y / 5, 3.5, 2, 4574))
const shadowHalf = (y: number) => (14 + .8 * (y - 57)) * SHADOW_N[Math.min(H - 1, y)]
function shadow(cx: number) {
  if (cx < -120 || cx > W + 120) return
  for (let y = 57; y < H; y++) {
    const hw = shadowHalf(y), x0 = Math.max(0, Math.ceil(cx - hw)), x1 = Math.min(W - 1, Math.floor(cx + hw))
    for (let x = x0; x <= x1; x++) { const i = at(x, y); fine[i] *= .55; tone[i] = DOWN[tone[i]] }
  }
  for (let j = Math.ceil(57 / K); j < LR; j++) for (let i = 0; i < LC; i++) if (Math.abs(i * K + 1 - cx) < shadowHalf(j * K)) lat[j * LC + i] *= .55
}

/** Paint one frame: time of day s (0 noon to 1 dusk), the crossing's moment c, the shadow's column, the frame index. */
export function paintCrossing(s: number, c: Crossing, shadowAt: number, fi: number) {
  const key = Math.round(clamp(s) * 40), sk = key / 40
  if (base.key !== key) { paintBase(sk); base.key = key }
  fine.set(base.fine); tone.set(base.tone); lat.set(base.lat)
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
  shadow(shadowAt)
}

const latTone = (x: number): Tone => (x > .75 ? 'idle' : x > .5 ? 'mid' : 'faint')
/** A crop's lookups into the frame's tables, built once per crop (the layers keep stable fields). */
function view(crop: Crop) {
  checkCrop(crop, K)
  const { x0, cols } = crop
  const lc = Math.floor(cols / K), lx = x0 / K
  const latAt = (u: number, v: number) => Math.round(v * (LR - 1)) * LC + lx + Math.round(u * (lc - 1))
  const fineAt = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + x0 + Math.round(u * (cols - 1))
  const latField: Field = (u, v) => { const x = lat[latAt(u, v)] ?? 0; return x < .12 ? 0 : x }
  const fineField: Field = (u, v) => fine[fineAt(u, v)] ?? 0, fineToneOf = (_: number, u: number, v: number) => TONES[tone[fineAt(u, v)] ?? 0]
  const shift = (sites: Pt[]) => cropSites(crop, sites)
  return (): Layer[] => [
    { field: latField, lattice: K, origin: [0, Y0], toneOf: latTone },
    { field: fineField, toneOf: fineToneOf },
    { field: () => .95, sites: shift(big.v), size: 1.6, tone: 'value' },
    { field: () => .75, sites: shift(big.g), size: 2.2, tone: 'mid' },
    { field: () => 1, sites: shift(big.r), size: 2.4, tone: 'active' },
  ]
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`: the near grass lattice, the card cells, then the big dots. */
export function crossingLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
