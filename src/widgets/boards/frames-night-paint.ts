/**
 * FRAMES · the night city (#468): one frame of the scene in `./frames-night.ts` as dot layers.
 *
 * Each depth pans by its own share (`DEPTH`), in whole cells so windows stay on the grid. An occupancy table says
 * which depth is nearest at every cell; each pass draws only where its depth shows. The card cells hold the sky,
 * the towers' windows and edges, the street, the train and the river; the near towers' windows and red lights are
 * big dots on their own sites; the bokeh nearest the camera is a 2-cell lattice of soft discs.
 *
 * Tones: white and greys carry the city. The accent (`active`) is the nearer red light and its dim step (`activeDim`)
 * the farther and softer red: warning lights on most towers, tail-light trails, red signs and windows, a haze over
 * the street that fades up into the lower towers, the clouds' underside, and the river's streaks. Every red choice
 * scales with `look.red`, so the lighter-red look shows about half as much.
 */
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { dcos, dsin, TAU } from '../../engine/noise/dmath'
import { FULL, H, W, Y0, bokehInto, cellOf, checkCrop, cropSites, type Crop } from './frames-skyline'
import {
  BANK, DEPTH, FAR, FG, LANDMARK, LANE_E, LOOK, MID, NEAR, P, RED_TIP, RIVER, SKY, SPAN, STREET, VIA, VIA_D, M,
  beacons, bokeh, cars, depthOf, driftAt, lamps, litAt, planes, searchlights, shops, signs, tvAt, type Look, type Switch,
} from './frames-night'

export const GRID: GridConfig = { cols: 192, rows: 108, pitch: 2.25 }
const COLS = GRID.cols, ROWS = GRID.rows
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const FAINT = 1, GREY = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6
/** One step down the ladder, for a reflection: white to grey, red to dim red. */
const DOWN = [0, 0, FAINT, GREY, IDLE, DIM, DIM]
export const K = 2
const LC = COLS / K, LR = Math.floor((ROWS - Y0) / K)
const fine = new Float32Array(COLS * ROWS), fineTone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1), lat = new Float32Array(LC * LR), occ = new Uint8Array(W * H)
const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
type Pt = [number, number]
const big: Record<'v' | 'i' | 'r' | 'd', Pt[]> = { v: [], i: [], r: [], d: [] }
/** Light sources the river mirrors this frame: x, value, tone, streak length (rows). */
const glints: [number, number, number, number][] = []
/** Light value at scene cell (x, y), a red one always winning over a grey one. */
function set(x: number, y: number, v: number, tone: number) {
  if (x < 0 || x >= W || y < 0 || y >= H) return
  const c = (y + Y0) * COLS + x
  if (v > fine[c] || (tone >= DIM && fineTone[c] < DIM)) { fine[c] = v; fineTone[c] = tone }
}
const shows = (x: number, y: number, d: number) => x >= 0 && x < W && y >= 0 && y < H && occ[y * W + x] <= d
/** A blink with soft edges: up over .12 s, held, down by .6 s, once a period. */
const blink = (lt: number, period: number, phase: number) => { const s = (lt + phase) % period; return s >= .6 ? 0 : smoothstep(0, .12, s) * (1 - smoothstep(.48, .6, s)) }
/** The landmark's red light: up over .2 s, held, down over .2 s, on from 1 s to 2.4 s of every 4. */
export const redLevel = (lt: number) => { const s = lt % 4; return s < 1 || s > 2.4 ? 0 : smoothstep(1, 1.2, s) * (1 - smoothstep(2.2, 2.4, s)) }

function occupancy(off: readonly number[]) {
  occ.fill(SKY)
  for (const [d, p] of planes.entries()) {
    const code = depthOf(d), o = off[code]
    const ww = p.w + 2 * p.m, x0 = Math.max(0, o - p.m), x1 = Math.min(W, ww + o - p.m)
    for (let y = 0; y < H; y++) { const row = y * ww + p.m - o; for (let x = x0; x < x1; x++) if (p.mask[row + x] && occ[y * W + x] < code) occ[y * W + x] = code }
  }
  // the viaduct: a deck three rows deep and a pillar every 24 cells down to the street
  for (let x = 0; x < W; x++) {
    const pillar = (((x - off[VIA_D]) % 24) + 24) % 24 < 2
    for (let y = VIA; y < (pillar ? STREET : VIA + 3); y++) if (occ[y * W + x] < VIA_D) occ[y * W + x] = VIA_D
  }
}

