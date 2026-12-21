/**
 * The world tree's light and air (#454, #456), baked once (bake parts of `./tree-grow.ts`, after the bark): the glowing core low in the trunk, the blossom canopy of
 * the crown, the backlight behind the crown's centre and the mist around the tree. All of it is dot sites or a mask
 * on the bark lattice; `./tree-draw.ts` decides tones per frame.
 * - Core: bark cells round the trunk's axis, a hand's width above the ground, glow from inside (the one accent,
 *   `active` at the heart, `activeDim` round it, the strands beside it lit).
 * - Canopy: stippled halftone clumps of uneven size round the crown's clumps (`tree-grow.ts`), overlapping, their
 *   edges broken by noise. Dense with bigger dots in a clump's heart, sparse and fine at its rim; brighter toward the
 *   backlight. Every site hangs on its nearest crown node, so a timeline's blossoms come and go with its branch.
 *   About two thirds of the clumps catch a pulse's red for a moment as it arrives.
 * - Backlight: fine sites on a jittered grid whose chance falls off from the crown's centre, behind the branches.
 * - Mist: a faint field of the smallest dots from fBm, thinning toward the card's edges, thicker near the ground.
 */
import { hash01 } from '../../engine/math'
import { dexp, dpow, fbm2 } from '../../engine/noise'
import { GROUND, NX, NY, SEED, addBake, barkAcross, barkNode, clumps, crown, yOf, type Pt } from './tree-grow'

// ── the core ──────────────────────────────────────────────────────────────────
/**
 * The look the owner picked in #473 (B, the warmer glow): a tall core, and two thirds of the clumps catch a pulse's
 * red. The other two looks shown there: A is CORE_H = 11 with BLOOM_RED = .34; C is A with LIGHT_R = 42.
 */
export const CORE_Y = GROUND - 17, CORE_H = 14
/** Per bark lattice cell: how strongly it glows from inside (0 = not at all). */
export const core = new Float32Array(NX * NY)
addBake(() => {
  for (let at = 0; at < NX * NY; at++) {
    const n = barkNode[at]
    if (n < 0 || n >= crown.count) continue
    const dy = (yOf((at / NX) | 0) - CORE_Y) / CORE_H, w = 1 - Math.abs(barkAcross[at]) / .95
    if (Math.abs(dy) < 1 && w > 0) core[at] = w * (1 - dy * dy) * (.85 + .15 * hash01(at, 3, SEED))
  }
})

// ── the canopy ────────────────────────────────────────────────────────────────
/** The share of clumps that catch a pulse's red; the canopy's site spacing (cells). */
export const BLOOM_RED = .65, STIPPLE = 1.75
export const LIGHT: Pt = [72, 42], LIGHT_R = 34
export interface Canopy {
  /** Per site: position, dot size, density (0 rim … 1 heart), backlight (0 … 1 at the light), the crown node it hangs on, its clump. */
  x: Float32Array; y: Float32Array; size: Float32Array; d: Float32Array; l: Float32Array; node: Int32Array; clump: Int32Array
  /** Per clump: whether it catches red. */
  red: Uint8Array
}
const lightAt = (x: number, y: number) => { const dx = (x - LIGHT[0]) / 1.35, dy = y - LIGHT[1]; return Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / LIGHT_R) }
function canopyOf(): Canopy {
  // crown nodes in 6-cell buckets, for each site's nearest node
  const B = 6, buckets = new Map<number, number[]>()
  for (let i = 1; i < crown.count; i++) { const key = Math.floor(crown.x[i] / B) * 64 + Math.floor(crown.y[i] / B), l = buckets.get(key); if (l) l.push(i); else buckets.set(key, [i]) }
  const nearestNode = (x: number, y: number) => {
    let best = -1, bd = 100
    const bx = Math.floor(x / B), by = Math.floor(y / B)
    for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) for (const i of buckets.get((bx + j) * 64 + by + k) ?? []) {
      const d = (crown.x[i] - x) ** 2 + (crown.y[i] - y) ** 2
      if (d < bd) { bd = d; best = i }
    }
    return best
  }
  // each clump a halftone puff on a hex grid: dense with big dots at its heart, sparse and fine at its rim, its edge
  // broken into lobes by noise; puffs overlap, and a site that would touch one kept before is dropped
  const S = STIPPLE, X: number[] = [], Y: number[] = [], Z: number[] = [], D: number[] = [], L: number[] = [], N: number[] = [], C: number[] = []
  const kept = new Map<number, number[]>()
  const clear = (x: number, y: number, z: number) => {
    const bx = Math.floor(x / 3), by = Math.floor(y / 3)
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const q of kept.get((bx + j) * 256 + by + k) ?? []) {
      const m = .42 * (Z[q] + z) + .2
      if ((X[q] - x) ** 2 + (Y[q] - y) ** 2 < m * m) return false
    }
    return true
  }
  clumps.forEach((c, k) => {
    const R = c.r * 1.25, rows = Math.ceil(R / (S * .866))
    for (let j = -rows; j <= rows; j++) for (let i = -Math.ceil(R / S) - 1; i <= Math.ceil(R / S) + 1; i++) {
      const h1 = hash01(k * 97 + i, j, 61), h2 = hash01(k * 97 + i, j, 67), h3 = hash01(k * 97 + i, j, 71)
      const x = c.x + (i + (j & 1) * .5) * S + (h1 - .5) * .5, y = c.y + j * S * .866 + (h2 - .5) * .5
      const lobe = c.r * (1 + .38 * fbm2(x / 6, y / 6, 2, SEED + 5)), q = Math.sqrt((x - c.x) ** 2 + (y - c.y) ** 2) / lobe
      const grain = .5 + .5 * fbm2(x / 2.6, y / 2.6, 2, SEED + 6)
      if (q >= 1.15 || h3 > (q < .55 ? 1 : 1.5 - 1.3 * q) * (.65 + .55 * grain)) continue
      const light = lightAt(x, y), d = Math.max(0, Math.min(1, (1 - q) * (.8 + .4 * grain)))
      const z = d > .62 ? 1.5 : d > .42 ? 1.25 : d > .24 ? 1 : d > .1 ? .8 : .6
      if (!clear(x, y, z)) continue
      const node = nearestNode(x, y)
      if (node < 0) continue
      const at = X.length, key = Math.floor(x / 3) * 256 + Math.floor(y / 3), l = kept.get(key)
      if (l) l.push(at); else kept.set(key, [at])
      X.push(x); Y.push(y); Z.push(z); D.push(d); L.push(light); N.push(node); C.push(k)
    }
  })
  return {
    x: Float32Array.from(X), y: Float32Array.from(Y), size: Float32Array.from(Z), d: Float32Array.from(D), l: Float32Array.from(L),
    node: Int32Array.from(N), clump: Int32Array.from(C), red: Uint8Array.from(clumps, (_, k) => (hash01(k, SEED, 21) < BLOOM_RED ? 1 : 0)),
  }
}
export let canopy!: Canopy
addBake(() => { canopy = canopyOf() })
/** Per crown node: how deep inside a clump it sits (0 = outside); thin twigs there hide under the blossoms. */
export let covered!: Float32Array
addBake(() => {
  covered = Float32Array.from({ length: crown.count }, (_, i) => {
    let m = 0
    for (const c of clumps) m = Math.max(m, 1 - ((crown.x[i] - c.x) ** 2 + (crown.y[i] - c.y) ** 2) / (c.r * c.r))
    return m
  })
})

