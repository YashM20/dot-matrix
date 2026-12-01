/**
 * The world tree's growth (#454), baked once at module load and pure from then on.
 * - Crown and roots: two space colonisation runs (Runions et al. 2007, `engine/life/grow.ts`). Guide attractors on the
 *   trunk's line pull the first nodes straight up, so the trunk rises before it forks; the roots grow down and spread
 *   wide just under the ground. Every node keeps the iteration it was born in, so a timeline scrubs its growth.
 * - Thickness is the pipe model (descendants^(1/2.5)). Limbs at least `LIMB_R` cells in radius are baked onto the bark
 *   lattice (K = 2.5 cells); thinner twigs stay single dot sites, sized by thickness.
 * - Each twig tip carries a sprig from a small stochastic L-system (Prusinkiewicz and Lindenmayer 1990), drawn as fine
 *   sites: the crown's texture.
 * - Five side branches of the crown are the looping timelines: hidden, then regrown by birth iteration, then pruned.
 */
import { colonise, lsystem, turtleSites, type Colony, type ColonySpec } from '../../engine/life/grow'
import { datan2, dcos, dsin, rngFor } from '../../engine/noise'
import { hash01 } from '../../engine/math'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { TILE } from '../types'

export type Pt = [number, number]
export const SEED = 454
/** Ground row and the trunk's foot (card cells). */
export const GROUND = 104, BASE: Pt = [72, GROUND]
/** Card cells of radius per unit of pipe thickness; limbs from LIMB_R up go on the bark lattice. */
export const RK = .46, LIMB_R = 1.3

/** A drawable branch set: parent links, birth iteration, pipe thickness, path distance from the trunk's foot (negative down the roots). */
export interface Branches {
  x: Float32Array; y: Float32Array; parent: Int32Array; born: Uint16Array
  thick: Float32Array; dist: Float32Array; desc: Int32Array; count: number
}
export function branchesOf(c: Colony, sign = 1, dist0 = 0): Branches {
  const dist = new Float32Array(c.count)
  for (let i = 0; i < c.count; i++) {
    const p = c.parent[i]
    if (p < 0) { dist[i] = dist0; continue }
    const dx = c.x[i] - c.x[p], dy = c.y[i] - c.y[p]
    dist[i] = dist[p] + sign * Math.sqrt(dx * dx + dy * dy)
  }
  return { x: c.x, y: c.y, parent: c.parent, born: c.born, thick: c.thickness, dist, desc: c.descendants, count: c.count }
}

// ── the two colonies ──────────────────────────────────────────────────────────
function crownSpec(): ColonySpec {
  const rng = rngFor(SEED, 0xc1, 0), att: Pt[] = []
  for (let y = GROUND - 6; y >= 78; y -= 5) att.push([72, y])
  for (let n = 0; att.length < 650 && n < 80000; n++) {
    const x = 3 + rng() * 138, y = 13 + rng() * 60, dx = (x - 72) / 69, dy = (y - 47) / 35
    if (dx * dx + dy * dy > 1) continue
    if (y > 58 && Math.abs(x - 72) < 10) continue
    att.push([x, y])
  }
  return { seed: SEED, root: [BASE], attractors: att, influence: 16, kill: 3.6, step: 2, tropism: [0, -1, .05], maxNodes: 1800, maxIterations: 180 }
}
function rootSpec(): ColonySpec {
  const rng = rngFor(SEED, 0x700, 0), att: Pt[] = []
  for (let n = 0; att.length < 300 && n < 40000; n++) {
    const x = 3 + rng() * 138, y = GROUND + 4 + rng() * 34, k = (y - GROUND - 4) / 34
    if (Math.abs(x - 72) > 69 - 50 * k || rng() < k * .55) continue
    att.push([x, y])
  }
  return { seed: SEED + 1, root: [[BASE[0], GROUND + 1]], attractors: att, influence: 12, kill: 2.6, step: 2, tropism: [0, 1, .06], maxNodes: 700, maxIterations: 120 }
}
export const crown = branchesOf(colonise(crownSpec()))
export const roots = branchesOf(colonise(rootSpec()), -1)

/** Card-cell radius of a node: pipe thickness, with a flared foot where the trunk meets the ground. */
export function radiusOf(b: Branches, i: number): number {
  const r = RK * b.thick[i], y = b.y[i]
  if (y <= GROUND) { const h = (y - (GROUND - 14)) / 14; return h > 0 ? r * (1 + 2.2 * h * h * h) : r }
  const h = 1 - (y - GROUND) / 6
  return h > 0 ? r * (1 + .5 * h * h) : r
}

