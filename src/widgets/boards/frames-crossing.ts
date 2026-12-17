/**
 * FRAMES · the summer railway crossing (#458): the scene, built once. `./frames-crossing-paint.ts` draws a frame.
 *
 * A level crossing in the country on a summer afternoon, under a towering cloud. Back to front:
 * - Sky: faint and dithered, a little brighter toward the hazy horizon; at dusk dark up high over a glow.
 * - The thunderhead: a pile of round billows, each topped with smaller ones and those with smaller still, roughened
 *   by fbm and cut flat at its base. Its height field is lit by the light module from the upper left, with the
 *   billows shading each other, so the tops are bright, the bellies mid and the base a darker grey. Three looks are
 *   shaded once: noon, a low golden light, and dusk, when the sun sits behind it and only the rims catch the light.
 * - A tree line on the horizon, fields, utility poles with their wires sagging across the sky.
 * - The track across the frame, the road running up to it and away, the crossing signal (bell, the X sign, two
 *   lamps) on the right, and on the near side a barrier hinged on its machine at the road's left edge.
 *
 * The crossing runs on a 14 s timeline (`crossingAt`): the lamps and the bell start, the barrier drops, a train
 * passes, the barrier lifts. The loop plays it once every 24 s; a visitor can call one more.
 * All of it is built from fixed seeds; a frame is a pure function of loop time, the time of day and the timeline.
 */
import { clamp, hash01, smoothstep } from '../../engine/math'
import { fbm2 } from '../../engine/noise/gradient'
import { dcos, dsin } from '../../engine/noise/dmath'
import { createRaster, tightBounds } from '../../engine/raster/raster'
import { normalRaster, type HeightRaster } from '../../engine/light/height'
import { lambert, type Vec3 } from '../../engine/light/shade'
import { H, W } from './frames-skyline'

/** Loop length (s); the crossing's timeline (s), and the loop time it starts at. */
export const P = 24, SEQ = 14, LOOP_AT = 23
/** Rows: the cloud's flat base, the horizon, the far and near rails. */
export const BASE = 52, HORIZON = 64, RAIL_F = 71, RAIL_N = 77
/** The road: its centre column and its half width at row y (it vanishes just above the horizon). */
export const ROAD_X = 110
export const roadHalf = (y: number) => Math.max(0, 58 * (y - 58) / 39)
/** The train: length (cells), its roof and bottom rows, the window band. */
export const TRAIN = 232, ROOF = 49, FLOOR = 74, WIN: [number, number] = [55, 59]
/** The signal: the pole's left column (it is three wide), bell, X sign centre, the two lamps (scene cells). */
export const POLE = 149, BELL: [number, number] = [150, 13], XSIGN: [number, number] = [150, 27]
export const LAMPS: [number, number][] = [[140, 42], [160, 42]]
/** The barrier: its pivot on the machine at the road's left edge, its length (cells), how far it lifts (radians). */
export const PIVOT: [number, number] = [72, 80], ARM = 48, LIFT = 62 * Math.PI / 180

// ── the timeline ──────────────────────────────────────────────────────────────
/** One moment of the crossing: the lit lamp (-1 none), the bell's beat (-1 quiet), the barrier (1 up, 0 down), the train's front (null: none). */
export interface Crossing { lamp: number; bell: number; arm: number; front: number | null; s: number }
export const QUIET: Crossing = { lamp: -1, bell: -1, arm: 1, front: null, s: -1 }
/** Where the train's front is s seconds into the timeline: in from the right at 6 s, its tail gone left by 10 s. */
export const frontAt = (s: number) => W + 4 - (s - 6) / 4 * (W + TRAIN + 48)
/** The crossing s seconds into its timeline (QUIET outside it). */
export function crossingAt(s: number): Crossing {
  if (!(s >= 0 && s < SEQ)) return QUIET
  const arm = s < 1.5 ? 1 : s < 4.5 ? 1 - smoothstep(1.5, 4.5, s) : s < 10.5 ? 0 : smoothstep(10.5, 12.5, s)
  return {
    s, arm,
    lamp: s < 12.5 ? Math.floor(s / .6) % 2 : -1,
    bell: s < 10 ? Math.floor(s * 8) % 2 : -1,
    front: s >= 6 && s < 10.2 ? frontAt(s) : null,
  }
}
/** Seconds into the loop's own crossing at loop time lt (it runs from LOOP_AT over the wrap). */
export const loopSeq = (lt: number) => (((lt - LOOP_AT) % P) + P) % P

