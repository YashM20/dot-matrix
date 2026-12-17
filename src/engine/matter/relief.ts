import type { CellBounds, Field, GridConfig } from '../types'
import { createRaster, rasterize, rasterWindow, sample, tightBounds, type Raster, type SpaceId } from '../raster/raster'
import { blur } from '../raster/ops'
import type { HeightRaster } from '../light/height'
import { lightDir, type Light, type Vec3 } from '../light/shade'

/**
 * Relief (docs/living-matter/M-materials.md §3.1): height from any field, ambient occlusion of a height raster,
 * raking light and lattice-text masks. Everything here is a bake (cached per input identity) except `rake`,
 * which is per frame and allocation-light. Units are cells of the raster's grid on all three axes.
 */

export interface FieldHeightOptions {
  /** Height in cells at field value 1 (default 2). */
  scale?: number
  /** Gaussian pre-blur radius in cells before differentiating (default 0). Kills 1-cell noise that would alias into normals. */
  smooth?: number
  /** Coverage: `field` = value > 0 (default), `all` = the whole grid, or an explicit 0..1 raster. */
  mask?: 'field' | 'all' | Raster
  space?: SpaceId
}

const PER_SOURCE = 8
const fieldHeights = new WeakMap<object, Map<string, HeightRaster>>()
const rasterIds = new WeakMap<Raster, number>()
let nextRaster = 1
const idOf = (r: Raster) => { let id = rasterIds.get(r); if (!id) rasterIds.set(r, (id = nextRaster++)); return id }
/** LRU get-or-make on a per-identity map. */
function cached<K extends object, V>(store: WeakMap<K, Map<string, V>>, owner: K, key: string, make: () => V, cap = PER_SOURCE): V {
  let per = store.get(owner)
  const hit = per?.get(key)
  if (hit !== undefined) { per!.delete(key); per!.set(key, hit); return hit }
  const v = make()
  if (!per) store.set(owner, (per = new Map()))
  per.set(key, v)
  if (per.size > cap) per.delete(per.keys().next().value!)
  return v
}

/** Cells i … end of a row: coverage (mode 0 all, 1 field > 0, 2 the mask clamped to 0..1) and the scaled height under it. */
function coverRow(mode: number, M: Float32Array, S: Float32Array, O: Float32Array, K: Float32Array, scale: number, i: number, end: number): void {
  for (; i <= end; i++) {
    const cover = mode === 0 ? 1 : mode === 1 ? (M[i] > 0 ? 1 : 0) : Math.max(0, Math.min(1, M[i]))
    K[i] = cover
    if (cover > 0) O[i] = S[i] * scale * cover
  }
}

/**
 * Height without an SDF: `field` (0..1) evaluated per cell of `grid` and scaled to cells. Stone veins, weave
 * relief, rust and ripples become relief this way. Cached like `heightRaster` (per field identity → grid,
 * space and options; LRU of 8), so calling it from `layers()` costs a map lookup. Keep the field object stable.
 * A baked raster on `grid` itself can stand in for the field: its values are used as they are, with no second
 * rasterization (≡ passing `sample(raster)`, which returns the stored value at every cell centre).
 */
export function heightFromField(field: Field | Raster, grid: GridConfig, o: FieldHeightOptions = {}): HeightRaster {
  const scale = o.scale ?? 2, smooth = o.smooth ?? 0, space = o.space ?? 'card', m = o.mask ?? 'field'
  const maskId = typeof m === 'string' ? m : `r${idOf(m)}`
  return cached(fieldHeights, field, `${grid.cols}x${grid.rows}|${space}|${scale}|${smooth}|${maskId}`, () => {
    const raw = typeof field === 'function' ? rasterize(field, grid, space) : field.grid.cols === grid.cols && field.grid.rows === grid.rows && field.space === space ? field : rasterize(sample(field), grid, space)
    const n = grid.cols * grid.rows
    const src = smooth > 0 ? blur(raw, smooth) : raw
    const out: HeightRaster = { ...createRaster(grid, space), mask: new Float32Array(n) }
    // coverage can only be non-zero inside the field's (or the mask raster's) window: visit just that, row by row
    const mode = m === 'all' ? 0 : m === 'field' ? 1 : 2, cover = typeof m === 'string' ? raw.data : m.data
    const win: CellBounds = typeof m === 'string' ? (mode === 0 ? [0, 0, grid.cols - 1, grid.rows - 1] : rasterWindow(raw)) : rasterWindow(m)
    for (let r = win[1]; r <= win[3]; r++) coverRow(mode, cover, src.data, out.data, out.mask, scale, r * grid.cols + win[0], r * grid.cols + win[2])
    out.bounds = m === 'all' ? [0, 0, grid.cols - 1, grid.rows - 1] : tightBounds({ ...out, data: out.mask, bounds: win }) ?? [0, 0, -1, -1]
    return out
  })
}

