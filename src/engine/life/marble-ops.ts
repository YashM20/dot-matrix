/**
 * The marbling operations of the suminagashi scene (src/engine/life/marble.ts): the pristine operation list, the
 * backwards walk that finds a point's tone, and the op-major bake of that walk over every basin cell.
 */
import { dcos, dsin, rngFor, TAU } from '../noise/dmath'
import { T_ACTIVE, T_MID, T_VALUE } from './glyphTiles'
import type { Marble } from './marble'

// ── operations ──────────────────────────────────────────────────────────────────────────────────────
export const OP_DROP = 0, OP_TINE = 1, OP_VORTEX = 2
/** One operation: [kind, a0 … a5]. DROP: cx, cy, r, tone (−1 = a water drop). TINE: bx, by, mx, my, α, λ. VORTEX: cx, cy, α, λ. */
export const OP_STRIDE = 7
/** Smallest ring a station lays down, cells (the material rule: periods ≥ 2 cells, so a ring never aliases). */
export const RING_MIN = 2.5

/**
 * The pristine operation list for `seed`: 4 or 5 ink stations of alternating sumi / grey / water drops (rings
 * RING_MIN–4.5 cells thick, laid from the newest drop outwards so every ring starts at least RING_MIN wide), two
 * rakes of parallel tines, one vortex, and last the beni drop with a water core: the red ring, the newest ink.
 */
export function marbleOps(seed: number, sdf: (x: number, y: number) => number): Float64Array {
  const rnd = rngFor(seed, 0x5a11)
  const ops: number[] = []
  const push = (...a: number[]) => { ops.push(...a); for (let i = a.length; i < OP_STRIDE; i++) ops.push(0) }
  const centres: [number, number][] = []
  const stations = 3 + (rnd() < .5 ? 1 : 0)
  for (let s = 0, tries = 0; s < stations && tries < 400; tries++) {
    const x = 18 + rnd() * 108, y = 24 + rnd() * 106
    if (sdf(x, y) > -14) continue
    if (centres.some(([cx, cy]) => (cx - x) * (cx - x) + (cy - y) * (cy - y) < 40 * 40)) continue
    centres.push([x, y]); s++
  }
  const TONES = [T_VALUE, -1, T_MID, -1]
  for (const [cx, cy] of centres) {
    const rings = 9 + Math.floor(rnd() * 5), radii: number[] = []
    let S = 0
    // newest (innermost) first: ring i spans [√S, √S + th]
    for (let i = 0; i < rings; i++) {
      const th = i === 0 ? 3 + rnd() * 2.5 : RING_MIN + rnd() * 1.5
      const outer = Math.sqrt(S) + th
      radii.push(Math.sqrt(outer * outer - S)); S = outer * outer
    }
    const t0 = Math.floor(rnd() * 4)
    for (let i = rings - 1; i >= 0; i--) push(OP_DROP, cx, cy, radii[i], TONES[(t0 + rings - 1 - i) % 4])
  }
  // two rakes (3 parallel tines each), roughly across each other
  for (let k = 0; k < 2; k++) {
    const a = (k ? TAU / 4 : 0) + (rnd() - .5) * .5, mx = dcos(a), my = dsin(a), nx = -my, ny = mx
    const sharp = 7 + rnd() * 4, shift = (9 + rnd() * 5) * (rnd() < .5 ? -1 : 1), off = (rnd() - .5) * 16
    for (let j = -2; j <= 2; j++) push(OP_TINE, 72 + nx * (j * 26 + off), 77 + ny * (j * 26 + off), mx, my, shift * (j & 1 ? -.8 : 1), sharp)
  }
  // two breaths across the water (the blown swirl of suminagashi), turning opposite ways
  for (let k = 0; k < 2; k++) {
    const vc = centres[(k + Math.floor(rnd() * centres.length)) % Math.max(1, centres.length)] ?? [72, 77]
    push(OP_VORTEX, vc[0] + (rnd() - .5) * 20, vc[1] + (rnd() - .5) * 20, (10 + rnd() * 6) * (k ? -1 : 1), 12)
  }
  // the beni: a red drop, then a water drop inside it (a ring), away from the stations' centres
  let bx = 72, by = 77
  for (let tries = 0; tries < 200; tries++) {
    const x = 26 + rnd() * 92, y = 32 + rnd() * 90
    if (sdf(x, y) > -20 || centres.some(([cx, cy]) => (cx - x) * (cx - x) + (cy - y) * (cy - y) < 18 * 18)) continue
    bx = x; by = y; break
  }
  push(OP_DROP, bx, by, 8, T_ACTIVE)
  push(OP_DROP, bx, by, 5.5, -1)
  return Float64Array.from(ops)
}