// ── the thunderhead ───────────────────────────────────────────────────────────
/** Rows of the sky the cloud tables cover. */
export const CR = BASE + 2
/** A billow: centre, radius and how far it stands forward (cells). */
type Billow = [x: number, y: number, r: number, z: number]
/** The big billows, by hand: the main tower in tiers from a wide base up to its lit domes near the top of the frame, a smaller tower left. */
const BODY: [number, number, number][] = [
  [68, 48, 6], [82, 46, 9], [99, 45, 11], [118, 44, 12], [136, 45, 10], [151, 47, 8], [164, 49, 5],
  [104, 35, 10], [121, 34, 10], [112, 26, 10], [100, 19, 7], [125, 21, 8],
  [101, 14, 7], [115, 12, 8], [129, 15, 6.5],
  [38, 46, 8], [27, 48, 6], [50, 47, 6], [40, 36, 7], [33, 30, 5], [46, 29, 5], [40, 23, 4.5],
]
const billows: Billow[] = []
/** A billow and, on its upper rim, a few smaller ones (and those again), so the surface piles up like cauliflower. */
function pile(x: number, y: number, r: number, z: number, depth: number, seed: number) {
  billows.push([x, y, r, z])
  if (depth === 0 || r < 2.5) return
  const n = 3 + Math.floor(hash01(seed, 1, 4580) * 3)
  for (let k = 0; k < n; k++) {
    // spread over the upper half (and a little round the sides), facing the sky
    const a = Math.PI * (.08 + .84 * (k + .2 + .6 * hash01(seed, k, 4581)) / n), d = r * (.7 + .15 * hash01(seed, k, 4582))
    const sr = r * (.34 + .16 * hash01(seed, k, 4583)), sx = x - d * dcos(a), sy = y - d * dsin(a)
    // the small billow rises out of its parent's surface where it sits
    const sz = z + Math.sqrt(Math.max(0, r * r - d * d)) - sr * .45
    pile(sx, sy, sr, sz, depth - 1, seed * 7 + k + 1)
  }
}
// the small billows stand as far forward as the big ones, so the domes up top are not left in the creases' shade
for (const [i, [x, y, r]] of BODY.entries()) pile(x, y, r, Math.max(0, 12 - r) + r * .25 * hash01(i, 2, 4584), 2, 4590 + i)
/** The base: flat, a cell or two of give along it. */
export const baseAt = (x: number) => BASE - 1 + 1.4 * fbm2(x / 11, .5, 2, 4585)

interface CloudData { cover: Float32Array; noon: Float32Array; gold: Float32Array; dusk: Float32Array }
interface CloudBuild {
  step: number; data: CloudData; height: Float32Array; sd: Float32Array
  h?: HeightRaster; nr?: ReturnType<typeof normalRaster>; blur?: Float32Array
}
let cloudDone: CloudData | undefined, cloudBuild: CloudBuild | undefined

