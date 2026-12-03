/**
 * OPTICS · the viewfinder (#459): the scenes baked onto one luma lattice, CINEMA's halftone (K = 2.5 cells, a 3 × 3
 * supersample per dot, dot size is luminance with a floor so dark stays void), plus a few pre-baked blur levels.
 *
 * A frame is composed per lattice dot from the focus error `d` (focus ring minus the scene's sharp point):
 * - the ground glass (outside the collar): the scene blurred, a mix of the two nearest blur levels, so focus racks
 *   smoothly; lit windows open into soft discs;
 * - the split circle: the sharp scene, its top half moved right by `split(d)` dots and its bottom half left, so a
 *   vertical breaks at the split line and lines up when `d` reaches 0;
 * - the microprism collar: each dot looks through a tiny prism, alternating sides in a checker, so an unsharp image
 *   shimmers there and turns smooth when sharp;
 * - hairline rings round the circle and the collar that dim the ground glass, and the window's dark border.
 * Whole dots only: every move is a whole number of lattice dots, so the halftone stays on its grid.
 */
import { clamp, hash01 } from '../../engine/math'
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
/** The window: lattice columns C0..C1, rows R0..R1 (cells 4 to 139 across, 11.5 to 104 down). */
export const C0 = 1, C1 = 55, R0 = 4, R1 = 41
/** The split circle's centre in lattice units, its radius, the collar's outer radius (dots). */
const MC = (CX - ORIGIN[0] + .5) / K - .5, MR = (CY - ORIGIN[1] + .5) / K - .5
export const SPLIT = 6.4, COLLAR = 10.2
/** Hairline rings: [inner, outer) radius bands where the scene shows at `RING` of its light. */
const RINGS: [number, number][] = [[SPLIT, SPLIT + .9], [COLLAR, COLLAR + .8]], RING = .45

/** Region of each dot: 0 off the window, 1 ground glass, 2 collar, 3 split top, 4 split bottom, 5 ring. */
export const region = new Uint8Array(NX * NY)
for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
  const i = r * NX + c
  if (c < C0 || c > C1 || r < R0 || r > R1) continue
  const e = Math.sqrt((c - MC) ** 2 + (r - MR) ** 2)
  region[i] = RINGS.some(([a, b]) => e >= a && e < b) ? 5 : e < SPLIT ? (r < MR ? 3 : 4) : e < COLLAR ? 2 : 1
}

// ── baking ────────────────────────────────────────────────────────────────────
/** Dots below this stay void, so the dark stays black instead of dusty (CINEMA's floor). */
const FLOOR = .14
/** Dot size from luma: never smaller than a quarter dot once lit. */
export const tone = (v: number) => (v < FLOOR ? 0 : .25 + .75 * Math.min(1, v))
const SS = [-K / 3, 0, K / 3]
/** Blur radii (lattice dots) of the pre-baked levels; level 0 is sharp. */
export const BLUR = [0, 1.1, 2, 3, 4.2]
/** A scene's levels: linear luma (before `tone`), one array per blur radius. */
const baked = new Map<number, Float32Array[]>()
function bakeScene(k: number): Float32Array[] {
  const f = scenes[k].luma, sharp = new Float32Array(NX * NY)
  for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
    const x = xOf(c), y = yOf(r)
    let s = 0
    for (const dy of SS) for (const dx of SS) s += clamp(f(x + dx, y + dy))
    // a little film grain, the same every frame, and the finder's falloff toward its corners
    const vx = (c - MC) / (C1 - C0), vy = (r - MR) / (R1 - R0), fall = 1 - .35 * (vx * vx + vy * vy)
    sharp[r * NX + c] = clamp((s / 9) * fall + .05 * (hash01(c, r, 4620 + k) - .5))
  }
  return BLUR.map(b => (b ? disc(sharp, b) : sharp))
}
/** Disc blur (a lens's defocus is a disc, so bright points open into discs), edges clamped. */
function disc(src: Float32Array, rad: number): Float32Array {
  const out = new Float32Array(NX * NY), R = Math.ceil(rad), taps: [number, number][] = []
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (i * i + j * j <= rad * rad + .25) taps.push([i, j])
  for (let r = 0; r < NY; r++) for (let c = 0; c < NX; c++) {
    let s = 0
    for (const [i, j] of taps) s += src[Math.min(NY - 1, Math.max(0, r + j)) * NX + Math.min(NX - 1, Math.max(0, c + i))]
    out[r * NX + c] = s / taps.length
  }
  return out
}
export const levelsOf = (k: number) => { let l = baked.get(k); if (!l) baked.set(k, (l = bakeScene(k))); return l }

// ── a frame ───────────────────────────────────────────────────────────────────
/** Focus error at which the ground glass is at its last blur level. */
const FULL = .55
/** How far (dots) the split halves part at focus error d: whole dots, up to 6 each way. */
export const split = (d: number) => Math.max(-6, Math.min(6, Math.round(d * 15)))
/** Under this focus error the halves line up and the frame counts as sharp. */
export const SHARP = .03
/** What a frame shows: the scene, its focus error (ring minus the scene's sharp point), the collar's shimmer phase. */
export interface View { scene: number; d: number; shimmer: number }
/** The window's dots for view `v` (linear luma, before `tone`), into `out`. */
export function compose(v: View, out: Float32Array): Float32Array {
  const L = levelsOf(v.scene), d = Math.abs(v.d) < SHARP ? 0 : v.d, a = Math.min(1, Math.abs(d) / FULL) * (BLUR.length - 1)
  const lo = Math.floor(a), hi = Math.min(BLUR.length - 1, lo + 1), w = a - lo, A = L[lo], B = L[hi], sharp = L[0]
  const s = split(d), m = Math.min(3, Math.round(Math.abs(d) * 9))
  for (let i = 0; i < out.length; i++) {
    const g = region[i]
    if (g === 0) { out[i] = 0; continue }
    const c = i % NX
    if (g === 1 || g === 5) out[i] = (A[i] + (B[i] - A[i]) * w) * (g === 5 ? RING : 1)
    else if (g === 3 || g === 4) out[i] = sharp[i - c + Math.min(NX - 1, Math.max(0, c + (g === 3 ? s : -s)))]
    else {
      // the collar: a checker of tiny prisms, each looking a little to one side
      const r = (i - c) / NX, side = ((c + r + v.shimmer) & 1) ? 1 : -1, cc = Math.min(NX - 1, Math.max(0, c + side * m))
      const rr = Math.min(NY - 1, Math.max(0, r + (m > 1 ? side : 0)))
      out[i] = m ? L[1][rr * NX + cc] : sharp[i]
    }
  }
  return out
}
