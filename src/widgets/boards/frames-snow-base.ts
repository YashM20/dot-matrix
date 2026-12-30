/**
 * FRAMES · the filling station in the snow (#934): the still part of a frame, baked once per lamp level (out, dim,
 * on) in slices (`stepSnowBase`), so a live frame only copies it and draws what moves.
 *
 * Back to front: the night sky, the misty far trees, the pines with snow on every tier, the ground and the road,
 * the haze of the canopy's light falling through the air, then the station: the price sign, the canopy with its
 * fascia and pillars, the pumps, the shop. Each level also keeps a light table (`light`): how much lamp and window
 * light reaches each scene cell, which lights the falling snow and the car; and `solid`, the station's cells, which
 * hide the far plane of snow.
 *
 * Values are dot sizes (sizeMin 0, no quantizing). Tones: faint, mid, idle and value carry the picture in four grey
 * steps, dithered across a step so a ramp reads soft. The one red (`active`) is the two prices; their panel glows
 * `activeDim`.
 */
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { H, W, Y0 } from './frames-skyline'
import {
  CANOPY, DOOR, FASCIA, HORIZON, ISLAND, LAMPS, PILLARS, PINES, POLE, PRICES, PUMP_TOP, PUMPS, ROOF, SHOP, SIGN, UNDER, WINDOW,
  farTrees, laneX, roadCentre, roadHalf, type Pine,
} from './frames-snow'

export const COLS = W, ROWS = H + Y0
export const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, GLOW = 5, RED = 6
/** A grey's tone by its value, dithered over a band so a slope of light shows no edge between steps. */
export const toneOf = (v: number) => (v > .8 ? VALUE : v > .56 ? IDLE : v > .3 ? MID : FAINT)
const dith = (v: number, x: number, y: number) => toneOf(v + .16 * (stbn(x, y, 9) - .5))
/** How much of each lamp level's light: out, dim, on. */
export const LEVEL = [0, .36, 1] as const

/** The tone names by code, and each one's index in the sampler's palette (-1: no dot). */
export const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
export const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
/** A baked level: values, tone codes, the sampler's tone indices, and the light table. */
export interface Base { fine: Float32Array; tone: Uint8Array; tones: Int8Array; light: Float32Array }
const bases: (Base | undefined)[] = [undefined, undefined, undefined]
/** The station's cells (scene cells): the far snow falls behind them. */
export const solid = new Uint8Array(W * H)
let into: Base

const inFrame = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
const at = (x: number, y: number) => (y + Y0) * COLS + x
function put(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); into.fine[i] = v; into.tone[i] = t } }
/** Light up to v: only where the cell holds less. */
function lift(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); if (v > into.fine[i]) { into.fine[i] = v; into.tone[i] = t } } }
function solidBox(x0: number, y0: number, x1: number, y1: number) { for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) solid[y * W + x] = 1 }

// ── light ─────────────────────────────────────────────────────────────────────
/** The cones under the four lamps, in the air: bright under each lamp, widening and fading toward the ground. */
export function coneAt(x: number, y: number): number {
  const d = y - LAMPS[0][1]
  if (d <= 0 || d > 46) return 0
  let c = 0
  for (const [lx] of LAMPS) {
    const hw = 1.2 + .42 * d, off = Math.abs(x + .5 - lx)
    if (off < hw) c += (1 - smoothstep(hw * .2, hw, off)) * (1.25 - .85 * smoothstep(0, 36, d))
  }
  return clamp(.55 * c)
}
/** The pool of lamp light on the ground: one soft oval under each lamp, and a wide skirt round them. */
function poolAt(x: number, y: number): number {
  if (y < HORIZON + 2) return 0
  let p = 0
  for (const [lx] of LAMPS) {
    const q = ((x + .5 - lx) / 24) ** 2 + ((y - 84) / 9) ** 2
    if (q < 1) p += (1 - q) * (1 - q)
  }
  const s = ((x + .5 - 129) / 70) ** 2 + ((y - 84) / 15) ** 2
  return clamp(.34 * p + (s < 1 ? .2 * (1 - s) * (1 - s) : 0))
}
/** The snow light in the air over the station: a faint dome. */
function domeAt(x: number, y: number): number { const d = Math.sqrt(((x - 129) / 64) ** 2 + ((y - 50) / 34) ** 2); return d < 1 ? .2 * (1 - d) * (1 - d) : 0 }
/** The shop window's light: on the snow in front of it, and a little in the air. */
function windowAt(x: number, y: number): number {
  const [wx0, , wx1, wy1] = WINDOW
  if (y > SHOP[3]) { const spread = (y - SHOP[3]) * .7, a = smoothstep(wx0 - 2 - spread, wx0 + 2, x) * (1 - smoothstep(wx1 - 1 + spread, wx1 + 4 + spread, x)); return .5 * a * (1 - smoothstep(SHOP[3], 94, y)) }
  if (x >= wx0 - 4 && x <= wx1 + 4 && y >= wy1 - 12 && y <= SHOP[3]) return .12
  return 0
}
function buildLight(level: number, light: Float32Array, y0: number, y1: number) {
  const k = LEVEL[level]
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) light[y * W + x] = clamp(k * (coneAt(x, y) + poolAt(x, y) + domeAt(x, y)) + windowAt(x, y))
}