/** Advance the thunderhead build by one bounded slice; returns true while more work remains. */
export function stepCloud(): boolean {
  if (cloudDone) return false
  const grid = { cols: W, rows: CR }, n = W * CR
  if (!cloudBuild) {
    const data: CloudData = { cover: new Float32Array(n), noon: new Float32Array(n), gold: new Float32Array(n), dusk: new Float32Array(n) }
    const height = new Float32Array(n), sd = new Float32Array(n).fill(9)
    for (const [bx, by, r, z] of billows) {
      const x0 = Math.max(0, Math.floor(bx - r - 2)), x1 = Math.min(W - 1, Math.ceil(bx + r + 2)), y0 = Math.max(0, Math.floor(by - r - 2)), y1 = Math.min(CR - 1, Math.ceil(by + r + 2))
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * W + x, dx = x + .5 - bx, dy = y + .5 - by, d2 = dx * dx + dy * dy, d = Math.sqrt(d2) - r
        if (d < sd[i]) sd[i] = d
        if (d2 < r * r) { const hv = z + Math.sqrt(r * r - d2); if (hv > height[i]) height[i] = hv }
      }
    }
    cloudBuild = { step: 1, data, height, sd }
    return true
  }
  const b = cloudBuild, { data, height, sd } = b
  if (b.step === 1) {
    const h: HeightRaster = { ...createRaster(grid), mask: new Float32Array(n) }
    for (let y = 0; y < CR; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, below = y + .5 - baseAt(x)
      // the edge frays a little (fbm), the base is cut flat
      const e = sd[i] + .7 * fbm2(x / 3, y / 3, 3, 4586) + (below > 0 ? 9 : 0)
      data.cover[i] = e < 0 ? 1 : e < 1.1 && below < 0 ? .45 : 0
      sd[i] = e
      if (e < 0) { h.mask[i] = 1; h.data[i] = height[i] + .6 * fbm2(x / 4, y / 4, 3, 4587) + 6 }
    }
    h.bounds = tightBounds({ ...h, data: h.mask })
    b.h = h; b.step = 2
    return true
  }
  const h = b.h!, hd = h.data
  if (b.step === 2) {
    b.nr = normalRaster(h)
    // the creases between billows: a cell lower than the pile round it (a box blur of the height) sits in shade
    const blur = new Float32Array(n), tmp = new Float32Array(n), R = 4
    for (let y = 0; y < CR; y++) for (let x = 0; x < W; x++) { let a = 0, c = 0; for (let k = -R; k <= R; k++) { const q = x + k; if (q >= 0 && q < W && h.mask[y * W + q]) { a += hd[y * W + q]; c++ } } tmp[y * W + x] = c ? a / c : 0 }
    for (let y = 0; y < CR; y++) for (let x = 0; x < W; x++) { let a = 0, c = 0; for (let k = -R; k <= R; k++) { const q = y + k; if (q >= 0 && q < CR && h.mask[q * W + x]) { a += tmp[q * W + x]; c++ } } blur[y * W + x] = c ? a / c : 0 }
    b.blur = blur; b.step = 3
    return true
  }
  const nr = b.nr!, blur = b.blur!
  const crease = (i: number) => clamp(1 - .14 * Math.max(0, blur[i] - hd[i]))
  /** Self-shadow toward light L: does the pile stand above the ray from cell i within 16 cells? */
  const shadowed = (x: number, y: number, L: Vec3) => {
    const k = Math.sqrt(L[0] * L[0] + L[1] * L[1]), sx = L[0] / k, sy = L[1] / k, rise = L[2] / k, h0 = hd[y * W + x]
    for (let j = 1; j <= 16; j++) {
      const qx = Math.round(x + sx * j), qy = Math.round(y + sy * j)
      if (qx < 0 || qx >= W || qy < 0) return 0
      if (hd[qy * W + qx] > h0 + rise * j + .5) return 1 - j / 24
    }
    return 0
  }
  const lit = (into: Float32Array, L: Vec3, amb: number, gain: number, shade: number) => {
    const dif = createRaster(grid), back = createRaster(grid)
    lambert(nr, L, { into: dif }); lambert(nr, [-L[0], -L[1], -L[2]], { into: back })
    for (let y = 0; y < CR; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!data.cover[i]) continue
      if (data.cover[i] < 1) { into[i] = amb + .4 * gain; continue }
      const belly = smoothstep(baseAt(x) - 16, baseAt(x), y), hl = .5 + .5 * (dif.data[i] - back.data[i]), wrap = hl * Math.sqrt(hl)
      into[i] = clamp((amb + gain * wrap * (1 - shade * shadowed(x, y, L))) * crease(i) * (1 - .4 * belly))
    }
  }
  if (b.step === 3) {
    lit(data.noon, [-.4, -.7, .6], .14, 1.1, 0)
    lit(data.gold, [-.85, -.25, .46], .1, 1.12, .3)
    b.step = 4
    return true
  }
  // dusk: the sun behind the cloud, low on the left. The body goes dark; the rims facing the sun glow, most where the
  // cloud is thin (the fringe and the cells near its edge); the base catches a little of the glow below
  for (let y = 0; y < CR; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x
    if (!data.cover[i]) continue
    const nx = nr.x[i], ny = nr.y[i], nz = data.cover[i] < 1 ? 0 : nr.z[i], k = Math.sqrt(nx * nx + ny * ny) || 1
    const facing = clamp(.45 + 1.1 * (-.8 * nx - .6 * ny) / k), edge = 1 - smoothstep(-3.2, -.2, sd[i])
    const rim = data.cover[i] < 1 ? .9 * facing + .1 : clamp(1.25 * (1 - edge) * facing + .7 * (1 - nz) * facing)
    data.dusk[i] = clamp(.24 + .76 * rim + .12 * smoothstep(baseAt(x) - 8, baseAt(x), y))
  }
  cloudDone = data; cloudBuild = undefined
  return false
}
export const cloudReady = (): boolean => cloudDone !== undefined
function ensureCloud(): CloudData {
  if (!cloudDone) while (stepCloud()) { /* finish remaining slices */ }
  return cloudDone!
}
/** Per cell of rows 0 to CR: coverage (1 in, .45 on the wispy fringe, 0 sky) and the three shaded looks (lazy). */
export const cloud: CloudData = {
  get cover() { return ensureCloud().cover },
  get noon() { return ensureCloud().noon },
  get gold() { return ensureCloud().gold },
  get dusk() { return ensureCloud().dusk },
}