/** Static tables, built lazily on first paint or in slices via `prepare()`: blue-noise thresholds and the cloud band. */
const CM = 16, CW = W + 2 * CM, CLOUD_ROWS = 35
let skyT: Float32Array | undefined, skyS: Float32Array | undefined, hazeT: Float32Array | undefined, riverT: Float32Array | undefined, cloudBand: Float32Array | undefined
const fillStbn = (slice: number) => {
  const a = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = stbn(x, y, slice)
  return a
}
function buildCloud(): Float32Array {
  const c = new Float32Array(CW * CLOUD_ROWS)
  for (let y = 0; y < CLOUD_ROWS; y++) {
    const band = smoothstep(3, 10, y) * (1 - smoothstep(24, 34, y))
    for (let x = 0; x < CW; x++) c[y * CW + x] = band * smoothstep(.52, .74, .65 * valueNoise2((x - CM) / 16, y / 4, 4704) + .35 * valueNoise2((x - CM) / 6, y / 2.5, 4705))
  }
  return c
}
export const nightReady = (): boolean => !!(skyT && skyS && hazeT && riverT && cloudBand)
export function stepNightTables(): boolean {
  if (!skyT) { skyT = fillStbn(1); return true }
  if (!skyS) { skyS = fillStbn(5); return true }
  if (!hazeT) { hazeT = fillStbn(9); return true }
  if (!riverT) { riverT = fillStbn(8); return true }
  if (!cloudBand) { cloudBand = buildCloud(); return false }
  return false
}
function ensureNightTables() { while (stepNightTables()) { /* finish remaining tables */ } }

/** How the street haze swells and thins along the street (a slow noise, 0 to 1). */
const HAZE_N = Float32Array.from({ length: W }, (_, x) => valueNoise2(x / 22, .5, 4706))

/** Is sky cell (x, y) a narrow slit between towers (a tower within 3 cells on both sides)? Slits stay dark. */
function slit(x: number, y: number) {
  const row = y * W
  let l = false, r = false
  for (let k = 1; k <= 3; k++) { if (x - k >= 0 && occ[row + x - k] !== SKY) l = true; if (x + k < W && occ[row + x + k] !== SKY) r = true }
  return l && r
}

/**
 * The roofline this frame, smoothed: per column the top of the skyline with every gap up to 25 cells wide bridged at
 * the lower of the two roofs either side (a min then a max filter), then blurred over 17 cells. The glow peaks just
 * above it and fades out below it, so a gap between towers shows the glow thinning out instead of a pale block.
 */
const top = new Float32Array(W), tmp = new Float32Array(W), roof = new Float32Array(W)
const filter = (src: Float32Array, dst: Float32Array, r: number, pick: (a: number, b: number) => number) => {
  for (let x = 0; x < W; x++) { let v = src[x]; for (let k = -r; k <= r; k++) v = pick(v, src[Math.max(0, Math.min(W - 1, x + k))]); dst[x] = v }
}
function roofline(bridge: number) {
  for (let x = 0; x < W; x++) { let y = 0; while (y < STREET && occ[y * W + x] === SKY) y++; top[x] = y }
  filter(top, tmp, bridge, Math.min); filter(tmp, top, bridge, Math.max)
  for (let x = 0; x < W; x++) { let a = 0; for (let k = -8; k <= 8; k++) a += top[Math.max(0, Math.min(W - 1, x + k))]; roof[x] = a / 17 }
}

