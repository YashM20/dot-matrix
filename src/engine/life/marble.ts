/**
 * Suminagashi: closed-form marbling (docs/living-matter/X-advanced.md #1; S. Lu, A. Jaffer et al., "Mathematical
 * Marbling", IEEE CG&A 32(6), 2012). Every ink drop and every comb stroke is a homeomorphism of the plane, so there is
 * no fluid solver and no blur: a point's tone is found by walking the operation list backwards from it until a drop
 * contains it.
 *
 * - **Drop** at c, radius r: p' = c + (p − c)·√(1 + r²/|p − c|²); backwards p = c + (p' − c)·√(1 − r²/|p' − c|²).
 * - **Tine** through b along unit m (normal n), shift α, sharpness λ: p' = p + (αλ/(d + λ))·m with d = |(p − b)·n|.
 * - **Vortex** around c: a rotation by α/(d + λ) (d = |p − c|), so the arc shift stays under α.
 * - **Koi tines** (the hero): each fish's recent path, cut into segments, is a short curved comb stroke; a segment
 *   drags the ink within 3λ of it (a smooth compact bump, λ = the body width) along the swim direction, by an amount
 *   that fades with the segment's age, so the water closes slowly behind a fish.
 *
 * The pristine pattern (`marbleOps`, 40–60 operations seeded by the day) is baked once into a tone per card cell, at
 * mount (`marbleBake`); a frame then walks only the live operations (koi segments, the visitor's drops and finger
 * strokes, newest first, each visiting the cells of its own box) and looks the rest up in the bake. The koi swim on
 * closed curves with integer harmonics, so the card is a pure function of t with period `period`; taps and strokes
 * live in a small physics `World` that heals back (its pristine state is all zeros, so a heal shrinks the visitor's
 * drops back into the water). Only `+ × √` and dmath trig: bit-identical across engines (the F0.9 lint covers it).
 */
import { rngFor, TAU } from '../noise/dmath'
import { createWorld, type World } from '../physics/world'
import type { BodySpec } from './body'
import { createChain, type Chain } from './chain'
import type { TileGrid } from './glyphTiles'
import { pressInit } from './loop'
import { D0, DROP_F, M_DROPS, M_STROKE, MARBLE_DT, MARBLE_SIZE, marbleStep, P0, S0, STROKE_F } from './marble-ink'
import { U_MEAN, type KoiPath } from './marble-koi'
import { marbleOps } from './marble-ops'

// The scene's parts, one module each: the marbling operations and their bake, the koi paths, the visitor's ink, and
// the frame draw. Their public names are re-exported here, so `life/marble` (and the life barrel) export what they did.
export { createMarbleBaker, marbleBake, marbleOps, marbleToneAt, OP_DROP, OP_STRIDE, OP_TINE, OP_VORTEX, RING_MIN } from './marble-ops'
export { DROP_F, M_DROPS, M_STROKE, MARBLE_DT, MARBLE_SIZE, marbleDrops, marbleStrokes, STROKE_F } from './marble-ink'
export { koiPathAt } from './marble-koi'
export { drawMarble, FINGER_DRAG, KOI_DRAG, SEG_DT, TAU_TINE } from './marble-draw'

export interface MarbleKoi { length: number }
export interface MarbleSpec {
  seed: number; tiles: TileGrid; card: { cols: number; rows: number }
  /** Basin SDF in card cells (< 0 = water). */
  sdf: (x: number, y: number) => number
  koi: MarbleKoi[]
  /** Loop period, seconds (the koi paths close on it). */
  period: number
}

// ── the scene ───────────────────────────────────────────────────────────────────────────────────────
export interface Marble {
  spec: MarbleSpec; world: World; ops: Float64Array
  /** Baked once (lazily, at the first frame). */
  bake: Int8Array | null
  paths: KoiPath[]; chains: Chain[]; spines: Float32Array[]; bodies: BodySpec[]
  /** Tile cells inside the basin: card index per cell, and their centres. */
  cells: Int32Array; cx: Float32Array; cy: Float32Array
  /** Card cell → index into `cells` (−1 = not a basin tile cell). */
  lut: Int32Array
  /** Cells on the basin's rim (drawn faint). */
  rim: Int32Array
}

export function createMarble(spec: MarbleSpec): Marble {
  const rnd = rngFor(spec.seed, 0x6b01)
  const paths: KoiPath[] = spec.koi.map((k, i) => {
    const sx = 1 - .06 * i, sy = 1 - .08 * i
    return {
      ax: [36 * sx, 9 + rnd() * 4, 3 + rnd() * 3], ay: [33 * sy, 8 + rnd() * 4, 3 + rnd() * 3],
      px: [rnd() * TAU, rnd() * TAU, rnd() * TAU], py: [rnd() * TAU, rnd() * TAU, rnd() * TAU],
      dir: i % 2 ? -1 : 1, surge: rnd() * TAU,
      nb: Math.max(1, Math.round(1.5 * U_MEAN * spec.period / k.length)),
    }
  })
  const chains = spec.koi.map(k => createChain(20, k.length / 19, .11, 0))
  const spines = spec.koi.map(() => new Float32Array(40))
  const bodies: BodySpec[] = spec.koi.map(k => ({ length: k.length, halfWidth: .13, fins: true, tail: true }))
  const { cols, rows, pitch, ox, oy } = spec.tiles, W = spec.card.cols, H = spec.card.rows
  const lut = new Int32Array(W * H).fill(-1), list: number[] = [], rim: number[] = []
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const x = ox + tx * pitch + i, y = oy + ty * pitch + j
    if (x >= W || y >= H) continue
    const d = spec.sdf(x, y)
    if (d < 0) { lut[y * W + x] = list.length; list.push(y * W + x) } else if (d < 1.6) rim.push(y * W + x)
  }
  const cells = Int32Array.from(list)
  const m: Marble = {
    spec, ops: marbleOps(spec.seed, spec.sdf), bake: null, paths, chains, spines, bodies,
    cells, cx: Float32Array.from(list, i => i % W), cy: Float32Array.from(list, i => (i / W) | 0), lut, rim: Int32Array.from(rim),
    world: createWorld({
      size: MARBLE_SIZE, dt: MARBLE_DT, lead: 0, period: spec.period, every: 360, maxCheckpoints: 8,
      idle: 6, heal: 4,
      init: s => { s.fill(0); pressInit(s, P0) },
      step: (s, _n, input) => marbleStep(s, input),
      blend: (a, b, k) => {
        // a heal shrinks the visitor's ink back into the water: only the radii and the stroke weights move;
        // positions stay put (a lerp toward 0 would slide them to the corner) until the last step lands on b
        if (k >= 1) { a.set(b); return }
        for (let d = 0; d < M_DROPS; d++) { const o = D0 + d * DROP_F; a[o + 2] += (b[o + 2] - a[o + 2]) * k; a[o + 3] += (b[o + 3] - a[o + 3]) * k; a[o + 4] += (b[o + 4] - a[o + 4]) * k }
        for (let q = 0; q < M_STROKE; q++) { const o = S0 + q * STROKE_F + 3; a[o] += (b[o] - a[o]) * k }
      },
    }),
  }
  return m
}