// ── the land ──────────────────────────────────────────────────────────────────
/** The night sky: sparse faint dots up high, filling in toward the hazy horizon and the glow over the station. */
function sky(level: number, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
    const g = smoothstep(4, 62, y), dome = LEVEL[level] * domeAt(x, y)
    put(x, y, .24 + .2 * g + .3 * dome, g * g + 2 * dome > .45 + .3 * (stbn(x, y, 9) - .5) ? MID : FAINT)
  }
}
/** The far trees: an even grey band in the mist, darker than the sky behind it. */
function farBand() {
  for (let x = 0; x < W; x++) for (let y = Math.ceil(farTrees(x)); y < HORIZON + 1; y++) put(x, y, .3, FAINT)
}

/**
 * The tier of pine p that holds scene cell (x, y) (the topmost one), or -1. A pine is a stack of tiers, each a
 * skirt of boughs sweeping out and down to its hem; each starts a little inside the one above, so the hems overlap.
 */
function tierOf([cx, top, foot, half, near]: Pine, x: number, y: number): number {
  if (y < top || y >= foot) return -1
  const n = 4 + Math.round(2 * near) + (foot - top > 50 ? 2 : 0), span = (foot - top) / n, dx = Math.abs(x - cx)
  for (let k = 0; k < n; k++) {
    const a = top + span * (k - (k ? .45 : 0)), b = top + span * (k + 1)
    if (y < a || y >= b) continue
    const hem = half * (.25 + .75 * (k + 1) / n), u = (y + 1 - a) / (b - a)
    if (dx <= hem * (.12 + .88 * u) + .4 + .5 * (hash01(x, y, 9361) - .5)) return k
  }
  return -1
}
/**
 * One pine as a silhouette: a dark body, and snow lying on the upper edge of every tier where it is open to the sky.
 * The near pines are black with white snow; the far row is grey in the mist with grey snow.
 */
function pine(p: Pine) {
  const [cx, top, foot, half, near] = p, snowV = .55 + .35 * near, snowT = near > .3 ? VALUE : MID
  for (let y = Math.max(0, top); y < Math.min(H, foot); y++) for (let x = Math.floor(cx - half - 2); x <= Math.ceil(cx + half + 2); x++) {
    if (!inFrame(x, y) || tierOf(p, x, y) < 0) continue
    // under the canopy only its lit space shows: no pine there
    if (y > UNDER && x >= CANOPY[0] - 6 && x <= CANOPY[1] + 6) continue
    // the far plane of snow falls behind every pine
    solid[y * W + x] = 1
    if (tierOf(p, x, y - 1) < 0) put(x, y, snowV, snowT)
    else if (near > .3 && tierOf(p, x, y - 2) < 0) put(x, y, .8 * snowV, snowT === VALUE && hash01(x, y, 9362) < .5 ? VALUE : near > .8 ? IDLE : MID)
    else if (near > .8 && tierOf(p, x, y - 3) < 0) put(x, y, .55, hash01(x, y, 9366) < .5 ? IDLE : MID)
    else if (near < .3) put(x, y, .3, FAINT)
    else put(x, y, 0, 0)
  }
}

