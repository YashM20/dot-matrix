/**
 * On-canvas handles of a card spec layer (#33), React-free so `scripts/editor/handles.ts` tests it in Node: the
 * shape parameters of a generator (rect and box corners, rule ends, disc and ring centre and radius, line points,
 * icon and CJK size) and the window of a raster (its four corners crop or widen what it shows). Every drag lands
 * on whole cells of the layer's own grid (its lattice and origin), and every result is a plain spec edit the canvas
 * still draws through Field → Sampler → Renderer.
 */
import { factors, latticeGrid } from '../../engine/sampler/gridSampler'
import { decodeSamples, encodeSamples, fromBase64, toBase64 } from '../../spec/codec'
import type { GeneratorLayerSpec, Json, RasterLayerSpec, Window } from '../../spec/types'
import type { SpecLayer, StudioLayer } from '../studio/doc'
import { pitchOf, type EditorFrame } from './doc'

const TAU = Math.PI * 2
/** A spec handle: its id (`c` centre, `r` radius, `end`, a corner `nw`…`se`, `p0`… a line point) and where it sits, frame px. */
export interface SpecSpot { id: string; x: number; y: number }
export type GenLayer = SpecLayer & { spec: GeneratorLayerSpec }
export type RasterLayer = SpecLayer & { spec: RasterLayerSpec }
const CORNERS = ['nw', 'ne', 'sw', 'se'] as const

/** The layer grid's place on the card: card cells per layer cell (`kx`, `ky`) and the origin. */
function placeOf(s: { lattice?: number | [number, number]; origin?: [number, number] }) {
  const [kx, ky] = factors(s.lattice ?? 1)
  return { kx, ky, ox: s.origin?.[0] ?? 0, oy: s.origin?.[1] ?? 0 }
}
type Place = ReturnType<typeof placeOf>
/** Frame px of layer cell `c`, `r`: its centre (`edge` false) or its top-left corner (`edge` true). */
const px = (P: Place, p: number, c: number, r: number, edge = false) => ({ x: (P.ox + (c + (edge ? 0 : .5)) * P.kx) * p, y: (P.oy + (r + (edge ? 0 : .5)) * P.ky) * p })
/** The layer cell under frame px `x`, `y` (whole cells), or the nearest cell edge (`edge`). */
const cellAt = (P: Place, p: number, x: number, y: number, edge = false) => ({
  c: Math.round((x / p - P.ox) / P.kx - (edge ? 0 : .5)), r: Math.round((y / p - P.oy) / P.ky - (edge ? 0 : .5)),
})

const num = (j: Json | undefined): j is number => typeof j === 'number' && Number.isFinite(j)
const nums = (ps: Json[], k: number) => ps.slice(0, k).every(num)
const ringOpt = (ps: Json[], key: 'start' | 'sweep', d: number) => { const o = ps[3]; return o && typeof o === 'object' && !Array.isArray(o) && num(o[key]) ? o[key] : d }

// ── generators ────────────────────────────────────────────────────────────────
export const isGenerator = (l?: StudioLayer): l is GenLayer => l?.kind === 'spec' && l.spec.kind === 'generator'
export const isRaster = (l?: StudioLayer): l is RasterLayer => l?.kind === 'spec' && l.spec.kind === 'raster'

/**
 * The handles of a generator layer, frame px. rect / box: four corners of its cells; hrule / vrule: the last dot;
 * disc: centre and radius; ring: centre and radius (halfway along its sweep); line: each point; icon / cjk: the
 * bottom-right corner (size). dot, sprite, bars and cbars have none (the layer drag moves them).
 */
export function generatorHandles(f: EditorFrame, s: GeneratorLayerSpec): SpecSpot[] {
  const p = pitchOf(f.card), P = placeOf(s), q = s.params, at = (id: string, c: number, r: number, edge = false) => ({ id, ...px(P, p, c, r, edge) })
  switch (s.name) {
    case 'rect': case 'box': {
      if (!nums(q, 4)) return []
      const [c, r, w, h] = q as number[]
      return [at('nw', c, r, true), at('ne', c + w, r, true), at('sw', c, r + h, true), at('se', c + w, r + h, true)]
    }
    case 'hrule': return nums(q, 3) ? [at('end', (q[0] as number) + (q[2] as number) - 1, q[1] as number)] : []
    case 'vrule': return nums(q, 3) ? [at('end', q[0] as number, (q[1] as number) + (q[2] as number) - 1)] : []
    case 'disc': return nums(q, 3) ? [at('c', q[0] as number, q[1] as number), at('r', (q[0] as number) + (q[2] as number), q[1] as number)] : []
    case 'ring': {
      if (!nums(q, 3)) return []
      const [cx, cy, rr] = q as number[], start = ringOpt(q, 'start', 0), sweep = ringOpt(q, 'sweep', TAU), a = start + Math.min(sweep, TAU) / 2
      return [at('c', cx, cy), { id: 'r', x: (P.ox + (cx + rr * Math.sin(a) + .5) * P.kx) * p, y: (P.oy + (cy - rr * Math.cos(a) + .5) * P.ky) * p }]
    }
    case 'line': {
      const pts = Array.isArray(q[0]) ? q[0] : []
      return pts.flatMap((pt, i) => (Array.isArray(pt) && num(pt[0]) && num(pt[1]) ? [at(`p${i}`, pt[0], pt[1])] : []))
    }
    case 'icon': return nums(q.slice(1), 3) ? [at('se', (q[1] as number) + (q[3] as number), (q[2] as number) + (q[3] as number), true)] : []
    case 'cjk': {
      if (typeof q[0] !== 'string' || !nums(q.slice(1), 3)) return []
      const n = [...q[0]].length, cell = q[3] as number
      return [at('se', (q[1] as number) + cell * n, (q[2] as number) + cell, true)]
    }
    default: return []
  }
}