// ── the ground ────────────────────────────────────────────────────────────────
/** The top row of the tree line at column x: rounded crowns over a slow swell. */
export const treeTop = (x: number) => 58.5 + 2.2 * fbm2(x / 16, 1.5, 2, 4560) - 1.6 * (.5 - .5 * dcos(x * 1.1 + 2.4 * fbm2(x / 5, 2.5, 1, 4561)))

// ── poles and wires ───────────────────────────────────────────────────────────
/** Utility poles: column, top row, foot row, crossarms as [row, half width]. Nearest first. */
export const poles: [x: number, top: number, foot: number, arms: [number, number][]][] = [
  [22, 3, 90, [[7, 9], [13, 6]]],
  [176, 27, 68, [[29, 5], [33, 4]]],
  [66, 44, 63, [[45, 3]]],
]
/** A wire: from (x0, y0) to (x1, y1), sagging by `sag` rows at its middle. */
type Wire = [x0: number, y0: number, x1: number, y1: number, sag: number]
const [A, B, C] = poles
export const wires: Wire[] = [
  ...[-9, 0, 9].map((d, k): Wire => [A[0] + d, A[3][0][0], B[0] + [-5, 0, 5][k], B[3][0][0], 9 + k]),
  ...[-9, 0, 9].map((d): Wire => [-60, -10 + d * .3, A[0] + d, A[3][0][0], 8]),
  ...[-5, 5].map((d): Wire => [B[0] + d, B[3][0][0], W + 60, B[3][0][0] - 4, 3]),
  [C[0], C[3][0][0], B[0] - 4, B[3][1][0], 4],
]
/** Each wire's cells, one per column it crosses (two where it is steep), in the frame. */
export const wireCells: [number, number][] = []
for (const [x0, y0, x1, y1, sag] of wires) {
  const seen = new Set<number>(), n = Math.ceil(Math.abs(x1 - x0) * 2)
  for (let k = 0; k <= n; k++) {
    const u = k / n, x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u + 4 * sag * u * (1 - u))
    if (x < 0 || x >= W || y < 0 || y >= H || seen.has(y * W + x)) continue
    seen.add(y * W + x); wireCells.push([x, y])
  }
}