/**
 * The snow on the ground, a dot in every cell: a little brighter nearer the camera, soft drifts, and the light that
 * falls on it. The road comes in from the left horizon: packed snow, a pair of tyre tracks, a plowed bank along each
 * edge with a soft shadow outside it.
 */
function ground(light: Float32Array, y0: number, y1: number) {
  for (let y = y0; y < y1; y++) {
    const c = roadCentre(y), hw = roadHalf(y), lane = laneX(y), rw = .05 * hw + .45
    for (let x = 0; x < W; x++) {
      if (y < farTrees(x) + 1 && y < HORIZON + 1) continue
      const drift = .86 + .28 * valueNoise2(x / 15, y / 3.5, 9363), near = smoothstep(HORIZON, H, y)
      let b = (.3 + .2 * near) * drift + light[y * W + x]
      const off = Math.abs(x + .5 - c), bank = 1 + .07 * hw
      if (off < hw - bank) {
        const rut = Math.min(Math.abs(x + .5 - lane + .22 * hw), Math.abs(x + .5 - lane - .22 * hw))
        b *= rut < rw ? .22 : rut < rw + 1 ? .95 : .62
      } else if (off < hw) b = Math.max(b, .5) * 1.25
      else if (off < hw + 1.5 + .04 * hw) b *= .72
      const v = clamp(b)
      put(x, y, .22 + .62 * v, dith(v, x, y) || FAINT)
    }
  }
}
/** Snow poles down the left bank all the way, and the right one until the forecourt: a post, a reflector, a cap. */
function poles() {
  for (const y of [63, 65, 68, 72, 77, 84, 94]) for (const side of [-1, 1]) {
    if (side > 0 && y > 72) continue
    const x = Math.round(roadCentre(y) + side * (roadHalf(y) + 1.5 + .1 * (y - 61))), h = 2 + Math.round(.32 * (y - 61))
    for (let k = 1; k < h; k++) put(x, y - k, k === h - 2 ? .7 : .42, k === h - 2 ? IDLE : MID)
    put(x, y - h, .8, VALUE)
  }
}

/** The haze of lamp light in the air under the canopy, through the falling snow. */
function haze(level: number) {
  const k = LEVEL[level]
  if (!k) return
  for (let y = UNDER + 1; y < H; y++) for (let x = CANOPY[0] - 30; x < CANOPY[1] + 30; x++) {
    if (!inFrame(x, y) || solid[y * W + x]) continue
    const c = k * coneAt(x, y)
    if (c > .05 && stbn(x, y, 7) < 1.2 * c) lift(x, y, .24 + .55 * c, c > .42 ? IDLE : c > .18 ? MID : FAINT)
  }
}

// ── the station ───────────────────────────────────────────────────────────────
/** The prices: three-by-five digits, the decimal point a single cell. */
const DIGITS: Record<string, string> = { 1: '010110010010111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111', '.': '0' }
const PRICE = ['1.79', '1.89']
/** The plain pump pictogram on the sign's panel (no name, no logo): dark cells on the lit panel. */
const WORD: Record<string, string> = { F: '111100110100100', U: '101101101101111', E: '111100110100111', L: '100100100100111' }
function sign() {
  const [x0, y0, x1, y1] = SIGN
  solidBox(x0, y0 - 1, x1, y1); solidBox(POLE, y1, POLE + 1, ISLAND + 1)
  for (let x = x0 - 1; x <= x1 + 1; x++) { put(x, y0 - 1, .86, IDLE); if (stbn(x, y0 - 2, 5) < .35) put(x, y0 - 2, .6, IDLE) }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, x === x0 || x === x1 || y === y0 || y === y1 ? .5 : 0, x === x0 || x === x1 || y === y0 || y === y1 ? MID : 0)
  for (const [k, ch] of [...'FUEL'].entries()) for (let i = 0; i < 15; i++) if (WORD[ch][i] === '1') put(x0 + 3 + 4 * k + (i % 3), y0 + 3 + Math.floor(i / 3), .9, VALUE)
  for (let x = x0 + 2; x <= x1 - 2; x += 2) put(x, y0 + 10, .4, MID)
  for (const [k, py] of PRICES.entries()) {
    // the panel behind the digits glows a little red, then the digits
    for (let y = py - 1; y <= Math.min(py + 5, y1 - 1); y++) for (let x = x0 + 2; x <= x1 - 2; x++) if (stbn(x, y, 6) < .2) put(x, y, .26, GLOW)
    let x = x0 + 3
    for (const ch of PRICE[k]) {
      const g = DIGITS[ch]
      if (ch === '.') { put(x, py + 4, 1, RED); x += 2; continue }
      for (let i = 0; i < 15; i++) if (g[i] === '1') put(x + (i % 3), py + Math.floor(i / 3), 1, RED)
      x += 4
    }
  }
  for (let y = y1 + 1; y <= ISLAND + 1; y++) { put(POLE, y, .42, MID); put(POLE + 1, y, .26, FAINT) }
  for (let x = POLE - 2; x <= POLE + 3; x++) put(x, ISLAND + 1, .8, IDLE)
}