// ── backlight and mist ────────────────────────────────────────────────────────
export interface Haze { x: Float32Array; y: Float32Array; k: Float32Array }
/** Backlight: k = 0 at the centre … 1 at the rim. */
export let backlight!: Haze
addBake(() => { backlight = backlightOf() })
function backlightOf(): Haze {
  const X: number[] = [], Y: number[] = [], Kk: number[] = []
  for (let gy = LIGHT[1] - LIGHT_R; gy <= LIGHT[1] + LIGHT_R; gy += 1.9) for (let gx = LIGHT[0] - LIGHT_R * 1.35; gx <= LIGHT[0] + LIGHT_R * 1.35; gx += 1.9) {
    const x = gx + (hash01(gx * 10, gy * 10, 31) - .5) * 1.2, y = gy + (hash01(gx * 10, gy * 10, 37) - .5) * 1.2
    const k = 1 - lightAt(x, y)
    if (k < 1 && hash01(gx * 10, gy * 10, 41) < .9 * dpow(1 - k, 1.2)) { X.push(x); Y.push(y); Kk.push(k) }
  }
  return { x: Float32Array.from(X), y: Float32Array.from(Y), k: Float32Array.from(Kk) }
}
/** Mist: k = how thick the mist is there (0..1); thicker in a band along the ground. */
export let mist!: Haze
addBake(() => { mist = mistOf() })
function mistOf(): Haze {
  const X: number[] = [], Y: number[] = [], Kk: number[] = []
  for (let gy = 12; gy < 143; gy += 2.8) for (let gx = 1.5; gx < 143; gx += 2.8) {
    const x = gx + (hash01(gx * 10, gy * 10, 51) - .5) * 2, y = gy + (hash01(gx * 10, gy * 10, 53) - .5) * 2
    const m = .5 + .5 * fbm2(x / 22, y / 22, 3, SEED), ex = (x - 72) / 78, ey = (y - 70) / 82, edge = Math.max(0, 1 - ex * ex - ey * ey)
    const g = (y - GROUND + 2) / 15, base = .95 * dexp(-g * g) * Math.max(0, 1 - Math.abs(x - 72) / 84)
    const k = Math.min(1, m * edge + base * (.6 + .4 * m))
    if (hash01(gx * 10, gy * 10, 57) < .62 * k) { X.push(x); Y.push(y); Kk.push(k) }
  }
  return { x: Float32Array.from(X), y: Float32Array.from(Y), k: Float32Array.from(Kk) }
}