function sky(lt: number, off: readonly number[], look: Look) {
  const SKY_T = skyT!, SKY_S = skyS!, HAZE_T = hazeT!, CLOUD = cloudBand!
  const drift = Math.max(-CM, Math.min(CM, off[SKY] + Math.round(6 * dsin(TAU * lt / P)))), beams = searchlights.map(([fx, c, a, ph]) => {
    const th = c + a * dsin(TAU * (lt + ph) / P)
    return [fx + off[FAR], dsin(th), -dcos(th)]
  })
  roofline(look.bridge)
  const nBeams = beams.length
  for (let y = 0; y < STREET; y++) {
    const row = y * W, gY = smoothstep(2, 42, y), underY = smoothstep(14, 30, y) * look.red, hasCloud = y < CLOUD_ROWS, cloudRow = y * CW - drift + CM
    for (let x = 0; x < W; x++) {
      if (occ[row + x] !== SKY || (y > 40 && slit(x, y))) continue
      // the glow: dark up high, rising smoothly to its brightest just above the roofline, fading out below it
      const g = gY * (1 - look.fade * smoothstep(roof[x] - 4, roof[x] + 8, y))
      // the cloud band catches the glow from below
      const cl = hasCloud ? CLOUD[cloudRow + x] : 0
      let v = (.08 + .95 * g) * look.sky + .22 * cl, dens = .35 * cl
      // the searchlights: thin cones that widen and fade with distance from their foot
      for (let b = 0; b < nBeams; b++) {
        const bm = beams[b], dx = x - bm[0], dy = y - 78, ux = bm[1], uy = bm[2], along = dx * ux + dy * uy
        if (along <= 0) continue
        const perp = Math.abs(dx * uy - dy * ux), w = 1.2 + along * .09
        if (perp < w) { const s = (1 - perp / w) * (1 - smoothstep(40, 110, along)); v += .18 * s; dens += .25 * s }
      }
      if (SKY_T[row + x] >= clamp(1.7 * v - .12 + dens)) continue
      const size = clamp(v * (.85 + .3 * SKY_S[row + x]))
      // the cloud's underside takes the city's red: a soft patch low in the band, solid in its core and dithered
      // over a wide edge, so it fades out as a glow instead of scattering specks
      const under = cl * underY
      set(x, y, size, under > .32 + .36 * HAZE_T[row + x] ? DIM : v > .75 ? IDLE : v > .4 ? GREY : FAINT)
    }
  }
}

/**
 * The red haze over the street: a soft halftone over the sky and the towers' dark lower floors, 14 rows tall (less
 * in the lighter-red look). Near the street every cell glows; higher up the dots thin out and shrink together, so
 * the haze fades without stray specks. It swells and thins a little along the street. Lit windows and shops show
 * over it.
 */
function haze(look: Look) {
  const HAZE_T = hazeT!
  const y0 = STREET - Math.round(14 * look.red * look.haze)
  for (let y = y0; y < STREET; y++) {
    const row = y * W, fy = smoothstep(y0 - 1, STREET - 2, y)
    for (let x = 0; x < W; x++) {
      if (occ[row + x] > MID) continue
      const f = fy * (.75 + .5 * HAZE_N[x])
      if (HAZE_T[row + x] < .8 * f * f && f > .3) set(x, y, .12 + .3 * Math.min(1, f), DIM)
    }
  }
}

const nearMid = (x: number, y: number) => { const row = y * W; for (let k = -2; k <= 2; k++) if (x + k >= 0 && x + k < W && occ[row + x + k] === MID) return true; return false }

function windows(lt: number, off: readonly number[], switches: ReadonlyMap<string, Switch>, now: number, look: Look): [number, number] {
  let lit = 0, all = 0
  const hasSw = switches.size > 0
  for (let d = 0; d < 3; d++) {
    const p = planes[d], code = depthOf(d), o = off[code]
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (occ[y * W + x] !== code) continue
      const c = cellOf(p, x - o, y)
      if (!p.win[c]) continue
      all++
      if (!litAt(p, d, c, x - o, y, lt, hasSw ? switches.get(`${d}:${p.mask[c] - 1}`) : undefined, now, look)) {
        // a far tower's dark windows still show faintly, so the far plane reads lighter than the mid one; they stay
        // dark next to a mid tower, which gives the mid towers a dark rim against the far ones
        if (d === 0 && !nearMid(x, y)) set(x, y, .36, GREY)
        continue
      }
      lit++
      const v = tvAt(x - o, y, lt) || p.win[c]
      // a few windows glow red (a sign behind the glass), some of them flickering
      if (d > 0 && hash01(x - o, y, 4710 + d) < .07 * look.red) {
        const hot = hash01(x - o, y, Math.floor(lt * 4)) < .2
        if (d === 2) (hot ? big.r : big.d).push([x, y + Y0]); else set(x, y, hot ? .95 : .75, hot ? RED : DIM)
        continue
      }
      if (d === 2) { (v > .82 ? big.v : big.i).push([x, y + Y0]); continue }
      const w = d === 0 ? .5 + .4 * v : .5 + .5 * v
      set(x, y, w, d === 0 ? (w > .7 ? IDLE : GREY) : w > .86 ? VALUE : w > .62 ? IDLE : GREY)
    }
  }
  return [lit, all]
}

