/**
 * Optimal-transport dot migration (#668): every dot of shape A travels to its own place in shape B, and the
 * pairing keeps the total squared distance small, so a change reads as motion and the dots that are already
 * close barely move. Hilbert-rank `migrate` keeps neighbours together; this keeps paths short.
 *
 * Pairing, decided once at setup (deterministic: no RNG, ties break by index):
 * - Small sets (cost matrix width ≤ `exact`, default 200): an exact assignment (Hungarian method with
 *   potentials, O(n² m) on an n × m cost matrix; about 20 ms for 200 dots in Node, a few ms for 60).
 * - Large sets: sliced transport. A's dots flow toward B one sorted projection at a time (`iterations`
 *   golden-angle directions), the flowed points pair with B by Hilbert rank, then `passes` rounds re-solve blocks
 *   of `block` pairs that start near each other exactly (`pairLarge`). O(n log n · iterations + n · block² · passes);
 *   ≈ 1.2× the exact cost on uniform clouds of 180 to 400 dots, where exact is the reference.
 *
 * Unequal counts: `split` (default) gives every dot a partner. Each dot of the smaller set leaves as one or more
 * copies (split), or several dots of the larger set arrive on one (merge); every dot is used at least once. The exact
 * pairing decides which dots split with copies capped at ⌈max / min⌉; the large path sends each spare to its
 * nearest dot of the other shape, uncapped. `fade` pairs only min(nA, nB) dots (the ones transport wants) and
 * the spares shrink to nothing, or grow from nothing, where they stand.
 *
 * A frame is position and size per dot at progress t (0 = A, 1 = B), written into a reused Float64Array:
 * no allocation per frame after setup. Units are the caller's (card cells for boards).
 */

/** A dot to move: centre and size (any unit, the frame keeps it). */
export interface TransportDot { x: number; y: number; r: number }

export interface TransportOptions {
  /** Unequal counts: `split` (every dot travels, copies split and merge) or `fade` (spares shrink or grow in place). */
  spares?: 'split' | 'fade'
  /** Largest set (after `split` copies) solved exactly; above it the sliced pairing runs. Default 200, capped at 400. */
  exact?: number
  /** Sliced-advection steps on large sets, one projection direction each (default 32). */
  iterations?: number
  /** Refinement passes after the projection pairing (default 2) and the pairs each pass re-solves together (default 32). */
  passes?: number
  block?: number
  /** Share of the timeline (0..0.9) over which starts spread: the farthest travellers leave first, so all land together. */
  stagger?: number
  /** Bow of each path as a fraction of its length, perpendicular to it (+ = clockwise in y-down space). */
  arc?: number
  /** Easing of each dot's own progress (default: smoothstep). */
  ease?: (t: number) => number
}

/** Floats per dot in a frame: x, y, r. */
export const TRANSPORT_STRIDE = 3

export interface Transport {
  /** Dots drawn per frame. `split`: max(nA, nB); `fade`: nA + nB − min(nA, nB) pairs and spares, also max(nA, nB). */
  readonly count: number
  /** Per drawn dot: its index in `from` / `to`, or −1 for a spare that grows from (from = −1) or fades to (to = −1) nothing. */
  readonly fromIndex: Int32Array
  readonly toIndex: Int32Array
  /** Total squared distance of the pairing (spares count 0). */
  readonly cost: number
  /** True when the exact assignment solved it. */
  readonly exact: boolean
  /** The frame at progress t, TRANSPORT_STRIDE floats per dot; reuses `out` (or one buffer of its own). */
  frame(t: number, out?: Float64Array): Float64Array
}

import { hilbertOrder } from './hilbert'

const smooth = (t: number) => t * t * (3 - 2 * t)
const EXACT_CAP = 400

/**
 * Exact minimum-cost assignment of `n` rows to `m ≥ n` columns (row-major `cost`, n × m). Returns the column of
 * each row. Hungarian method with potentials (e-maxx form), O(n² m), deterministic.
 */