// ── the looping timelines: five side branches of the crown ─────────────────────
export interface Timeline { set: Branches; nodes: Int32Array; local: Uint16Array; iters: number }
const isAncestor = (b: Branches, a: number, d: number) => { for (let i = b.parent[d]; i >= 0; i = b.parent[i]) if (i === a) return true; return false }
function pickTimelines(b: Branches, n: number): number[] {
  const cand: number[] = []
  for (let i = 1; i < b.count; i++) {
    const p = b.parent[i], d = b.desc[i]
    if (p < 0 || d < 14 || d > 90 || b.desc[p] < 1.5 * d || b.desc[p] - d < 4 || b.y[i] > 66) continue
    cand.push(i)
  }
  cand.sort((a, c) => b.desc[c] - b.desc[a] || a - c)
  const out: number[] = []
  for (const c of cand) {
    if (out.length === n) break
    if (out.some(q => isAncestor(b, q, c) || isAncestor(b, c, q) || (b.x[q] - b.x[c]) ** 2 + (b.y[q] - b.y[c]) ** 2 < 144)) continue
    out.push(c)
  }
  out.sort((a, c) => b.x[a] - b.x[c])
  // sprout order: across the crown, never two neighbours in a row
  return [0, 2, 4, 1, 3].filter(k => k < out.length).map(k => out[k])
}
/** Per crown node: the timeline it belongs to, or −1 (the standing tree). */
export const owner = new Int8Array(crown.count).fill(-1)
export const timelines: Timeline[] = pickTimelines(crown, 5).map((r, k) => {
  owner[r] = k
  for (let i = r + 1; i < crown.count; i++) if (crown.parent[i] >= 0 && owner[crown.parent[i]] === k) owner[i] = k
  const nodes: number[] = []
  for (let i = r; i < crown.count; i++) if (owner[i] === k) nodes.push(i)
  const local = Uint16Array.from(nodes, i => crown.born[i] - crown.born[r])
  return { set: crown, nodes: Int32Array.from(nodes), local, iters: Math.max(1, ...local) }
})

// ── tips the keyboard steps along ─────────────────────────────────────────────
/** Seven twig tips of the standing crown, one per seventh of its width, the highest in each, left to right. */
export const TIPS: number[] = (() => {
  const kids = new Uint8Array(crown.count)
  for (let i = 0; i < crown.count; i++) if (crown.parent[i] >= 0) kids[crown.parent[i]] = 1
  const out: number[] = []
  for (let k = 0; k < 7; k++) {
    const x0 = 8 + k * 18.3, x1 = x0 + 18.3
    let best = -1
    for (let i = 0; i < crown.count; i++) {
      if (kids[i] || owner[i] >= 0 || crown.x[i] < x0 || crown.x[i] >= x1) continue
      if (best < 0 || crown.y[i] < crown.y[best]) best = i
    }
    if (best >= 0) out.push(best)
  }
  return out
})()

// ── sprigs: the crown's texture ───────────────────────────────────────────────
export interface Sprigs { x: Float32Array; y: Float32Array; start: Int32Array; end: Int32Array }
/** A stochastic L-system sprig on every twig tip of `b`, along the tip's heading. */
export function sprigsOf(b: Branches, seed: number): Sprigs {
  const kids = new Uint8Array(b.count), xs: number[] = [], ys: number[] = []
  const start = new Int32Array(b.count), end = new Int32Array(b.count)
  for (let i = 0; i < b.count; i++) if (b.parent[i] >= 0) kids[b.parent[i]] = 1
  for (let i = 0; i < b.count; i++) {
    start[i] = end[i] = xs.length
    const p = b.parent[i]
    if (kids[i] || p < 0) continue
    const str = lsystem({ axiom: 'X', rules: { X: [['F[+X][-X]', 3], ['F[+X]X', 1], ['F[-X]X', 1], ['FX', 1]] }, generations: 3, seed: seed + i })
    const heading = datan2(b.y[i] - b.y[p], b.x[i] - b.x[p])
    const s = turtleSites(str, { x: b.x[i], y: b.y[i], heading, angle: .45 + .3 * hash01(i, seed, 3), step: 1.6, spacing: 1.6 })
    for (let k = 0; k < s.count; k++) { xs.push(s.x[k]); ys.push(s.y[k]) }
    end[i] = xs.length
  }
  return { x: Float32Array.from(xs), y: Float32Array.from(ys), start, end }
}
export const crownSprigs = sprigsOf(crown, SEED)

// ── the bark lattice ──────────────────────────────────────────────────────────
export const K = 2.5, ORIGIN: Pt = [.75, .75]
export const LAT = latticeGrid(TILE, K, ORIGIN), NX = LAT.cols, NY = LAT.rows
export const xOf = (c: number) => ORIGIN[0] + (c + .5) * K - .5
export const yOf = (r: number) => ORIGIN[1] + (r + .5) * K - .5
/**
 * Per lattice cell: bark value (0 = empty), owning node (crown index, or crown.count + root index), path distance, and
 * the signed offset across its limb (−1 left edge … 1 right edge).
 */
