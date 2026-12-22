/**
 * OPTICS · the viewfinder (#459): the scenes baked onto one luma lattice, CINEMA's halftone (K = 2.5 cells, a 3 × 3
 * supersample per dot, dot size is luminance), plus a few pre-baked blur levels.
 *
 * The window is a clean rectangle: every dot in it is drawn, the darkest as a small dot, so its edges never fray.
 * Only the reticle and the shutter's curtain are dark. A frame is composed from the focus error `d` (focus ring minus
 * the scene's sharp point):
 * - the ground glass (outside the collar): the scene blurred, a mix of the two nearest blur levels, so focus racks
 *   smoothly and lit windows open into soft discs;
 * - the split circle: the sharp scene, its top half moved right by `split(d)` dots and its bottom half left, so the
 *   lamp post breaks at the split line and lines up when `d` reaches 0. The split line is a dark row across the circle;
 * - the microprism collar: a band of coarse sites round the circle (two rings of big dots, `collarSites`), each
 *   looking a little to one side when unsharp, so the band shimmers out of focus. At focus every site is the same
 *   size (`EVEN`), so the collar reads as one even ring whatever the scene behind it, the split line its only break
 *   (#514). It is always a ring of bigger dots, so the reticle reads in every state; a fine ring outlines the split circle.
 * Whole dots only: every move is a whole number of lattice dots, so the halftone stays on its grid.
 */
import { clamp, hash01 } from '../../engine/math'
import { TAU, dcos, dsin } from '../../engine/noise/dmath'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { TILE } from '../types'
import { CX, CY, scenes } from './optics-scenes'

export const K = 2.5, ORIGIN: [number, number] = [.75, .75]
const SUB = latticeGrid(TILE, K, ORIGIN)
export const NX = SUB.cols, NY = SUB.rows
/** Card-cell centre of a lattice column / row. */
export const xOf = (c: number) => ORIGIN[0] + (c + .5) * K - .5
export const yOf = (r: number) => ORIGIN[1] + (r + .5) * K - .5
/** The lattice index of a lattice field's (u, v). */
export const at = (u: number, v: number) => Math.round(v * (NY - 1)) * NX + Math.round(u * (NX - 1))
/** The window: lattice columns C0..C1, rows R0..R1 (cells 4 to 139 across, 11.5 to 126.5 down). */
export const C0 = 1, C1 = 55, R0 = 4, R1 = 50
/** The split circle's centre in lattice units (a lattice column and row: the split line is that row). */
export const MC = (CX - ORIGIN[0] + .5) / K - .5, MR = (CY - ORIGIN[1] + .5) / K - .5
/** Radii in cells: the split circle, its fine outline, the collar's two rings of sites, the collar band's outer edge. */
export const SPLIT = 15.5, OUTLINE = 17.6, RINGS = [20.6, 24.8], COLLAR = 27.6

/** Region of each dot: 0 off the window, 1 ground glass, 2 dark (the collar band, the split line), 3 split top, 4 split bottom. */
export const region = new Uint8Array(NX * NY)
for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
  if (c < C0 || c > C1 || r < R0 || r > R1) continue
  const e = Math.sqrt((c - MC) ** 2 + (r - MR) ** 2) * K
  region[r * NX + c] = e >= SPLIT ? (e < COLLAR ? 2 : 1) : r === MR ? 2 : r < MR ? 3 : 4
}

/** The collar's sites: two rings of big dots, `SITE` cells apart along each ring, the outer ring turned half a step. */
const SITE = 4.1
export const collarSites: [number, number][] = RINGS.flatMap((rad, k) => {
  const n = Math.round(TAU * rad / SITE)
  return Array.from({ length: n }, (_, j): [number, number] => { const a = TAU * (j + k * .5) / n; return [CX + rad * dcos(a), CY + rad * dsin(a)] })
})
/**
 * The reticle's fine lines, small sites close together: the split circle's outline, and the split line across it (in
 * its dark row, so it shows on a dark scene too), clear of the focus dot in the middle.
 */
const NO = Math.round(TAU * OUTLINE / 2.3), NS = Math.floor(SPLIT / 2.3)
export const outlineSites: [number, number][] = [
  ...Array.from({ length: NO }, (_, j): [number, number] => [CX + OUTLINE * dcos(TAU * j / NO), CY + OUTLINE * dsin(TAU * j / NO)]),
  ...Array.from({ length: NS - 1 }, (_, j) => [-1, 1].map((sd): [number, number] => [CX + sd * (j + 2) * 2.3, CY])).flat(),
]