export interface AOOptions {
  /** Reach in cells (default 3). */
  radius?: number
  /** Darkening at full occlusion, 0..1 (default .75). */
  strength?: number
  /** `blur` (default): one separable blur; `horizon`: 8-direction horizon march (sharper creases, about 4× cost). */
  mode?: 'blur' | 'horizon'
}

/**
 * `blur(r, radius)` (raster/ops.ts, gaussian) of `src` over `win`, bit for bit: the same kernel, the same scatter and
 * the same order of additions into each cell, but a tap that stays on the grid skips `reflect` (its modulo per tap
 * was most of an AO bake). Only the data is returned (the AO reads no bounds). Kept here, not in raster/ops.ts,
 * which ships in first load. Checked against `blur` in scripts/materials.ts.
 */
export function aoBlur(src: Float32Array, grid: GridConfig, win: CellBounds, radius: number): Float32Array {
  const b = blurStart(src, grid, win, radius)
  blurRows(b, 0, b.r1 - b.r0 + 1)
  blurRows(b, 1, b.r1 - b.r0 + 1)
  return b.dst
}
/** An `aoBlur` in progress: its kernel, the clamped window and the two passes' buffers (#781). */
interface BlurState { src: Float32Array; k: Float64Array; hk: number; cols: number; rows: number; c0: number; r0: number; c1: number; r1: number; xa: number; xb: number; tmp: Float32Array; dst: Float32Array }
function blurStart(src: Float32Array, grid: GridConfig, win: CellBounds, radius: number): BlurState {
  const { cols, rows } = grid, hk = radius > 0 ? Math.max(1, Math.ceil(radius)) : 0, k = new Float64Array(2 * hk + 1), s = radius / 2
  if (hk === 0) k[0] = 1
  else {
    let sum = 0
    for (let i = -hk; i <= hk; i++) sum += k[i + hk] = Math.exp(-(i * i) / (2 * s * s))
    for (let i = 0; i < k.length; i++) k[i] /= sum
  }
  const c0 = Math.max(0, win[0]), r0 = Math.max(0, win[1]), c1 = Math.min(cols - 1, win[2]), r1 = Math.min(rows - 1, win[3])
  // an empty window keeps r1 < r0, so both passes have no rows and the result stays all zero
  return { src, k, hk, cols, rows, c0, r0, c1: c0 > c1 ? c0 - 1 : c1, r1: c0 > c1 || r0 > r1 ? r0 - 1 : r1, xa: Math.max(0, c0 - hk), xb: Math.min(cols - 1, c1 + hk), tmp: new Float32Array(cols * rows), dst: new Float32Array(cols * rows) }
}
/** Rows `from` … `to` − 1 (counted from the window's top) of one pass: 0 the row scatter, 1 the column scatter. */
function blurRows(b: BlurState, pass: 0 | 1, to: number, from = 0): void {
  const { src, tmp, dst, k, hk, cols, rows, c0, c1, xa, xb } = b
  for (let y = b.r0 + from, end = b.r0 + to; y < end; y++) {
    if (pass === 0) blurRow(src, tmp, k, hk, y * cols, c0, c1, cols)
    else blurCol(tmp, dst, k, hk, y, xa, xb, cols, rows)
  }
}
/** ops.ts's mirror (half-sample symmetric, repeating), for the taps that leave the grid. */
function mirror(i: number, n: number): number {
  if (n === 1) return 0
  const p = 2 * n
  i = ((i % p) + p) % p
  return i < n ? i : p - 1 - i
}
function blurRow(src: Float32Array, tmp: Float32Array, k: Float64Array, hk: number, row: number, c0: number, c1: number, cols: number): void {
  for (let x = c0; x <= c1; x++) {
    const v = src[row + x]
    if (v === 0) continue
    if (x - hk >= 0 && x + hk < cols) for (let j = -hk, t = row + x - hk; j <= hk; j++, t++) tmp[t] += v * k[j + hk]
    else for (let j = -hk; j <= hk; j++) tmp[row + mirror(x + j, cols)] += v * k[j + hk]
  }
}
function blurCol(tmp: Float32Array, dst: Float32Array, k: Float64Array, hk: number, y: number, xa: number, xb: number, cols: number, rows: number): void {
  const inside = y - hk >= 0 && y + hk < rows
  for (let x = xa; x <= xb; x++) {
    const v = tmp[y * cols + x]
    if (v === 0) continue
    if (inside) for (let j = -hk, t = (y - hk) * cols + x; j <= hk; j++, t += cols) dst[t] += v * k[j + hk]
    else for (let j = -hk; j <= hk; j++) dst[mirror(y + j, rows) * cols + x] += v * k[j + hk]
  }
}

