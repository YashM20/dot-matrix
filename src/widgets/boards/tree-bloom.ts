/**
 * The world tree's light and air (#454), baked once: the glowing core low in the trunk, the blossom clumps of the
 * crown, the backlight behind the crown's centre and the mist around the tree. All of it is dot sites or a mask on the
 * bark lattice; `./tree-draw.ts` decides tones per frame.
 * - Core: bark cells near the trunk's axis, a hand's width above the ground, glow from inside (the one accent, `active`
 *   at the heart, `activeDim` round it).
 * - Blossoms: stippled clumps of uneven size on twig tips, dense and bigger at the heart, sparse and fine at the rim.
 *   About a third of them catch a pulse's red for a moment as it arrives.
 * - Backlight: fine sites on a jittered grid whose chance falls off from the crown's centre, behind the branches.
 * - Mist: a faint field of the smallest dots from fBm, thinning toward the card's edges.
 */
import { hash01 } from '../../engine/math'
import { dcos, dpow, dsin, fbm2, rngFor } from '../../engine/noise'
import { GROUND, NX, NY, SEED, barkAcross, barkNode, crown, yOf, type Pt } from './tree-grow'

// ── the core ──────────────────────────────────────────────────────────────────
export const CORE_Y = GROUND - 15, CORE_H = 9
/** Per bark lattice cell: how strongly it glows from inside (0 = not at all). */
export const core = new Float32Array(NX * NY)
for (let at = 0; at < NX * NY; at++) {
  const n = barkNode[at]
  if (n < 0 || n >= crown.count) continue
  const dy = (yOf((at / NX) | 0) - CORE_Y) / CORE_H, w = 1 - Math.abs(barkAcross[at]) / .75
  if (Math.abs(dy) < 1 && w > 0) core[at] = w * (1 - dy * dy)
}

// ── blossoms ──────────────────────────────────────────────────────────────────
/** Clumps on the crown; the share that catches a pulse's red. */
export const BLOOMS = 58, BLOOM_RED = .34
export interface Blooms {
  /** Per point: position, size, rank (0 heart … 1 rim) and its clump. */
  x: Float32Array; y: Float32Array; size: Float32Array; rank: Float32Array; clump: Int32Array
  /** Per clump: the crown node it hangs on, and whether it catches red. */
  anchor: Int32Array; red: Uint8Array
}
export const SIZES = [.6, .8, 1, 1.25] as const
function bloom(): Blooms {
  const kids = new Int32Array(crown.count)
  for (let i = 0; i < crown.count; i++) if (crown.parent[i] >= 0) kids[crown.parent[i]]++
  // tips and the nodes just inside them, in a fixed shuffled order, kept 6.5 cells apart
  const cand: number[] = []
  for (let i = 1; i < crown.count; i++) if (crown.y[i] < 72 && crown.desc[i] <= 6) cand.push(i)
  cand.sort((a, b) => hash01(a, SEED, 11) - hash01(b, SEED, 11))
  const anchors: number[] = []
  for (const i of cand) {
    if (anchors.length >= BLOOMS) break
    if (anchors.some(j => (crown.x[i] - crown.x[j]) ** 2 + (crown.y[i] - crown.y[j]) ** 2 < 42)) continue
    anchors.push(i)
  }
  const X: number[] = [], Y: number[] = [], S: number[] = [], Rk: number[] = [], C: number[] = []
  anchors.forEach((a, k) => {
    const rng = rngFor(SEED, 0xb100, k), R = 2.6 + 3.8 * rng(), n = Math.round(1.3 * R * R)
    for (let q = 0; q < n; q++) {
      const t = rng() * 6.2832, u = rng(), rr = R * dpow(u, .75), x = crown.x[a] + rr * dcos(t), y = crown.y[a] + rr * dsin(t) * .85
      const rank = rr / R, sz = rank < .3 ? (rng() < .5 ? 3 : 2) : rank < .6 ? (rng() < .5 ? 2 : 1) : rank < .85 ? 1 : 0
      X.push(x); Y.push(y); S.push(SIZES[sz]); Rk.push(rank); C.push(k)
    }
  })
  return {
    x: Float32Array.from(X), y: Float32Array.from(Y), size: Float32Array.from(S), rank: Float32Array.from(Rk), clump: Int32Array.from(C),
    anchor: Int32Array.from(anchors), red: Uint8Array.from(anchors, (_, k) => (hash01(k, SEED, 21) < BLOOM_RED ? 1 : 0)),
  }
}
export const blooms = bloom()

// ── backlight and mist ────────────────────────────────────────────────────────
export const LIGHT: Pt = [73, 40], LIGHT_R = 26
export interface Haze { x: Float32Array; y: Float32Array; k: Float32Array }
/** Backlight: k = 0 at the centre … 1 at the rim. */
export const backlight: Haze = (() => {
  const X: number[] = [], Y: number[] = [], Kk: number[] = []
  for (let gy = LIGHT[1] - LIGHT_R; gy <= LIGHT[1] + LIGHT_R; gy += 2.1) for (let gx = LIGHT[0] - LIGHT_R * 1.3; gx <= LIGHT[0] + LIGHT_R * 1.3; gx += 2.1) {
    const x = gx + (hash01(gx * 10, gy * 10, 31) - .5) * 1.4, y = gy + (hash01(gx * 10, gy * 10, 37) - .5) * 1.4
    const dx = (x - LIGHT[0]) / 1.3, dy = y - LIGHT[1], k = Math.sqrt(dx * dx + dy * dy) / LIGHT_R
    if (k < 1 && hash01(gx * 10, gy * 10, 41) < .85 * dpow(1 - k, 1.4)) { X.push(x); Y.push(y); Kk.push(k) }
  }
  return { x: Float32Array.from(X), y: Float32Array.from(Y), k: Float32Array.from(Kk) }
})()
/** Mist: k = how thick the mist is there (0..1). */
export const mist: Haze = (() => {
  const X: number[] = [], Y: number[] = [], Kk: number[] = []
  for (let gy = 12; gy < 143; gy += 3.1) for (let gx = 1.5; gx < 143; gx += 3.1) {
    const x = gx + (hash01(gx * 10, gy * 10, 51) - .5) * 2, y = gy + (hash01(gx * 10, gy * 10, 53) - .5) * 2
    const m = .5 + .5 * fbm2(x / 22, y / 22, 3, SEED), ex = (x - 72) / 78, ey = (y - 68) / 82, edge = Math.max(0, 1 - ex * ex - ey * ey)
    const k = m * edge
    if (hash01(gx * 10, gy * 10, 57) < .6 * k) { X.push(x); Y.push(y); Kk.push(k) }
  }
  return { x: Float32Array.from(X), y: Float32Array.from(Y), k: Float32Array.from(Kk) }
})()