function edges(lt: number, off: readonly number[], look: Look) {
  // mid roofs catch the glow; spires are thin lines; the tallest tower's lift rides up and down its core
  for (const t of planes[1].towers) {
    for (const [a, b, y0] of t.tiers) for (let x = a; x < b; x += 2) if (shows(x + off[MID], y0, MID)) set(x + off[MID], y0, .34, FAINT)
    for (let y = t.tip[1] + 1; y < t.top; y += 2) if (shows(t.tip[0] + off[MID], y, MID)) set(t.tip[0] + off[MID], y, .3, FAINT)
  }
  const lx = LANDMARK.tip[0] + off[MID], ly = Math.round(LANDMARK.top + 4 + (STREET - LANDMARK.top - 10) * (.5 - .5 * dcos(TAU * 2 * lt / P)))
  if (shows(lx, ly, MID)) { set(lx, ly, 1, VALUE); set(lx, ly - 1, .6, IDLE); set(lx, ly + 1, .6, IDLE) }
  // near towers: a rim on the side facing the city, the roofs' parapets, floor slabs between the window rows
  for (const t of planes[2].towers) {
    const o = off[NEAR], edge = t.x0 + o + (t.x0 < W / 2 ? t.w - 1 : 0)
    for (let y = t.top + 1; y < H; y += 2) set(edge, y, .32, FAINT)
    for (const [a, b, y0] of t.tiers) {
      for (let x = a + o; x < b + o; x += 2) set(x, y0, .3, FAINT)
      for (let y = y0 + 4; y < H; y += 4) for (let x = a + o + 1; x < b + o - 1; x += 2) set(x, y, .22, FAINT)
    }
  }
  // signs low on the mid towers: lit strips that step along; the red ones glow dim and flare now and then
  for (const [sx, y0, n, share] of signs) {
    const x = sx + off[MID], hot = Math.floor(lt * 2 + sx) % 7 === 0, red = share < .7 * look.red
    for (let k = 0; k < n; k++) if (shows(x, y0 + k, MID) && (k + Math.floor(lt * 2 + sx)) % 4 !== 0) set(x, y0 + k, red ? (hot ? .95 : .75) : .8, red ? (hot ? RED : DIM) : IDLE)
    if (red && shows(x, y0 + n, MID)) glints.push([x, hot ? .9 : .7, hot ? RED : DIM, 5])
  }
  // a tall red sign down the left near tower's inner edge: big dots that light one by one, then all flash
  const nt = planes[2].towers[0], nx = nt.x0 + nt.w - 3 + off[NEAR], step = Math.floor(lt * 3) % 12
  if (look.red > .6 && nx >= 0 && nx < W) for (let k = 0; k < 8; k++) if (k <= step || step >= 10) (step >= 10 ? big.r : big.d).push([nx, nt.top + 8 + k * 3 + Y0])
}