const aos = new WeakMap<HeightRaster, Map<string, Raster>>()
/** An AO bake in progress (`stepAmbientOcclusion`): the blur's two passes, then the occlusion, row by row. */
interface AOBake { out: Raster; win: CellBounds; R: number; s: number; horizon: boolean; blur: BlurState | null; phase: number; y: number }
const aoBakes = new WeakMap<HeightRaster, Map<string, AOBake>>()
const aoKey = (o: AOOptions) => `${o.mode ?? 'blur'}|${o.radius ?? 3}|${o.strength ?? .75}`
function aoStart(h: HeightRaster, o: AOOptions): AOBake {
  const R = o.radius ?? 3, s = o.strength ?? .75, horizon = o.mode === 'horizon', out = createRaster(h.grid, h.space), win = rasterWindow(h, Math.ceil(R))
  out.data.fill(1)
  return { out, win, R, s, horizon, blur: horizon ? null : blurStart(h.data, h.grid, win, R), phase: horizon ? 2 : 0, y: 0 }
}
/** Row r of the occlusion over columns c0 … c1, from the blurred heights `B` (`blur` mode) or by the horizon march. */
function aoRow(h: HeightRaster, p: AOBake, r: number, c0 = p.win[0], c1 = p.win[2]): void {
  const { cols, rows } = h.grid, A = p.out.data, H = h.data, R = p.R, s = p.s
  if (p.blur) {
    const B = p.blur.dst, k = 1 / (.5 * R)
    for (let c = c0; c <= c1; c++) {
      const i = r * cols + c, occ = (B[i] - H[i]) * k
      if (occ > 0) A[i] = 1 - s * (occ < 1 ? occ : 1)
    }
    return
  }
  const step = R / 4
  for (let c = c0; c <= c1; c++) {
    const i = r * cols + c, h0 = H[i]
    let sum = 0
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, dx = Math.cos(a), dy = Math.sin(a)
      let best = 0
      for (let j = 1; j <= 4; j++) {
        const d = j * step, x = Math.round(c + dx * d), y = Math.round(r + dy * d)
        const q = H[(y < 0 ? 0 : y >= rows ? rows - 1 : y) * cols + (x < 0 ? 0 : x >= cols ? cols - 1 : x)], dh = q - h0
        if (dh > 0) { const sinH = dh / Math.sqrt(d * d + dh * dh); if (sinH > best) best = sinH }
      }
      sum += best
    }
    if (sum > 0) A[i] = 1 - s * (sum / 8)
  }
}
/** Advance a bake by up to `rows` rows across its passes; true while rows remain. */
function aoAdvance(h: HeightRaster, p: AOBake, rows: number): boolean {
  while (rows > 0 && p.phase < 3) {
    const total = p.phase < 2 ? p.blur!.r1 - p.blur!.r0 + 1 : p.win[3] - p.win[1] + 1, to = Math.min(total, p.y + rows)
    if (p.phase < 2) blurRows(p.blur!, p.phase as 0 | 1, to, p.y)
    else for (let r = p.win[1] + p.y; r < p.win[1] + to; r++) aoRow(h, p, r)
    rows -= to - p.y; p.y = to
    if (p.y >= total) { p.phase++; p.y = 0 }
  }
  return p.phase < 3
}
/**
 * Ambient occlusion of a height raster: 1 on open surfaces, down to 1 − strength in pits, grooves and at the
 * foot of walls. Cached per height raster and options. Bake-time only (2–4 ms at 144²). The result covers the
 * whole grid (1 outside the reach of the relief), so it has no `bounds`. A bake started by `stepAmbientOcclusion`
 * is finished from where it stopped.
 */