/** A params array with position `i` set to `v` (the rest kept). */
const set = (q: Json[], ...pairs: [number, Json][]) => { const out = [...q]; for (const [i, v] of pairs) out[i] = v; return out }

/**
 * A generator layer with handle `id` dragged to frame px `x`, `y` (from `l0`, the layer when the drag began), on whole
 * cells of the layer grid. Corners resize with the opposite corner kept (≥ 1×1); a rule's end keeps ≥ 1 dot; a centre
 * moves alone (the radius stays); a radius lands on whole cells (1…512); an icon or CJK cell keeps ≥ 1.
 */
export function dragGeneratorHandle(f: EditorFrame, l0: GenLayer, id: string, x: number, y: number): GenLayer {
  const p = pitchOf(f.card), s = l0.spec, P = placeOf(s), q = s.params, cell = cellAt(P, p, x, y), edge = cellAt(P, p, x, y, true)
  const out = (params: Json[]): GenLayer => ({ ...l0, spec: { ...s, params } })
  switch (s.name) {
    case 'rect': case 'box': {
      let [c, r, w, h] = q as number[]
      if (id.includes('w')) { const right = c + w; c = Math.min(edge.c, right - 1); w = right - c } else w = Math.max(1, edge.c - c)
      if (id.includes('n')) { const bottom = r + h; r = Math.min(edge.r, bottom - 1); h = bottom - r } else h = Math.max(1, edge.r - r)
      return out(set(q, [0, c], [1, r], [2, w], [3, h]))
    }
    case 'hrule': return out(set(q, [2, Math.max(1, cell.c - (q[0] as number) + 1)]))
    case 'vrule': return out(set(q, [2, Math.max(1, cell.r - (q[1] as number) + 1)]))
    case 'disc': case 'ring': {
      if (id === 'c') return out(set(q, [0, cell.c], [1, cell.r]))
      const fx = (x / p - P.ox) / P.kx - .5, fy = (y / p - P.oy) / P.ky - .5
      return out(set(q, [2, Math.max(1, Math.min(512, Math.round(Math.hypot(fx - (q[0] as number), fy - (q[1] as number)))))]))
    }
    case 'line': {
      const i = Number(id.slice(1)), pts = Array.isArray(q[0]) ? [...q[0]] : []
      if (!(i >= 0 && i < pts.length)) return l0
      pts[i] = [cell.c, cell.r]
      return out(set(q, [0, pts]))
    }
    case 'icon': return out(set(q, [3, Math.max(1, Math.max(edge.c - (q[1] as number), edge.r - (q[2] as number)))]))
    case 'cjk': return out(set(q, [3, Math.max(1, edge.r - (q[2] as number))]))
    default: return l0
  }
}