function street(lt: number, off: readonly number[], look: Look) {
  const o = off[MID]
  // the viaduct's edge and lamps, and the train (it crosses once a loop, from 6 s to 15 s): red tail lamp last
  for (let x = 0; x < W; x++) {
    if (!shows(x, VIA, VIA_D)) continue
    if ((x - off[VIA_D]) % 2 === 0) set(x, VIA, .3, FAINT)
    if ((((x - off[VIA_D]) % 4) + 4) % 4 === 0 && shows(x, VIA + 3, VIA_D)) set(x, VIA + 3, .45, GREY)
  }
  const tx = W + 12 - (lt - 6) / 9 * (W + 90) + off[VIA_D]
  for (let k = 0; k < 4; k++) for (let i = 1; i < 16; i += 2) {
    const x = Math.round(tx + k * 18 + i), head = k === 0 && i === 1, tail = k === 3 && i === 15
    if (shows(x, VIA + 1, VIA_D)) set(x, VIA + 1, head ? 1 : tail ? .9 : .66 + .2 * stbn(k, i, 3), head ? VALUE : tail ? RED : IDLE)
  }
  // the embankment: shop fronts, lamps and their pools, the road, the river wall
  // shop fronts: a lit window two rows tall, a sign over some of them (a few red), their light spilling on the pavement
  for (const [i, [sx, w, v]] of shops.entries()) for (let x = sx + o; x < sx + o + w; x++) {
    if (!shows(x, STREET, MID + 1)) continue
    set(x, STREET, v, v > .8 ? VALUE : IDLE); set(x, STREET - 1, v * .8, v > .8 ? IDLE : GREY)
    const redSign = hash01(i, 7, 4693) < .35 * look.red
    if (i % 3 === 0 && x > sx + o && x < sx + o + w - 1 && shows(x, STREET - 3, MID + 1)) set(x, STREET - 3, .7, redSign ? DIM : IDLE)
    if ((x & 1) === 0) set(x, STREET + 1, v * .55, GREY)
    if (x === sx + o + (w >> 1)) glints.push([x, v * .8, i % 3 === 0 && redSign ? DIM : IDLE, 5])
  }
  for (const sx of lamps) {
    const x = sx + o
    if (!shows(x, STREET - 3, MID + 1)) continue
    set(x, STREET - 3, 1, VALUE); set(x - 1, STREET - 3, .45, GREY); set(x + 1, STREET - 3, .45, GREY); set(x, STREET - 1, .26, FAINT)
    glints.push([x, 1, VALUE, 9])
    for (let k = -3; k <= 3; k++) if (stbn(x + k, LANE_E, 4) < .55 - Math.abs(k) * .14) set(x + k, LANE_E + 1, .3, FAINT)
  }
  // the road: a faint dither, red over the westbound lane where the tail lights glow on the tarmac
  for (let y = STREET + 2; y < BANK; y++) for (let x = 0; x < W; x++) if (shows(x, y, MID + 1) && stbn(x, y, 6) < .2) set(x, y, .28, stbn(x, y, 7) < (y >= LANE_E + 1 ? .7 : .35) * look.red ? DIM : FAINT)
  for (let x = 0; x < W; x += 2) if (shows(x, BANK, MID + 1)) set(x, BANK, .3, FAINT)
  // traffic: white heads one way; red tail lights the other, a bright head and a long fade (shorter with less red)
  for (const [y, x0, v] of cars) {
    const east = v > 0, head = ((x0 + v * lt) % SPAN + SPAN) % SPAN - M + o, n = east ? 11 : Math.round(8 + 18 * look.red)
    for (let k = 0; k < n; k++) {
      const x = Math.round(head - Math.sign(v) * k), f = 1 - k / n
      if (!shows(x, y, MID + 1)) continue
      if (east) set(x, y, .4 + .6 * f, k < 2 ? VALUE : k < 6 ? IDLE : GREY)
      else set(x, y, .25 + .7 * f, k < 3 ? RED : DIM)
      if (k === 0) glints.push([x, east ? .8 : .9, east ? IDLE : RED, east ? 5 : 7])
    }
  }
}

function lights(lt: number, off: readonly number[], look: Look) {
  for (const b of beacons) {
    const x = b.x + off[b.d], s = blink(lt, b.period, b.phase)
    if (s < .2 || !shows(x, b.y, b.d) || (b.red && b.keep >= look.red)) continue
    if (!b.red) { set(x, b.y, .95, VALUE); continue }
    // red warning lights by distance: far ones a small dim dot, mid ones a bright dot with a dim cross, near ones a
    // big dot with a soft ring
    if (b.d === NEAR) {
      big.r.push([x, b.y + Y0])
      for (const [dx, dy, k] of [[2, 0, .7], [-2, 0, .7], [0, -2, .7], [0, 2, .6], [2, -2, .4], [-2, -2, .4], [3, 0, .3], [-3, 0, .3], [0, -3, .3]] as const) set(x + dx, b.y + dy, k * s, DIM)
    } else if (b.d === FAR) set(x, b.y, .4 + .3 * s, DIM)
    else { set(x, b.y, .6 + .4 * s, RED); for (const [dx, dy] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) set(x + dx, b.y + dy, .5 * s, DIM) }
    glints.push([x, .55 * s, b.d === FAR ? DIM : RED, 4])
  }
  // the brightest red: the tallest tower's spire, a cluster that fades up and down
  const on = redLevel(lt), rx = RED_TIP[0] + off[MID], ry = RED_TIP[1]
  if (on > 0 && shows(rx, ry, MID)) {
    set(rx, ry, .7 + .3 * on, RED)
    for (const [dx, dy, k] of [[1, 0, .75], [-1, 0, .75], [0, -1, .75], [0, 1, .6], [1, -1, .45], [-1, -1, .45], [2, 0, .3], [-2, 0, .3]] as const) if (on * k > .2) set(rx + dx, ry + dy, on * k, k > .5 ? RED : DIM)
    glints.push([rx, .7 * on, RED, 6])
  }
}