export function ambientOcclusion(h: HeightRaster, o: AOOptions = {}): Raster {
  return cached(aos, h, aoKey(o), () => {
    const p = aoBakes.get(h)?.get(aoKey(o)) ?? aoStart(h, o)
    aoAdvance(h, p, Infinity)
    aoBakes.get(h)?.delete(aoKey(o))
    return p.out
  })
}
/**
 * `ambientOcclusion` in slices (#781): advance its bake by up to `rows` rows (the blur's two passes and the occlusion
 * each count their rows) and return true while rows remain. The finished raster lands in `ambientOcclusion`'s cache,
 * bit for bit the one-shot result (scripts/verify/workshop-first-draw.ts), so a warm-up can spread the bake over tasks.
 */
export function stepAmbientOcclusion(h: HeightRaster, o: AOOptions = {}, rows = 16): boolean {
  const key = aoKey(o)
  if (aos.get(h)?.has(key)) return false
  let per = aoBakes.get(h), p = per?.get(key)
  if (!p) { p = aoStart(h, o); if (!per) aoBakes.set(h, (per = new Map())); per.set(key, p) }
  if (aoAdvance(h, p, rows)) return true
  ambientOcclusion(h, o)
  return false
}

/**
 * `ambientOcclusion(h, o)` on the cells in `cells` only (#707), bit for bit: the blur's taps over the rows and columns
 * those cells reach, added in the same order, then the same occlusion. For a frame that reads a few cells of a relief
 * before its whole bake is done. Returns a grid-sized raster that is right inside `cells` (1 elsewhere); not cached.
 */
export function ambientOcclusionIn(h: HeightRaster, o: AOOptions, cells: CellBounds): Raster {
  const p = aoStart(h, o), { win } = p, { cols } = h.grid
  const x0 = Math.max(win[0], cells[0]), y0 = Math.max(win[1], cells[1]), x1 = Math.min(win[2], cells[2]), y1 = Math.min(win[3], cells[3])
  if (x0 > x1 || y0 > y1) return p.out
  if (p.blur) {
    // a target cell sums taps from sources within 2 × reach (a mirrored tap at the grid's edge reaches that far)
    const b = p.blur, m = 2 * b.hk + 1, ya = Math.max(b.r0, y0 - m), yb = Math.min(b.r1, y1 + m)
    const sa = Math.max(b.c0, x0 - m), sb = Math.min(b.c1, x1 + m), ta = Math.max(b.xa, x0), tb = Math.min(b.xb, x1)
    for (let y = ya; y <= yb; y++) blurRow(b.src, b.tmp, b.k, b.hk, y * cols, sa, sb, cols)
    for (let y = ya; y <= yb; y++) blurCol(b.tmp, b.dst, b.k, b.hk, y, ta, tb, cols, h.grid.rows)
  }
  for (let r = y0; r <= y1; r++) aoRow(h, p, r, x0, x1)
  return p.out
}

/** `f` darkened by an AO raster on the same grid: f · ao, keeping `f.bounds`. */
export function occluded(f: Field, ao: Raster): Field {
  const a = sample(ao), g: Field = (u, v) => { const x = f(u, v); return x === 0 ? 0 : x * a(u, v) }
  g.bounds = f.bounds
  return g
}

const DEG = Math.PI / 180
/**
 * The same light with its elevation clamped into [lo, hi] radians (raking light for engraving; defaults 8° and
 * 18°, `{material.rakeElevation}`); the azimuth is kept. Point lights (the torch) pass through unchanged.
 */
export function rake(light: Light, hi = 18 * DEG, lo = 8 * DEG): Light {
  if (!Array.isArray(light)) return light
  const L = light as Vec3, h = Math.sqrt(L[0] * L[0] + L[1] * L[1]), az = h > 1e-9 ? Math.atan2(L[0], -L[1]) : 0
  const el = Math.atan2(L[2], h)
  return lightDir(az, el < lo ? lo : el > hi ? hi : el)
}

