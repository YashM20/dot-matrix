/**
 * LEVELS · what the HIVE screens share beyond `./levels-kit.ts`: the board's layout, fields written in card cells or on a
 * coarser lattice, and sprites on a lattice. Only the levels board's own modules import it, so it stays in that chunk.
 */
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { Field } from '../../engine/types'
import { TILE, layoutFor, type LatticeField } from '../types'

export const T = layoutFor(TILE)
export type Pt = [number, number]
export type V3 = [number, number, number]
export const N = TILE.cols - 1
export const frac = (x: number) => x - Math.floor(x)

/** A field written in card cells (x,y ∈ 0..143). */
export const cells = (f: (x: number, y: number) => number): Field => (u, v) => f(u * N, v * N)
/** A field on a coarser lattice written in lattice cells (c,r), anchored at card cell (ox,oy). */
export const onLattice = (k: number, ox: number, oy: number, f: (c: number, r: number) => number): LatticeField => {
  const g = latticeGrid(TILE, k, [ox, oy])
  return { field: (u, v) => f(Math.round(u * (g.cols - 1)), Math.round(v * (g.rows - 1))), lattice: k, origin: [ox, oy] }
}
export const sprite = (rows: string[], k: number, x: number, y: number): LatticeField => { const g = T.lattice(k, x, y); return g.at(g.sprite(rows, 0, 0)) }