function river(lt: number) {
  const RIVER_T = riverT!
  // calm dark water: under each light a broken column of dots that wavers a cell and fades downward
  for (const [x0, v, tone, n] of glints) {
    if (v < .3) continue
    for (let k = 0; k < n && RIVER + k < H; k++) {
      const y = RIVER + k, x = x0 + Math.round(.6 * dsin(TAU * 2 * lt / P + y * .45 + x0 * .37))
      if (x < 0 || x >= W || occ[y * W + x] === NEAR || RIVER_T[y * W + x] > .95 - .5 * k / n) continue
      set(x, y, v * (1 - .7 * k / n), k < 2 ? tone : DOWN[tone])
    }
  }
  // the far bank's edge catches a little light
  for (let x = 1; x < W; x += 4) if (occ[RIVER * W + x] !== NEAR && RIVER_T[RIVER * W + x] < .5) set(x, RIVER, .26, FAINT)
}

/** Paint loop time lt at pan `pan` (near-plane cells) with the visitor's switches. Returns the lit share of windows. */
export function paintCity(lt: number, pan: number, switches: ReadonlyMap<string, Switch>, now: number, look: Look = LOOK): number {
  ensureNightTables()
  fine.fill(0); fineTone.fill(0); lat.fill(0); big.v.length = 0; big.i.length = 0; big.r.length = 0; big.d.length = 0; glints.length = 0
  const drift = driftAt(lt), off = DEPTH.map(k => Math.round((pan + drift) * k))
  occupancy(off)
  sky(lt, off, look); haze(look)
  const [lit, all] = windows(lt, off, switches, now, look)
  edges(lt, off, look); street(lt, off, look); lights(lt, off, look); river(lt)
  for (const [x, y, r, v] of bokeh) bokehInto(lat, LC, LR, K, x + (pan + drift) * FG, y, r, v * look.bokeh)
  for (let i = 0; i < lat.length; i++) if (lat[i] < .12) lat[i] = 0
  for (let i = Y0 * COLS; i < fineTone.length; i++) fineTones[i] = TONE_IDX[fineTone[i]]
  return all ? lit / all : 0
}

const latTone = (x: number): Tone => (x > .7 ? 'value' : x > .45 ? 'idle' : x > .25 ? 'mid' : 'faint')
/** A crop's lookups into the frame's tables, built once per crop (the layers keep stable fields). */
function view(crop: Crop) {
  checkCrop(crop, K)
  const { x0, cols } = crop
  const lc = Math.floor(cols / K), lx = x0 / K
  const latAt = (u: number, v: number) => Math.round(v * (LR - 1)) * LC + lx + Math.round(u * (lc - 1))
  const fineAt = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + x0 + Math.round(u * (cols - 1))
  const latField: Field = (u, v) => lat[latAt(u, v)] ?? 0
  const fineField: Field = (u, v) => fine[fineAt(u, v)] ?? 0, fineToneOf = (_: number, u: number, v: number) => TONES[fineTone[fineAt(u, v)] ?? 0]
  const full = x0 === 0 && cols === COLS
  const cLat = full ? lat : new Float32Array(lc * LR)
  const cFine = full ? fine : new Float32Array(cols * ROWS), cFineTones = full ? fineTones : new Int8Array(cols * ROWS).fill(-1)
  latField.cells = { cols: lc, rows: LR, data: cLat }
  fineField.cells = { cols, rows: ROWS, data: cFine, tones: cFineTones }
  const shift = (sites: Pt[]) => cropSites(crop, sites)
  return (): Layer[] => {
    if (!full) {
      for (let j = 0; j < LR; j++) cLat.set(lat.subarray(j * LC + lx, j * LC + lx + lc), j * lc)
      for (let y = Y0; y < ROWS; y++) {
        const s = y * COLS + x0, d = y * cols
        cFine.set(fine.subarray(s, s + cols), d)
        cFineTones.set(fineTones.subarray(s, s + cols), d)
      }
    }
    return [
      { field: latField, lattice: K, origin: [0, Y0], toneOf: latTone },
      { field: fineField, toneOf: fineToneOf },
      { field: () => .95, sites: shift(big.v), size: 1.55, tone: 'value' },
      { field: () => .8, sites: shift(big.i), size: 1.55, tone: 'idle' },
      { field: () => .85, sites: shift(big.d), size: 1.55, tone: 'activeDim' },
      { field: () => 1, sites: shift(big.r), size: 1.8, tone: 'active' },
    ]
  }
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`: the near bokeh lattice, the card cells, then the near towers' big dots. */
export function cityLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