// ── baking ────────────────────────────────────────────────────────────────────
/** The smallest dot in the window: the dark is a fine screen, never a hole, so the window keeps its edges. */
const MIN = .16
/** Dot size from luma; negative luma is a dark gap (the reticle, the curtain). */
export const tone = (v: number) => (v < 0 ? 0 : MIN + (1 - MIN) * Math.min(1, v))
const SS = [-K / 3, 0, K / 3]
/** Blur radii (lattice dots) of the pre-baked levels; level 0 is sharp. */
export const BLUR = [0, 1.1, 2, 3, 4.2]
/** A scene's levels: linear luma (before `tone`), one array per blur radius. */
const baked = new Map<number, Float32Array[]>()
/** Row r of scene k's sharp level into `sharp`. */
function bakeRow(k: number, sharp: Float32Array, r: number): void {
  const f = scenes[k].luma
  for (let c = 0; c < NX; c++) {
    const x = xOf(c), y = yOf(r)
    let s = 0
    for (const dy of SS) for (const dx of SS) s += clamp(f(x + dx, y + dy))
    // a little film grain, the same every frame, and the finder's falloff toward its corners
    const vx = (c - MC) / (C1 - C0), vy = (r - MR) / (R1 - R0), fall = 1 - .3 * (vx * vx + vy * vy)
    sharp[r * NX + c] = clamp((s / 9) * fall + .04 * (hash01(c, r, 4620 + k) - .5))
  }
}
function bakeScene(k: number): Float32Array[] {
  const sharp = new Float32Array(NX * NY)
  for (let r = 0; r < NY; r++) bakeRow(k, sharp, r)
  return BLUR.map(b => (b ? disc(sharp, b) : sharp))
}
/** Disc blur (a lens's defocus is a disc, so bright points open into discs), edges clamped. */
function disc(src: Float32Array, rad: number): Float32Array {
  const out = new Float32Array(NX * NY)
  discRows(src, discTaps(rad), out, 0, NY)
  return out
}
/** The disc's taps for radius `rad` (lattice dots). */
function discTaps(rad: number): [number, number][] {
  const R = Math.ceil(rad), taps: [number, number][] = []
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (i * i + j * j <= rad * rad + .25) taps.push([i, j])
  return taps
}
/** Rows r0 to r1 (exclusive) of the disc blur of `src` into `out`. */
function discRows(src: Float32Array, taps: [number, number][], out: Float32Array, r0: number, r1: number): void {
  for (let r = r0; r < r1; r++) for (let c = 0; c < NX; c++) {
    let s = 0
    for (const [i, j] of taps) s += src[Math.min(NY - 1, Math.max(0, r + j)) * NX + Math.min(NX - 1, Math.max(0, c + i))]
    out[r * NX + c] = s / taps.length
  }
}
export const levelsOf = (k: number) => { let l = baked.get(k); if (!l) baked.set(k, (l = bakeScene(k))); return l }
/** Rows of the sharp level a bake slice does. */
const BAKE_ROWS = 6
const baking = new Map<number, { levels: Float32Array[]; level: number; row: number }>()
/**
 * One slice of `levelsOf(k)` (the warm-up before the first draw, #794): `BAKE_ROWS` rows of the sharp level, then of
 * each blur level in turn; true while slices remain. The same arrays as the bake in one go.
 */
export function bakeStep(k: number): boolean {
  if (baked.has(k)) return false
  let b = baking.get(k)
  if (!b) baking.set(k, (b = { levels: BLUR.map(() => new Float32Array(NX * NY)), level: 0, row: 0 }))
  const end = Math.min(NY, b.row + BAKE_ROWS), rad = BLUR[b.level]
  if (rad) discRows(b.levels[0], discTaps(rad), b.levels[b.level], b.row, end)
  else for (let r = b.row; r < end; r++) bakeRow(k, b.levels[0], r)
  b.row = end
  if (b.row < NY) return true
  b.level++; b.row = 0
  if (b.level < BLUR.length) return true
  baked.set(k, b.levels); baking.delete(k)
  return false
}
/** Whether scene k is baked. */
export const isBaked = (k: number) => baked.has(k)

// ── a frame ───────────────────────────────────────────────────────────────────
/** Focus error at which the ground glass is at its last blur level. */
const FULL = .55
/** How far (dots) the split halves part at focus error d: whole dots, up to 5 each way. */
export const split = (d: number) => Math.max(-5, Math.min(5, Math.round(d * 13)))
/** Under this focus error the halves line up and the frame counts as sharp. */
export const SHARP = .03
/** The collar's sites at focus: one even ring, a step under the brightest sky. */
export const EVEN = .66
/** What a frame shows: the scene, its focus error (ring minus the scene's sharp point), the collar's shimmer phase. */
export interface View { scene: number; d: number; shimmer: number }
/** The lattice luma nearest card cell (x, y). */
const near = (a: Float32Array, x: number, y: number) =>
  a[Math.min(NY - 1, Math.max(0, Math.round((y - ORIGIN[1] + .5) / K - .5))) * NX + Math.min(NX - 1, Math.max(0, Math.round((x - ORIGIN[0] + .5) / K - .5)))]
/**
 * The window's dots for view `v` into `out` (linear luma before `tone`; -1 dark), and the collar's sites into `ring`
 * (luma, never below a third, so the band always shows; `EVEN` all round at focus).
 */
export function compose(v: View, out: Float32Array, ring: Float32Array): void {
  const L = levelsOf(v.scene), d = Math.abs(v.d) < SHARP ? 0 : v.d, a = Math.min(1, Math.abs(d) / FULL) * (BLUR.length - 1)
  const lo = Math.floor(a), hi = Math.min(BLUR.length - 1, lo + 1), w = a - lo, A = L[lo], B = L[hi], sharp = L[0]
  const s = split(d), m = Math.min(3, Math.round(Math.abs(d) * 9))
  for (let i = 0; i < out.length; i++) {
    const g = region[i]
    if (g === 0 || g === 2) { out[i] = -1; continue }
    const c = i % NX
    out[i] = g === 1 ? A[i] + (B[i] - A[i]) * w : sharp[i - c + Math.min(NX - 1, Math.max(0, c + (g === 3 ? s : -s)))]
  }
  // the collar: each site a tiny prism looking a little to one side, alternating round the ring, when unsharp
  for (let j = 0; j < collarSites.length; j++) {
    const [x, y] = collarSites[j], side = ((j + v.shimmer) & 1) ? 1 : -1
    ring[j] = m ? Math.max(.34, near(L[1], x + side * m * K, y + (m > 1 ? side * K : 0))) : EVEN
  }
}
