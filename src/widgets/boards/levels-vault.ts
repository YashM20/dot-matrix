/**
 * LEVELS · 02 VAULT: an isometric room lit by one window; the red gem floats on its plinth. The isometric box tracer is
 * local to this card; the room is traced once into a buffer, warmed in `prepare()`.
 */
import { HENRY_LEVEL } from '../creditSources'
import { hash01 } from '../../engine/math'
import type { Field } from '../../engine/types'
import { TILE, layer, type WidgetPreset } from '../types'
import { runWarm } from '../warm'
import { lift, scene, score, title, valued } from './levels-kit'
import { N, frac, sprite, type V3 } from './levels-shared'

interface Box { i0: number; i1: number; j0: number; j1: number; k0: number; k1: number; m: number }
const box = (i0: number, i1: number, j0: number, j1: number, k0: number, k1: number, m: number): Box => ({ i0, i1, j0, j1, k0, k1, m })
const ISO = { cx: 72, cy: 54, A: 8, B: 4, C: 8 }
const RK = ISO.C / (2 * ISO.B)
const M_FLOOR = 0, M_WALL_L = 1, M_WALL_R = 2, M_CRATE = 3, M_STONE = 4
const PLINTH = box(4.1, 5.1, 2.6, 3.6, 0, .8, M_STONE)
const OCCLUDERS = [box(1, 2.3, 1, 2.3, 0, 1.3, M_CRATE), box(1.2, 2.1, 1.2, 2.1, 1.3, 2.2, M_CRATE), box(2.5, 3.5, .8, 1.8, 0, 1, M_CRATE), PLINTH, box(6.5, 7.3, 6, 6.8, 0, 3, M_STONE)]
const ROOM = [box(-.5, 8, -.5, 8, -.6, 0, M_FLOOR), box(-.5, 0, -.5, 8, 0, 4, M_WALL_L), box(0, 8, -.5, 0, 0, 4, M_WALL_R), ...OCCLUDERS]
/** Window on the right wall (j = 0): i, k extent; sunlight travels along D. */
const WIN = { i0: 4.4, i1: 6.4, k0: 1.6, k1: 3.3 }
const SUN: V3 = [-.3, 1, -.75]
/** Is a world point inside the light shaft (and not shadowed by an object)? */
function sunlit(i: number, j: number, k: number) {
  const s = j / SUN[1], wi = i - SUN[0] * s, wk = k - SUN[2] * s
  if (wi < WIN.i0 || wi > WIN.i1 || wk < WIN.k0 || wk > WIN.k1) return false
  // march the segment back to the window against the objects (slab test)
  for (const b of OCCLUDERS) {
    let lo = 1e-3, hi = s
    for (const [p, d, a0, a1] of [[i, -SUN[0], b.i0, b.i1], [j, -SUN[1], b.j0, b.j1], [k, -SUN[2], b.k0, b.k1]] as const) {
      if (Math.abs(d) < 1e-9) { if (p < a0 || p > a1) { hi = -1; break } continue }
      const u0 = (a0 - p) / d, u1 = (a1 - p) / d
      lo = Math.max(lo, Math.min(u0, u1)); hi = Math.min(hi, Math.max(u0, u1))
    }
    if (lo < hi) return false
  }
  return true
}
const vaultAt = (x: number, y: number) => {
  const p = (x - ISO.cx) / ISO.A, q = (y - ISO.cy) / ISO.B, ib = (q + p) / 2, jb = (q - p) / 2
  let best = -Infinity, hit: Box | undefined, face = 0
  for (const b of ROOM) {
    const uk = b.k1, ui = (b.i1 - ib) / RK, uj = (b.j1 - jb) / RK, ku = Math.min(uk, ui, uj)
    const kl = Math.max(b.k0, (b.i0 - ib) / RK, (b.j0 - jb) / RK)
    if (ku < kl || ku <= best) continue
    best = ku; hit = b; face = ku === uk ? 0 : ku === ui ? 1 : 2
  }
  if (!hit) return 0
  const k = best, i = ib + RK * k, j = jb + RK * k, b = hit
  // seams are one card cell wide: a cell spans ~1/8 unit along the floor diagonals and in height
  const cw = .13
  const sun = face === 0 && sunlit(i, j, k)
  if (b.m === M_FLOOR) {
    if (face !== 0) return face === 1 ? .32 : .16 // the slab's cut edge
    if (frac(i) < cw || frac(j) < cw) return sun ? .3 : .05
    const ao = Math.min(1, .45 + Math.min(i, j) * .9) // darker where the floor meets a wall
    return (sun ? .78 : .2 * ao) * (.95 + .1 * hash01(Math.floor(i), Math.floor(j)))
  }
  if (b.m === M_WALL_L || b.m === M_WALL_R) {
    if (face === 0) return .92 // wall caps: the room's lit top edge
    const u = b.m === M_WALL_L ? j : i
    if (face !== (b.m === M_WALL_L ? 1 : 2)) return .3 // the walls' outer ends
    if (b.m === M_WALL_L && u > 4.8 && u < 6.4 && k < 2.6) return u < 4.8 + cw || u > 6.4 - cw || k > 2.6 - cw ? .75 : 0 // doorway
    if (b.m === M_WALL_R && u > WIN.i0 && u < WIN.i1 && k > WIN.k0 && k < WIN.k1) {
      const mull = Math.abs(u - (WIN.i0 + WIN.i1) / 2) < cw * .6 || Math.abs(k - (WIN.k0 + WIN.k1) / 2) < cw * .6
      return mull ? .2 : .95 // sky through the window, the brightest thing in the room
    }
    const course = Math.floor(k * 2), along = u * 1.2 + (course % 2) * .5
    if (frac(k * 2) < cw * 2 || frac(along) < cw * 1.2) return .07
    const ao = Math.min(1, .55 + k * .5)
    return (b.m === M_WALL_L ? .34 : .22) * ao * (.94 + .12 * hash01(course, Math.floor(along) + b.m * 40))
  }
  // objects: three-tone faces (top lit, +i mid, +j shadow), bevel highlights on the front edges
  const fi = b.i1 - i, fj = b.j1 - j
  if (face === 0 && (fi < cw || fj < cw)) return .95
  if (face !== 0 && b.k1 - k < cw * .8) return .95
  if (face !== 0 && (face === 1 ? fj : fi) < cw * .7) return .8 // the vertical front corner
  let v = face === 0 ? (sun ? 1 : .8) : face === 1 ? .7 : .48
  if (b.m === M_CRATE) {
    const u = face === 0 ? i : face === 1 ? j : i, lo = face === 1 ? b.j0 : b.i0, hi = face === 1 ? b.j1 : b.i1
    const w = face === 0 ? j : k
    if (u - lo < cw || hi - u < cw * 2 || (face === 0 ? b.j1 - w : b.k1 - w) < cw * 1.5) v *= .4
  }
  return v
}
let vaultBuf: Float64Array | undefined, vaultRow = 0
function stepVault(rows = 24): boolean {
  if (vaultRow >= TILE.rows) return false
  vaultBuf ??= new Float64Array(TILE.cols * TILE.rows)
  const end = Math.min(TILE.rows, vaultRow + rows), cols = TILE.cols
  for (let r = vaultRow; r < end; r++) {
    const py = (r / N) * N
    for (let c = 0; c < cols; c++) vaultBuf[r * cols + c] = lift(vaultAt((c / N) * N, py))
  }
  vaultRow = end
  return vaultRow < TILE.rows
}
const getVaultBuf = () => { if (vaultRow < TILE.rows) stepVault(TILE.rows); return vaultBuf! }
const vault: Field = (u, v) => {
  const px = u * N, py = v * N, c = Math.round(px), r = Math.round(py)
  if (c >= 0 && r >= 0 && c < TILE.cols && r < TILE.rows && Math.abs(px - c) < 1e-9 && Math.abs(py - r) < 1e-9) return getVaultBuf()[r * TILE.cols + c]
  return lift(vaultAt(px, py))
}
let vaultCells: { cols: number; rows: number; data: Float64Array } | undefined
Object.defineProperty(vault, 'cells', { get: () => (vaultCells ??= { cols: TILE.cols, rows: TILE.rows, data: getVaultBuf() }) })
const GEM = ['.#####.', '#######', '.#####.', '..###..', '...#...']
/** Dust motes drifting down the light shaft, projected and snapped to whole cells. */
const motes = (t: number): V3[] => Array.from({ length: 9 }, (_, n) => {
  const wi = WIN.i0 + hash01(n, 3) * (WIN.i1 - WIN.i0), wk = WIN.k0 + hash01(n, 4) * (WIN.k1 - WIN.k0)
  const s = frac(hash01(n, 5) + t * .05) * (wk / -SUN[2]), i = wi + SUN[0] * s, j = SUN[1] * s, k = wk + SUN[2] * s
  return [Math.round(ISO.cx + (i - j) * ISO.A), Math.round(ISO.cy + (i + j) * ISO.B - k * ISO.C), .55] as V3
})
export const lvVault: WidgetPreset = {
  id: 'lv-vault', name: 'Level 02', ...scene, animated: true,
  credit: HENRY_LEVEL,
  prepare: () => (vaultRow >= TILE.rows ? undefined : runWarm(() => stepVault(24))),
  layers: ({ t }) => {
    const bob = Math.floor(t * 1.6) % 2
    return [
      layer(vault, 'value'),
      layer(valued(motes(t), .9), 'value'),
      layer(sprite(GEM, 1.3, 79, 63 + bob), 'active'),
      title('LEVEL 02'), score('02480'),
    ]
  },
}