/** Walk `ops` (first `n` of them) backwards from (x, y): the tone of the first drop that holds the point, else −1. */
export function marbleToneAt(ops: Float64Array, x: number, y: number, n = ops.length / OP_STRIDE): number {
  for (let k = n - 1; k >= 0; k--) {
    const o = k * OP_STRIDE, kind = ops[o]
    if (kind === OP_DROP) {
      const cx = ops[o + 1], cy = ops[o + 2], r = ops[o + 3], dx = x - cx, dy = y - cy, q = dx * dx + dy * dy, r2 = r * r
      if (q < r2) return ops[o + 4]
      const f = Math.sqrt(1 - r2 / q)
      x = cx + dx * f; y = cy + dy * f
    } else if (kind === OP_TINE) {
      const mx = ops[o + 3], my = ops[o + 4], a = ops[o + 5], l = ops[o + 6]
      let d = (x - ops[o + 1]) * -my + (y - ops[o + 2]) * mx
      if (d < 0) d = -d
      const s = a * l / (d + l)
      x -= s * mx; y -= s * my
    } else {
      const cx = ops[o + 1], cy = ops[o + 2], dx = x - cx, dy = y - cy, d = Math.sqrt(dx * dx + dy * dy), th = -ops[o + 3] / (d + ops[o + 4])
      const c = dcos(th), s = dsin(th)
      x = cx + dx * c - dy * s; y = cy + dx * s + dy * c
    }
  }
  return -1
}

/** Incremental `marbleBake` runner: processes `budget` ops per call so a browser mount can yield between slices. */
export function createMarbleBaker(m: Marble): (budget: number) => boolean {
  const { ops, spec: { card, sdf } } = m, W = card.cols, out = new Int8Array(W * card.rows).fill(-1), idx: number[] = []
  for (let y = 0; y < card.rows; y++) for (let x = 0; x < W; x++) if (sdf(x, y) < 0) idx.push(y * W + x)
  const N = idx.length, X = new Float64Array(N), Y = new Float64Array(N), live = new Int32Array(N)
  for (let c = 0; c < N; c++) { X[c] = idx[c] % W; Y[c] = (idx[c] / W) | 0; live[c] = c }
  let n = N, k = ops.length / OP_STRIDE - 1
  return (budget: number): boolean => {
    if (m.bake) return false
    let left = Math.max(1, budget)
    for (; k >= 0 && n > 0 && left > 0; k--, left--) {
      const o = k * OP_STRIDE, kind = ops[o]
      if (kind === OP_DROP) {
        const cx = ops[o + 1], cy = ops[o + 2], r2 = ops[o + 3] * ops[o + 3], tone = ops[o + 4]
        let mv = 0
        for (let q = 0; q < n; q++) {
          const c = live[q], dx = X[c] - cx, dy = Y[c] - cy, d2 = dx * dx + dy * dy
          if (d2 < r2) { out[idx[c]] = tone; continue }
          const f = Math.sqrt(1 - r2 / d2)
          X[c] = cx + dx * f; Y[c] = cy + dy * f; live[mv++] = c
        }
        n = mv
      } else if (kind === OP_TINE) {
        const bx = ops[o + 1], by = ops[o + 2], mx = ops[o + 3], my = ops[o + 4], l = ops[o + 6], al = ops[o + 5] * l
        for (let q = 0; q < n; q++) {
          const c = live[q]
          let d = (X[c] - bx) * -my + (Y[c] - by) * mx
          if (d < 0) d = -d
          const sh = al / (d + l)
          X[c] -= sh * mx; Y[c] -= sh * my
        }
      } else {
        const cx = ops[o + 1], cy = ops[o + 2], a = ops[o + 3], l = ops[o + 4]
        for (let q = 0; q < n; q++) {
          const c = live[q], dx = X[c] - cx, dy = Y[c] - cy, th = -a / (Math.sqrt(dx * dx + dy * dy) + l), cs = dcos(th), sn = dsin(th)
          X[c] = cx + dx * cs - dy * sn; Y[c] = cy + dx * sn + dy * cs
        }
      }
    }
    if (k < 0 || n === 0) { m.bake = out; return false }
    return true
  }
}