export function assignExact(cost: ArrayLike<number>, n: number, m: number): Int32Array {
  if (n > m) throw new Error('assignExact: more rows than columns')
  const INF = Infinity, u = new Float64Array(n + 1), v = new Float64Array(m + 1)
  const p = new Int32Array(m + 1), way = new Int32Array(m + 1), minv = new Float64Array(m + 1), used = new Uint8Array(m + 1)
  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    minv.fill(INF); used.fill(0)
    do {
      used[j0] = 1
      const i0 = p[j0], row = (i0 - 1) * m
      let delta = INF, j1 = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const cur = cost[row + j - 1] - u[i0] - v[j]
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0 }
        if (minv[j] < delta) { delta = minv[j]; j1 = j }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta } else minv[j] -= delta
      }
      j0 = j1
    } while (p[j0] !== 0)
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1 } while (j0)
  }
  const out = new Int32Array(n).fill(-1)
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1
  return out
}

const d2 = (a: TransportDot, b: TransportDot) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy }

interface Pairing { fromIndex: Int32Array; toIndex: Int32Array; exact: boolean }

/** Exact pairing. `split`: the smaller set's dots as capped copies, the first copy of each forced in by a constant. */
function pairExact(A: readonly TransportDot[], B: readonly TransportDot[], spares: 'split' | 'fade'): Pairing {
  const nA = A.length, nB = B.length, aSmall = nA <= nB, S = aSmall ? A : B, L = aSmall ? B : A, nS = S.length, nL = L.length
  const cost = (s: number, l: number) => (aSmall ? d2(S[s], L[l]) : d2(L[l], S[s]))
  if (spares === 'fade' || nS === nL) {
    // rows = the smaller set, columns = the larger: the unmatched columns are the spares
    const c = new Float64Array(nS * nL)
    for (let s = 0; s < nS; s++) for (let l = 0; l < nL; l++) c[s * nL + l] = cost(s, l)
    const col = assignExact(c, nS, nL), sOf = new Int32Array(nL).fill(-1)
    for (let s = 0; s < nS; s++) sOf[col[s]] = s
    const fromIndex = new Int32Array(nL), toIndex = new Int32Array(nL)
    for (let l = 0; l < nL; l++) { if (aSmall) { fromIndex[l] = sOf[l]; toIndex[l] = l } else { fromIndex[l] = l; toIndex[l] = sOf[l] } }
    return { fromIndex, toIndex, exact: true }
  }
  // split: rows = the larger set, columns = copies of the smaller set (⌈nL / nS⌉ each); every copy past the first costs
  // BIG more, so every small dot is used before any is used twice, and BIG cancels out of the choice among those
  const q = Math.ceil(nL / nS), m = nS * q
  let maxD = 0
  for (let s = 0; s < nS; s++) for (let l = 0; l < nL; l++) { const c = cost(s, l); if (c > maxD) maxD = c }
  const BIG = maxD * nL + 1, c = new Float64Array(nL * m)
  for (let l = 0; l < nL; l++) for (let s = 0; s < nS; s++) {
    const base = cost(s, l)
    for (let k = 0; k < q; k++) c[l * m + s * q + k] = base + (k ? BIG : 0)
  }
  const col = assignExact(c, nL, m), fromIndex = new Int32Array(nL), toIndex = new Int32Array(nL)
  for (let l = 0; l < nL; l++) { const s = Math.floor(col[l] / q); if (aSmall) { fromIndex[l] = s; toIndex[l] = l } else { fromIndex[l] = l; toIndex[l] = s } }
  return { fromIndex, toIndex, exact: true }
}

/**
 * Ranks of `n` keys into `out` (out[r] = index of the r-th smallest), ties by index. The key is quantized to 31 bits
 * over its range and packed with the index into one float, so a native numeric sort does it (n < 2^21).
 */
function rankKeys(keys: Float64Array, n: number, packed: Float64Array, out: Int32Array) {
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < n; i++) { const k = keys[i]; if (k < lo) lo = k; if (k > hi) hi = k }
  const q = hi > lo ? 2147483647 / (hi - lo) : 0, SHIFT = 2097152
  for (let i = 0; i < n; i++) packed[i] = Math.floor((keys[i] - lo) * q) * SHIFT + i
  const view = packed.subarray(0, n).sort()
  for (let r = 0; r < n; r++) { const v = view[r]; out[r] = v - Math.floor(v / SHIFT) * SHIFT }
}