export const bark = new Float32Array(NX * NY), barkNode = new Int32Array(NX * NY).fill(-1), barkDist = new Float32Array(NX * NY), barkAcross = new Float32Array(NX * NY)
/** Per crown / root node: covered by the bark lattice (its twig site is not drawn). */
export const onBark = { crown: new Uint8Array(crown.count), roots: new Uint8Array(roots.count) }
function bakeBark() {
  const across = new Float32Array(NX * NY).fill(2)
  const stamp = (b: Branches, i: number, base: number, cover: Uint8Array) => {
    const p = b.parent[i], r = radiusOf(b, i)
    if (p < 0 || r < LIMB_R) return
    cover[i] = 1
    const ax = b.x[p], ay = b.y[p], bx = b.x[i], by = b.y[i], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - ORIGIN[0]) / K) - 1), c1 = Math.min(NX - 1, Math.ceil((Math.max(ax, bx) + r - ORIGIN[0]) / K) + 1)
    const r0 = Math.max(0, Math.floor((Math.min(ay, by) - r - ORIGIN[1]) / K) - 1), r1 = Math.min(NY - 1, Math.ceil((Math.max(ay, by) + r - ORIGIN[1]) / K) + 1)
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
      const px = xOf(col), py = yOf(row), u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2))
      const dx = px - ax - u * vx, dy = py - ay - u * vy, s = Math.sqrt(dx * dx + dy * dy) / Math.max(r, K * .62)
      const at = row * NX + col
      if (s >= 1 || s >= across[at]) continue
      across[at] = s; barkNode[at] = base + i; barkDist[at] = b.dist[p] + u * (b.dist[i] - b.dist[p])
      barkAcross[at] = vx * dy - vy * dx < 0 ? -s : s
      bark[at] = 1
    }
  }
  for (let i = 0; i < crown.count; i++) if (owner[i] < 0) stamp(crown, i, 0, onBark.crown)
  for (let i = 0; i < roots.count; i++) stamp(roots, i, crown.count, onBark.roots)
  // bark texture: three strands braided round each other along the limb; the strand in front is lit, the one
  // behind sinks into a groove, so the trunk reads twisted. Roots fade into the ground.
  for (let at = 0; at < NX * NY; at++) {
    if (!bark[at]) continue
    const c = at % NX, r = (at / NX) | 0, h = hash01(c, r, SEED), s = barkAcross[at], a = barkDist[at] * .2
    let ridge = 0
    for (let k = 0; k < 3; k++) {
      const ph = a + k * 2.0944, d = Math.abs(s - .74 * dsin(ph)), front = .55 + .45 * dcos(ph)
      ridge = Math.max(ridge, Math.max(0, 1 - d / .34) * front)
    }
    let v = (.4 + .6 * ridge) * (.82 + .18 * (1 - s * s)) * (.88 + .12 * h)
    if (barkNode[at] >= crown.count) v *= .3 + .45 * Math.max(0, 1 - (yOf(r) - GROUND) / 36)
    bark[at] = Math.max(.18, Math.min(1, v))
  }
}
bakeBark()

// ── a new timeline split from a branch ────────────────────────────────────────
/** A small colony grown from `at` (card cells) along `heading` (unit), bent to one side by `side` (±1). */
export function splitColony(at: Pt, heading: Pt, side: number, n: number, dist0: number): Branches {
  const rng = rngFor(SEED, 0x5b1, n), att: Pt[] = [], down = at[1] > GROUND
  const turn = .55 * side, c = dcos(turn), s = dsin(turn), hx = heading[0] * c - heading[1] * s, hy = heading[0] * s + heading[1] * c
  for (let k = 0; att.length < 70 && k < 2000; k++) {
    const a = (rng() - .5) * 1.4, d = 5 + rng() * 22, ca = dcos(a), sa = dsin(a)
    const x = at[0] + d * (hx * ca - hy * sa), y = at[1] + d * (hx * sa + hy * ca)
    if (x < 3 || x > 141 || y < 12 || y > 141 || (down ? y < GROUND + 3 : y > GROUND - 4)) continue
    att.push([x, y])
  }
  if (!att.length) att.push([at[0] + 8 * hx, at[1] + 8 * hy])
  return branchesOf(colonise({ seed: SEED + 97 * n, root: [at], attractors: att, influence: 9, kill: 2.2, step: 2, maxNodes: 140, maxIterations: 40 }), down ? -1 : 1, dist0)
}