/**
 * The pristine pattern as a tone per card cell (−1 = clear water or outside the basin). Cell (c, r) is sampled at its
 * centre (c, r). Op-major (each operation sweeps every undecided cell, newest first): tight monomorphic loops, much
 * faster than walking the list per cell; it is the same walk, so it equals `marbleToneAt` cell for cell (checked).
 */
export function marbleBake(ops: Float64Array, card: { cols: number; rows: number }, sdf: (x: number, y: number) => number): Int8Array {
  const W = card.cols, out = new Int8Array(W * card.rows).fill(-1), idx: number[] = []
  for (let y = 0; y < card.rows; y++) for (let x = 0; x < W; x++) if (sdf(x, y) < 0) idx.push(y * W + x)
  const N = idx.length, X = new Float64Array(N), Y = new Float64Array(N), live = new Int32Array(N)
  for (let c = 0; c < N; c++) { X[c] = idx[c] % W; Y[c] = (idx[c] / W) | 0; live[c] = c }
  let n = N
  for (let k = ops.length / OP_STRIDE - 1; k >= 0 && n > 0; k--) {
    const o = k * OP_STRIDE, kind = ops[o]
    if (kind === OP_DROP) {
      const cx = ops[o + 1], cy = ops[o + 2], r2 = ops[o + 3] * ops[o + 3], tone = ops[o + 4]
      let m = 0
      for (let q = 0; q < n; q++) {
        const c = live[q], dx = X[c] - cx, dy = Y[c] - cy, d2 = dx * dx + dy * dy
        if (d2 < r2) { out[idx[c]] = tone; continue }
        const f = Math.sqrt(1 - r2 / d2)
        X[c] = cx + dx * f; Y[c] = cy + dy * f; live[m++] = c
      }
      n = m
    } else if (kind === OP_TINE) {
      const bx = ops[o + 1], by = ops[o + 2], mx = ops[o + 3], my = ops[o + 4], l = ops[o + 6], al = ops[o + 5] * l
      for (let q = 0; q < n; q++) {
        const c = live[q]
        let d = (X[c] - bx) * -my + (Y[c] - by) * mx
        if (d < 0) d = -d
        const sh = al / (d + l)
        X[c] -= sh * mx; Y[c] -= sh * my
      }
    } else {
      const cx = ops[o + 1], cy = ops[o + 2], a = ops[o + 3], l = ops[o + 4]
      for (let q = 0; q < n; q++) {
        const c = live[q], dx = X[c] - cx, dy = Y[c] - cy, th = -a / (Math.sqrt(dx * dx + dy * dy) + l), cs = dcos(th), sn = dsin(th)
        X[c] = cx + dx * cs - dy * sn; Y[c] = cy + dx * sn + dy * cs
      }
    }
  }
  return out
}