/**
 * Large sets: sliced transport, then block refinement.
 * 1. Sliced advection: `iters` times, along a golden-angle direction, sort A's moving points and B by projection
 *    and move each point along the direction to B's projection at its rank (B's quantiles when counts differ).
 *    The points flow into B's shape the way 1-D transport says, one direction at a time.
 * 2. The flowed points sit almost on B: matching their Hilbert ranks to B's pairs near neighbours. When counts
 *    differ, the smaller side's ranks land evenly among the larger side's, and the rest are spares.
 * 3. `split`: each spare joins the nearest dot of the other shape (it splits from it or merges into it), so every
 *    dot travels and every dot of the smaller shape is still used. O(spares · min(nA, nB)).
 * 4. Refinement: pairs in Hilbert order of where they start, cut into blocks of `block`, each block re-solved
 *    exactly among its own targets (a permutation: counts and copies stay, cost never rises). Passes shift the cut
 *    by half a block so pairs trade across block edges.
 */
function pairLarge(A: readonly TransportDot[], B: readonly TransportDot[], spares: 'split' | 'fade', iters: number, passes: number, block: number): Pairing {
  const ns = A.length, nd = B.length, m = Math.max(ns, nd)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const set of [A, B]) for (const d of set) { if (d.x < x0) x0 = d.x; if (d.x > x1) x1 = d.x; if (d.y < y0) y0 = d.y; if (d.y > y1) y1 = d.y }
  const frame: [number, number, number] = [x0, y0, Math.max(x1 - x0, y1 - y0)]
  const xs = Float64Array.from(A, d => d.x), ys = Float64Array.from(A, d => d.y), bx = Float64Array.from(B, d => d.x), by = Float64Array.from(B, d => d.y)
  const keys = new Float64Array(m), packed = new Float64Array(m), rs = new Int32Array(ns), rd = new Int32Array(nd), pd = new Float64Array(nd)
  for (let it = 0; it < iters; it++) {
    const th = it * 2.399963229728653, cx = Math.cos(th), cy = Math.sin(th)
    for (let k = 0; k < nd; k++) pd[k] = keys[k] = bx[k] * cx + by[k] * cy
    rankKeys(keys, nd, packed, rd)
    for (let k = 0; k < ns; k++) keys[k] = xs[k] * cx + ys[k] * cy
    rankKeys(keys, ns, packed, rs)
    for (let r = 0; r < ns; r++) {
      const i = rs[r], target = pd[rd[nd === ns ? r : Math.floor(((r + .5) * nd) / ns)]], dd = target - (xs[i] * cx + ys[i] * cy)
      xs[i] += dd * cx; ys[i] += dd * cy
    }
  }
  // flowed points to targets by Hilbert rank; with unequal counts the smaller side's ranks land evenly
  const hs = hilbertOrder(ns, xs, ys, frame), hd = hilbertOrder(nd, bx, by, frame)
  const from = new Int32Array(m), to = new Int32Array(m), aBig = ns >= nd, nS = Math.min(ns, nd)
  let s = 0
  for (let r = 0; r < m; r++) {
    const pick = s < nS && r === Math.floor(((s + .5) * m) / nS) ? s++ : -1
    if (aBig) { from[r] = hs[r]; to[r] = pick < 0 ? -1 : hd[pick] } else { to[r] = hd[r]; from[r] = pick < 0 ? -1 : hs[pick] }
  }
  if (spares === 'split' && ns !== nd && nS) {
    // a spare joins the nearest dot of the smaller shape
    const small = aBig ? B : A, big = aBig ? A : B
    for (let r = 0; r < m; r++) {
      const own = aBig ? from[r] : to[r], other = aBig ? to[r] : from[r]
      if (other >= 0) continue
      const d = big[own]
      let best = 0, bestD = Infinity
      for (let j = 0; j < nS; j++) { const e = d2(d, small[j]); if (e < bestD) { bestD = e; best = j } }
      if (aBig) to[r] = best; else from[r] = best
    }
  }
  if (passes > 0 && m > 1) {
    const c = (i: number, j: number) => (i < 0 || j < 0 ? 0 : d2(A[i], B[j]))
    // each pair's anchor: where it starts (a dot that grows in starts where it ends)
    const ax = new Float64Array(m), ay = new Float64Array(m)
    for (let k = 0; k < m; k++) { const d = from[k] >= 0 ? A[from[k]] : B[to[k]]; ax[k] = d.x; ay[k] = d.y }
    const order = hilbertOrder(m, ax, ay, frame), b = Math.max(2, Math.min(block, m))
    const cost = new Float64Array(b * b), tos = new Int32Array(b)
    for (let pass = 0; pass < passes; pass++) {
      for (let s = pass % 2 ? -(b >> 1) : 0; s < m; s += b) {
        const lo = Math.max(0, s), hi = Math.min(m, s + b), n = hi - lo
        if (n < 2) continue
        for (let i = 0; i < n; i++) tos[i] = to[order[lo + i]]
        for (let i = 0; i < n; i++) { const f = from[order[lo + i]]; for (let j = 0; j < n; j++) cost[i * n + j] = c(f, tos[j]) }
        const col = assignExact(cost.subarray(0, n * n), n, n)
        for (let i = 0; i < n; i++) to[order[lo + i]] = tos[col[i]]
      }
    }
  }
  return { fromIndex: from, toIndex: to, exact: false }
}