// ── raster windows ────────────────────────────────────────────────────────────
/** A raster's window (its whole grid when it has none). */
export const windowOf = (s: RasterLayerSpec): Window => s.window ?? [0, 0, s.grid.cols - 1, s.grid.rows - 1]
/** Raster cell ↔ layer cell along one axis (`build.ts` reads raster cell round(u (n - 1)) at layer cell u (m - 1)). */
const toRaster = (lc: number, n: number, m: number) => Math.round((lc * (n - 1)) / Math.max(1, m - 1))
/** The layer cells [first, last] that show raster cells c0…c1 of `n` on a layer grid of `m` cells. */
function span(c0: number, c1: number, n: number, m: number): [number, number] {
  let lo = -1, hi = -1
  for (let lc = 0; lc < m; lc++) { const rc = toRaster(lc, n, m); if (rc >= c0 && rc <= c1) { if (lo < 0) lo = lc; hi = lc } }
  if (lo >= 0) return [lo, hi]
  const a = Math.max(1, m - 1) / Math.max(1, n - 1), mid = Math.round(((c0 + c1) / 2) * a)
  return [mid, mid]
}
/** The box a raster's window shows on the frame, frame px (x0, y0, x1, y1). */
export function windowBox(f: EditorFrame, s: RasterLayerSpec): [number, number, number, number] {
  const p = pitchOf(f.card), P = placeOf(s), sub = latticeGrid(f.card.grid, s.lattice ?? 1, [P.ox, P.oy]), [c0, r0, c1, r1] = windowOf(s)
  const [x0, x1] = span(c0, c1, s.grid.cols, sub.cols), [y0, y1] = span(r0, r1, s.grid.rows, sub.rows)
  return [(P.ox + x0 * P.kx) * p, (P.oy + y0 * P.ky) * p, (P.ox + (x1 + 1) * P.kx) * p, (P.oy + (y1 + 1) * P.ky) * p]
}
/** A raster's four window corners, frame px. */
export function rasterHandles(f: EditorFrame, s: RasterLayerSpec): SpecSpot[] {
  const [x0, y0, x1, y1] = windowBox(f, s)
  return CORNERS.map(id => ({ id, x: id.includes('w') ? x0 : x1, y: id.includes('n') ? y0 : y1 }))
}
/**
 * The raster re-cut to window `w`: samples (and tone indices) inside both windows are kept, cells new to the window
 * read 0 (no tone), as they did outside it. Lossless for f64 / f32 / u8 (the values decode and encode the same).
 */
export function recutRaster(s: RasterLayerSpec, w: Window): RasterLayerSpec {
  const [a0, b0, a1, b1] = windowOf(s), ow = a1 - a0 + 1, [c0, r0, c1, r1] = w, nw = c1 - c0 + 1, nh = r1 - r0 + 1
  const old = decodeSamples(s.asset, s.format), vals = new Float64Array(nw * nh), oldTones = s.tones && fromBase64(s.tones.asset), tones = oldTones && new Uint8Array(nw * nh).fill(255)
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    if (c < a0 || c > a1 || r < b0 || r > b1) continue
    const i = (r - b0) * ow + (c - a0), j = (r - r0) * nw + (c - c0)
    vals[j] = old[i] ?? 0
    if (tones && oldTones) tones[j] = oldTones[i] ?? 255
  }
  return { ...s, window: w, asset: encodeSamples(vals, s.format), ...(s.tones && tones && { tones: { ...s.tones, asset: toBase64(tones) } }) }
}
/**
 * A raster layer with window corner `id` dragged to frame px `x`, `y` (from `l0`): the corner lands on a whole layer
 * cell edge, mapped to the raster's own cells; the opposite corner stays and the window keeps ≥ 1×1 inside the grid.
 */
export function dragRasterHandle(f: EditorFrame, l0: RasterLayer, id: string, x: number, y: number): RasterLayer {
  const s = l0.spec, p = pitchOf(f.card), P = placeOf(s), sub = latticeGrid(f.card.grid, s.lattice ?? 1, [P.ox, P.oy]), e = cellAt(P, p, x, y, true)
  const { cols, rows } = s.grid, clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  let [c0, r0, c1, r1] = windowOf(s)
  if (id.includes('w')) c0 = clamp(toRaster(clamp(e.c, 0, sub.cols - 1), cols, sub.cols), 0, c1)
  else c1 = clamp(toRaster(clamp(e.c - 1, 0, sub.cols - 1), cols, sub.cols), c0, cols - 1)
  if (id.includes('n')) r0 = clamp(toRaster(clamp(e.r, 0, sub.rows - 1), rows, sub.rows), 0, r1)
  else r1 = clamp(toRaster(clamp(e.r - 1, 0, sub.rows - 1), rows, sub.rows), r0, rows - 1)
  const w0 = windowOf(s)
  if (c0 === w0[0] && r0 === w0[1] && c1 === w0[2] && r1 === w0[3]) return l0
  return { ...l0, spec: recutRaster(s, [c0, r0, c1, r1]) }
}

// ── either ────────────────────────────────────────────────────────────────────
/** The handles a spec layer shows (a generator's params, a raster's window), frame px; none for other kinds. */
export const specHandles = (f: EditorFrame, l: StudioLayer): SpecSpot[] => (isGenerator(l) ? generatorHandles(f, l.spec) : isRaster(l) ? rasterHandles(f, l.spec) : [])
/** Spec handle `id` of `l0` dragged to frame px `x`, `y`; other layers come back unchanged. */
export const dragSpecHandle = (f: EditorFrame, l0: SpecLayer, id: string, x: number, y: number): SpecLayer =>
  isGenerator(l0) ? dragGeneratorHandle(f, l0, id, x, y) : isRaster(l0) ? dragRasterHandle(f, l0, id, x, y) : l0
/** What a spec handle is, for its label. */
export const specHandleLabel = (id: string): string =>
  id === 'c' ? 'Centre' : id === 'r' ? 'Radius' : id === 'end' ? 'Rule end' : id.startsWith('p') ? `Line point ${Number(id.slice(1)) + 1}` : `Corner ${id}`