function canopy(level: number) {
  const on = LEVEL[level], [x0, x1] = CANOPY
  solidBox(x0 - 1, ROOF, x1 + 1, UNDER + 1)
  for (const p of PILLARS) solidBox(p, UNDER + 2, p + 1, ISLAND + 1)
  // the snow on the roof: a soft top edge, a thick lit layer, a cornice over the ends
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    if (stbn(x, ROOF, 5) < .7) put(x, ROOF, .66, IDLE)
    put(x, ROOF + 1, .88, VALUE); put(x, ROOF + 2, .8, IDLE)
  }
  // the fascia: a plain lit band (seams every 16 cells); out, it is a dark grey band
  for (let y = FASCIA; y < UNDER; y++) for (let x = x0; x <= x1; x++) {
    const rim = y === FASCIA || y === UNDER - 1, seam = (x - x0) % 16 === 0
    if (on > .5) put(x, y, rim ? .45 : seam ? .4 : .66 + .12 * (y === FASCIA + 2 ? 1 : 0), rim || seam ? MID : IDLE)
    else if (on > 0) put(x, y, rim ? .4 : .48, MID)
    else put(x, y, stbn(x, y, 8) < .5 ? .3 : 0, FAINT)
  }
  // the underside, lit round each lamp's housing
  for (let x = x0; x <= x1; x++) for (const y of [UNDER, UNDER + 1]) {
    let g = 0
    for (const [lx] of LAMPS) g += Math.max(0, 1 - Math.abs(x + .5 - lx) / 7)
    const v = on * clamp(g) * (y === UNDER ? .5 : .7)
    put(x, y, v > .12 ? .2 + v : y === UNDER ? .22 : 0, v > .4 ? IDLE : v > .12 ? MID : FAINT)
  }
  // the pillars: lit on the side facing the lamps
  for (const p of PILLARS) for (let y = UNDER + 2; y <= ISLAND; y++) {
    const fall = 1 - .4 * (y - UNDER) / (ISLAND - UNDER)
    put(p, y, on ? .3 + .35 * on * fall : .28, on > .5 ? IDLE : FAINT); put(p + 1, y, on ? .25 + .2 * on : .2, on > .5 ? MID : FAINT)
  }
}

/**
 * The pumps, an old pair: a glass globe on the head with snow on its crown, a face lit by the lamps with a dark dial
 * window and its figures, a darker lower body with its edge toward the light catching it, and a hose hanging in a loop
 * from the nozzle on its hook, dark against the light.
 */