/** Pair `from` with `to` by (near-)optimal transport and return the per-frame interpolator. */
export function transport(from: readonly TransportDot[], to: readonly TransportDot[], opts: TransportOptions = {}): Transport {
  const nA = from.length, nB = to.length, spares = opts.spares ?? 'split', ease = opts.ease ?? smooth
  const exactMax = Math.min(EXACT_CAP, Math.max(0, opts.exact ?? 200))
  const stagger = Math.max(0, Math.min(.9, opts.stagger ?? 0)), arc = opts.arc ?? 0, span = 1 - stagger
  const N = Math.max(nA, nB)
  let pairing: Pairing
  if (!nA || !nB) {
    // nothing to pair with: every dot grows in or fades out in place
    const fromIndex = new Int32Array(N), toIndex = new Int32Array(N)
    for (let k = 0; k < N; k++) { fromIndex[k] = nA ? k : -1; toIndex[k] = nB ? k : -1 }
    pairing = { fromIndex, toIndex, exact: true }
  } else {
    // split copies make the exact matrix up to nL × (nS · ⌈nL / nS⌉) wide: bound that, not just N
    const nS = Math.min(nA, nB), width = spares === 'split' ? nS * Math.ceil(N / nS) : N
    pairing = width <= exactMax ? pairExact(from, to, spares) : pairLarge(from, to, spares, Math.max(0, Math.round(opts.iterations ?? 32)), Math.max(0, Math.round(opts.passes ?? 2)), Math.max(2, Math.round(opts.block ?? 32)))
  }
  const { fromIndex, toIndex } = pairing
  // packed ends: ax ay ar bx by br cx cy (control point); a spare's missing end is its own place at r = 0
  const P = 8, ends = new Float64Array(N * P), starts = new Float64Array(N), dist = new Float64Array(N)
  let cost = 0, far = 0
  for (let k = 0; k < N; k++) {
    const a = fromIndex[k] >= 0 ? from[fromIndex[k]] : undefined, b = toIndex[k] >= 0 ? to[toIndex[k]] : undefined
    const A = a ?? b!, B = b ?? a!, o = k * P, dx = B.x - A.x, dy = B.y - A.y
    ends[o] = A.x; ends[o + 1] = A.y; ends[o + 2] = a ? a.r : 0
    ends[o + 3] = B.x; ends[o + 4] = B.y; ends[o + 5] = b ? b.r : 0
    ends[o + 6] = (A.x + B.x) / 2 - dy * arc; ends[o + 7] = (A.y + B.y) / 2 + dx * arc
    if (a && b) { const sq = dx * dx + dy * dy; cost += sq; dist[k] = Math.sqrt(sq); if (dist[k] > far) far = dist[k] } else dist[k] = -1
  }
  // farthest first; spares (no path) start half way through the spread
  for (let k = 0; k < N; k++) starts[k] = stagger * (dist[k] < 0 ? .5 : far > 0 ? 1 - dist[k] / far : 0)
  let own: Float64Array | undefined
  return {
    count: N, fromIndex, toIndex, cost, exact: pairing.exact,
    frame(t, out) {
      const buf = out ?? (own ??= new Float64Array(N * TRANSPORT_STRIDE))
      for (let k = 0; k < N; k++) {
        const raw = span > 0 ? (t - starts[k]) / span : t >= starts[k] ? 1 : 0
        const e = raw <= 0 ? 0 : raw >= 1 ? 1 : ease(raw), f = 1 - e, o = k * P, w = k * TRANSPORT_STRIDE
        buf[w] = f * f * ends[o] + 2 * f * e * ends[o + 6] + e * e * ends[o + 3]
        buf[w + 1] = f * f * ends[o + 1] + 2 * f * e * ends[o + 7] + e * e * ends[o + 4]
        buf[w + 2] = ends[o + 2] + (ends[o + 5] - ends[o + 2]) * e
      }
      return buf
    },
  }
}
