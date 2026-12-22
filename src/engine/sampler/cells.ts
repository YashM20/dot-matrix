/** Cell geometry the sampler shares (gridSampler.ts): cell centres in u / v, footprints, lattice factors and grids, and the cell windows fields are visited in. */
import type { DotStyle, Field, GridConfig, Layer } from '../types'
import { quantize } from './quantize'

export const safe = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
/** u/v for a cell centre — the same mapping every generator and layout helper relies on. */
export const cellU = (col: number, cols: number) => (cols === 1 ? 0.5 : col / (cols - 1))
/** One cell in u (or v) on an `n`-wide grid: the footprint a `Field.footprint` field is called with. */
export const step = (n: number) => 1 / Math.max(1, n - 1)
/** `f` as the sampler calls it: a `footprint` field gets the cell (du, dv) too; any other field is `f` itself, called with (u, v). */
export const withCell = (f: Field, du: number, dv: number): Field => (f.footprint ? (u, v) => f(u, v, du, dv) : f)

/** The value a dot is drawn with — quantized for UI styles. Visibility and cover decisions use this, not the raw value. */
export const shown = (value: number, style: DotStyle) => (style.quantizeSteps ? quantize(value, style.quantizeSteps) : value)
/**
 * `shown` taken apart for a per-cell loop over composite values (finite, in [0, 1]): `q = levelsOf(style)` once, then
 * `q ? Math.round(value * q) / q : value` per cell is `shown(value, style)` to the bit, with no call per cell (a
 * card's first frame runs these loops before the engine has optimized them, where each call costs, #794).
 */
export const levelsOf = (style: DotStyle) => {
  const s = style.quantizeSteps
  return s && Number.isFinite(s) && s >= 2 ? s - 1 : 0
}
/** A positive, finite lattice/size factor (bad input falls back to 1 instead of throwing or flipping radii). */
export const factor = (k: number | undefined) => (k !== undefined && Number.isFinite(k) && k > 0 ? k : 1)
/** A layer's lattice factors per axis: `lattice` (square cells) or `[kx, ky]` (rect cells, squares Q2). */
export const factors = (k: Layer['lattice']): [number, number] => (Array.isArray(k) ? [factor(k[0]), factor(k[1])] : [factor(k), factor(k)])
/** A bar / line axis ('x' / 'y'), or undefined ('both', unset). */
export const axisOf = (l: Layer) => (l.sizeAxis === 'both' ? undefined : l.sizeAxis)
/** The cell grid a lattice layer is sampled on (see `Layer.lattice`; `[kx, ky]` floors each axis on its own). */
export function latticeGrid(grid: GridConfig, lattice: number | [number, number], origin: [number, number] = [0, 0]): GridConfig {
  const [kx, ky] = factors(lattice)
  return { cols: Math.max(1, Math.floor((grid.cols - origin[0]) / kx)), rows: Math.max(1, Math.floor((grid.rows - origin[1]) / ky)) }
}
/** Inclusive cell window [c0, r0, c1, r1] a field is visited in: its `bounds` clipped to the grid, else the whole grid. */
export type Window = [number, number, number, number]
export const windowOf = (f: Field, cols: number, rows: number): Window => {
  const b = f.bounds
  return b ? [Math.max(0, Math.floor(b[0])), Math.max(0, Math.floor(b[1])), Math.min(cols - 1, Math.ceil(b[2])), Math.min(rows - 1, Math.ceil(b[3]))] : [0, 0, cols - 1, rows - 1]
}
/** The smallest window holding every layer's window (cells outside it stay 0 in the composite). */
export const unionWindow = (layers: Layer[], cols: number, rows: number): Window => {
  const w: Window = [cols, rows, -1, -1]
  for (const layer of layers) {
    const [c0, r0, c1, r1] = windowOf(layer.field, cols, rows)
    if (c0 > c1 || r0 > r1) continue
    w[0] = Math.min(w[0], c0); w[1] = Math.min(w[1], r0); w[2] = Math.max(w[2], c1); w[3] = Math.max(w[3], r1)
  }
  return w
}

/** Cell-centre u (or v) for every column of an `n`-wide grid, built once per width. */
const centreTables = new Map<number, Float64Array>()
export const centres = (n: number): Float64Array => {
  let t = centreTables.get(n)
  if (!t) { t = new Float64Array(n); for (let c = 0; c < n; c++) t[c] = cellU(c, n); centreTables.set(n, t) }
  return t
}