function pumps(level: number) {
  const on = LEVEL[level], lit = (v: number, off: number) => off + (v - off) * on
  for (const c of PUMPS) {
    solidBox(c - 4, PUMP_TOP - 10, c + 4, ISLAND)
    const gy = PUMP_TOP - 4.5
    for (let y = PUMP_TOP - 10; y < PUMP_TOP; y++) for (let x = c - 4; x <= c + 4; x++) {
      const d = Math.sqrt((x - c) ** 2 + ((y + .5 - gy) * 1.15) ** 2)
      if (d < 3.6 && y + .5 < gy - 2.2) put(x, y, .9, VALUE)
      else if (d < 2.6) put(x, y, lit(x < c && y < gy ? .97 : .86, .42), on > .5 ? VALUE : MID)
      else if (d < 3.6) put(x, y, lit(.6, .36), on > .5 ? IDLE : MID)
      else if (y === PUMP_TOP - 1 && Math.abs(x - c) <= 1) put(x, y, .4, MID)
    }
    for (let y = PUMP_TOP; y < ISLAND; y++) for (let x = c - 4; x <= c + 4; x++) {
      const e = Math.abs(x - c), face = y > PUMP_TOP && y <= PUMP_TOP + 9 && e <= 3, dial = y >= PUMP_TOP + 2 && y <= PUMP_TOP + 5 && e <= 2
      if (y === PUMP_TOP && e === 4) continue
      if (y === PUMP_TOP) put(x, y, e >= 2 ? .88 : .6, e >= 2 ? VALUE : IDLE)
      else if (dial) put(x, y, y === PUMP_TOP + 3 && (x - c) % 2 === 0 ? lit(.95, .6) : 0, on > .5 ? VALUE : IDLE)
      else if (face) put(x, y, lit(.8, .34), on > .5 ? (y <= PUMP_TOP + 3 ? VALUE : IDLE) : MID)
      else if (x === c - 4) put(x, y, lit(.7, .3), on > .5 ? IDLE : FAINT)
      else put(x, y, lit(.36, .22), on > .5 ? MID : FAINT)
    }
    // the nozzle on its hook, and the hose from it down in a loop and back up into the body
    for (let y = PUMP_TOP + 3; y <= PUMP_TOP + 5; y++) put(c + 5, y, lit(.75, .4), on > .5 ? IDLE : MID)
    for (let k = 0; k <= 40; k++) {
      const u = k / 40, a = 1 - u, hx = a * a * (c + 5) + 2 * a * u * (c + 9.5) + u * u * (c + 4.6), hy = a * a * (PUMP_TOP + 6) + 2 * a * u * (ISLAND + 2) + u * u * (PUMP_TOP + 11)
      put(Math.round(hx - .5), Math.round(hy - .5), 0, 0)
    }
  }
  for (let x = PUMPS[0] - 8; x <= PUMPS[1] + 8; x++) { put(x, ISLAND, .9, on > .5 ? VALUE : IDLE); put(x, ISLAND + 1, .42, MID) }
  solidBox(PUMPS[0] - 8, ISLAND, PUMPS[1] + 8, ISLAND + 1)
}

/** The shop: snow on its roof with a few icicles, a dark wall, the lit window with shelves and the clerk, the door. */
function shop(light: Float32Array) {
  const [x0, y0, x1, y1] = SHOP, [wx0, wy0, wx1, wy1] = WINDOW, [dx0, dy0, dx1] = DOOR
  solidBox(x0 - 2, y0 - 3, x1, y1)
  for (let x = x0 - 2; x <= x1; x++) {
    if (stbn(x, y0 - 3, 5) < .6) put(x, y0 - 3, .62, IDLE)
    put(x, y0 - 2, .86, VALUE); put(x, y0 - 1, .76, IDLE)
    if (hash01(x, 1, 9364) < .22) put(x, y0, .45, MID)
  }
  for (let y = y0 + 1; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const v = .2 + .8 * light[y * W + x]
    put(x, y, .2 + .5 * v, toneOf(v) || FAINT)
  }
  for (let y = wy0 - 1; y <= wy1 + 1; y++) for (let x = wx0 - 1; x <= wx1 + 1; x++) {
    const frame = y === wy0 - 1 || y === wy1 + 1 || x === wx0 - 1 || x === wx1 + 1
    if (frame) { put(x, y, .45, MID); continue }
    const mull = x === (wx0 + wx1) >> 1, shelf = (y === wy0 + 6 || y === wy0 + 10) && (x & 1) === 0
    const v = .97 - .12 * (y - wy0) / (wy1 - wy0)
    put(x, y, mull ? 0 : shelf ? .6 : v, mull ? 0 : shelf ? IDLE : v > .86 ? VALUE : IDLE)
  }
  // the clerk at the till: a dark head and shoulders against the light
  for (let y = wy0 + 5; y <= wy1; y++) for (let x = wx1 - 6; x <= wx1 - 2; x++) {
    const head = y <= wy0 + 7, inHead = head && x >= wx1 - 5 && x <= wx1 - 3 && !(y === wy0 + 5 && (x === wx1 - 5 || x === wx1 - 3))
    if (inHead || (!head && y >= wy0 + 8)) put(x, y, 0, 0)
  }
  for (let x = wx0 - 2; x <= wx1 + 2; x++) put(x, wy1 + 2, .88, VALUE)
  for (let y = dy0; y <= y1; y++) for (let x = dx0; x <= dx1; x++) {
    const frame = x === dx0 || x === dx1 || y === dy0
    put(x, y, frame ? .45 : stbn(x, y, 9) < .7 ? .56 : 0, frame ? MID : IDLE)
  }
  put(dx0 + 1, dy0 + 10, .9, VALUE)
}