/**
 * A lattice field (a `T.big` / `T.text` result on lattice k) as a 0/1 mask raster on `grid` (any grid whose cells are
 * card cells, usually the card's own): every lattice dot lit ≥ `at` fills the k×k card cells whose centres fall in it.
 * The lattice dot of card cell c is ⌊(c + ½ − origin) / k⌋ (the sampler's lattice placement).
 */
export function cardMask(lf: { field: Field; lattice?: number | [number, number]; origin?: [number, number] }, grid: GridConfig, at = .5): Raster {
  // (square lattices; a rect lattice, squares Q2, reads its x factor)
  const k = typeof lf.lattice === 'object' ? lf.lattice[0] : lf.lattice ?? 1, [ox, oy] = lf.origin ?? [0, 0], { cols, rows } = grid
  const lc = Math.max(1, Math.floor((cols - ox) / k)), lr = Math.max(1, Math.floor((rows - oy) / k))
  const lit = new Uint8Array(lc * lr), b = lf.field.bounds
  // a bounded field (text, sprites) is 0 outside its bounds: evaluate, and fill, only the lattice window it can light
  const i0 = b ? Math.max(0, Math.floor(b[0])) : 0, j0 = b ? Math.max(0, Math.floor(b[1])) : 0
  const i1 = b ? Math.min(lc - 1, Math.ceil(b[2])) : lc - 1, j1 = b ? Math.min(lr - 1, Math.ceil(b[3])) : lr - 1
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lit[j * lc + i] = lf.field(lc === 1 ? .5 : i / (lc - 1), lr === 1 ? .5 : j / (lr - 1)) >= at ? 1 : 0
  const out = createRaster(grid)
  const win: CellBounds = [Math.max(0, Math.floor(i0 * k + ox - .5)), Math.max(0, Math.floor(j0 * k + oy - .5)), Math.min(cols - 1, Math.ceil((i1 + 1) * k + ox)), Math.min(rows - 1, Math.ceil((j1 + 1) * k + oy))]
  if (i0 <= i1 && j0 <= j1) for (let r = win[1]; r <= win[3]; r++) {
    const j = Math.floor((r + .5 - oy) / k)
    if (j < 0 || j >= lr) continue
    for (let c = win[0]; c <= win[2]; c++) {
      const i = Math.floor((c + .5 - ox) / k)
      if (i >= 0 && i < lc && lit[j * lc + i]) out.data[r * cols + c] = 1
    }
  }
  out.bounds = (i0 <= i1 && j0 <= j1 ? tightBounds({ ...out, bounds: win }) : undefined) ?? [0, 0, -1, -1]
  return out
}

/** Row y of `insetDistance`: each lit cell's squared distance to the nearest unlit cell centre within the cap. */
function insetRow(D: Float32Array, O: Float32Array, cols: number, rows: number, y: number, at: number, k: number, c2: number): void {
  for (let x = 0, i = y * cols; x < cols; x++, i++) {
    if (!(D[i] >= at)) continue
    let best = c2
    for (let dy = -k; dy <= k; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= rows) continue
      for (let dx = -k, j = yy * cols + x - k; dx <= k; dx++, j++) {
        const xx = x + dx
        if (xx < 0 || xx >= cols || D[j] >= at) continue
        const d2 = dx * dx + dy * dy
        if (d2 < best) best = d2
      }
    }
    O[i] = .5 - Math.sqrt(best)
  }
}
/**
 * The inside half of `distanceRaster` (raster/ops.ts), banded: a lit cell (value ≥ `at`) gets .5 − its distance to the
 * nearest unlit cell centre, capped at `cap` cells; every unlit cell gets 1 (outside: no coverage, no height). For a
 * height profile that saturates within `cap − .5` cells (an engraving's wall), `heightRaster` of this ≡ `heightRaster`
 * of `distanceRaster`, bit for bit, at a fraction of the cost: a (2·cap + 1)² search per lit cell instead of two
 * full-grid distance transforms. Lazy (matter only): `raster/ops.ts` ships in first load.
 */
export function insetDistance(r: Raster, cap = 3, at = .5): Raster {
  const { cols, rows } = r.grid, out = createRaster(r.grid, r.space), k = Math.ceil(cap)
  out.data.fill(1)
  for (let y = 0; y < rows; y++) insetRow(r.data, out.data, cols, rows, y, at, k, cap * cap)
  return out
}