/** A soft bloom round each lit lamp under the canopy, in the air below it. */
function bloom(level: number) {
  const k = LEVEL[level]
  if (!k) return
  for (const [lx, ly] of LAMPS) for (let y = ly - 1; y <= ly + 6; y++) for (let x = lx - 6; x <= lx + 6; x++) {
    const d = Math.sqrt(((x + .5 - lx) / 1.2) ** 2 + (y + .5 - ly) ** 2), g = k * Math.max(0, 1 - d / 6)
    if (g > .08 && stbn(x, y, 14) < 1.4 * g) lift(x, y, .3 + .6 * g, g > .5 ? VALUE : g > .25 ? IDLE : MID)
  }
}

// ── the bake ──────────────────────────────────────────────────────────────────
/** Row bands of [y0, y1) in n parts. */
const bands = (y0: number, y1: number, n: number) => Array.from({ length: n }, (_, i): [number, number] => [y0 + Math.round((y1 - y0) * i / n), y0 + Math.round((y1 - y0) * (i + 1) / n)])
const PINE_ORDER = [...PINES].sort((a, c) => a[4] - c[4])
/**
 * A level's bake as small jobs (a few ms each on a desktop), so a warm-up slice never holds the main thread long:
 * the light table in bands, the sky in bands, the far trees, the ground in bands, the pines a few at a time over it, the poles,
 * the station, the haze and the lamps' bloom.
 */
function jobsFor(level: number, b: Base): (() => void)[] {
  const on = (fn: () => void) => () => { into = b; fn() }
  return [
    ...bands(0, H, 6).map(([y0, y1]) => on(() => buildLight(level, b.light, y0, y1))),
    ...bands(0, HORIZON, 3).map(([y0, y1]) => on(() => sky(level, y0, y1))),
    on(farBand),
    ...bands(HORIZON, H, 4).map(([y0, y1]) => on(() => ground(b.light, y0, y1))),
    ...[0, 4, 8, 12].map(i => on(() => { for (const p of PINE_ORDER.slice(i, i + 4)) pine(p) })),
    on(poles),
    on(() => { sign(); canopy(level); pumps(level) }),
    on(() => shop(b.light)),
    on(() => { haze(level); bloom(level) }),
    () => { for (let i = 0; i < b.tone.length; i++) b.tones[i] = i < Y0 * COLS ? -1 : TONE_IDX[b.tone[i]] },
  ]
}
/** Levels in the order they are baked: on first (every idle frame), then out and dim (a flicker). */
const ORDER = [2, 0, 1]
const building: ({ b: Base; jobs: (() => void)[]; next: number } | undefined)[] = [undefined, undefined, undefined]
function stepLevel(level: number): boolean {
  if (bases[level]) return false
  let s = building[level]
  if (!s) { const b: Base = { fine: new Float32Array(COLS * ROWS), tone: new Uint8Array(COLS * ROWS), tones: new Int8Array(COLS * ROWS), light: new Float32Array(W * H) }; s = building[level] = { b, jobs: jobsFor(level, b), next: 0 } }
  s.jobs[s.next++]()
  if (s.next < s.jobs.length) return true
  bases[level] = s.b; building[level] = undefined
  return false
}
/** One job of the bake, the lamps-on level first (`only`: that level alone); returns true while more remain. */
export function stepSnowBase(only?: number): boolean {
  const level = only ?? ORDER.find(l => !bases[l])
  if (level === undefined || bases[level]) return false
  stepLevel(level)
  return only === undefined ? ORDER.some(l => !bases[l]) : !bases[level]
}
export const snowBaseReady = (level?: number): boolean => (level === undefined ? bases.every(b => !!b) : !!bases[level])
/** The baked frame at lamp level `level` (the rest of its bake done now if a warm-up has not). */
export function baseAt(level: number): Base {
  while (stepLevel(level)) { /* finish the level's remaining jobs */ }
  return bases[level]!
}
