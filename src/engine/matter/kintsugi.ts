/**
 * Impact fracture for a kintsugi plate (docs/living-matter/X-advanced.md #3). A break is seeded at the impact, after the
 * impact-aligned patterns of Müller, Chentanez & Kim (SIGGRAPH 2013): shard seeds on a few jittered spokes round the
 * impact, on two or three rings, and each cell takes the nearest seed under a metric stretched along the seed's radius
 * (so shards run long from the impact, as a struck plate breaks), the cell's position warped by fBm so the edges read
 * as ceramic rather than a Voronoi diagram. A crack is the edge between two shards.
 *
 * Old seams stop a new break: the break only reaches the piece of plate the impact is in (the cells joined to it
 * without crossing a seam or the rim), so every new crack ends at the rim or at a crack that was there. Islands and
 * slivers are merged into a neighbour, so every shard is one 4-connected piece and the shards tile the piece.
 * Cracks open and fill in their order along the network from the impact (`reach`, a Dijkstra walk over crack cells).
 *
 * Deterministic (F0.9 lint): `dsin` / `dcos`, `fbm2`, `rngFor`, `Math.sqrt`; no other Math.
 */
import { dcos, dsin, rngFor } from '../noise/dmath'
import { fbm2 } from '../noise/gradient'

export interface FractureOptions {
  cols: number
  rows: number
  /** 1 where the plate is. */
  plate: Uint8Array
  /** 1 on seams already in the plate: a new break stops at them. */
  seams?: Uint8Array
  /** Where it was struck (cells). Nudged off a seam onto the nearest free cell. */
  impact: readonly [number, number]
  seed: number
  /** Spokes round the impact (drawn in [lo, hi], default [4, 6]) and rings of seeds along them (default 2). */
  spokes?: readonly [number, number]
  rings?: number
  /** The metric's radial axis is scaled by this (< 1: shards long along the radius; default .5). */
  stretch?: number
  /** fBm warp of the edges, cells (default 2.4), and its feature size (default 11 cells). */
  warp?: number
  warpScale?: number
  /** Shards smaller than this (cells) merge into a neighbour (default: a fourteenth of the piece, at least 30). */
  minArea?: number
  /**
   * The edges' warp grid, baked ahead by `fractureWarpSteps` (#707): it hangs on the seed and the grid only, so a card
   * can bake it before it knows where the plate is struck. Ignored unless it was baked for these options.
   */
  warpGrid?: FractureWarp
}

/** The fBm warp of a break's edges on a 3-cell grid (`gw` × `gh`), read back bilinearly by the shard assignment. */
export interface FractureWarp { readonly key: string; readonly gw: number; readonly gh: number; readonly WX: Float64Array; readonly WY: Float64Array }
type WarpOptions = Pick<FractureOptions, 'cols' | 'rows' | 'seed' | 'warp' | 'warpScale'>
/** What a warp grid hangs on: the grid, the seed, the warp's size and its feature size. */
export const fractureWarpKey = (o: WarpOptions): string => `${o.cols}x${o.rows}|${o.seed}|${o.warp ?? 2.4}|${o.warpScale ?? 11}`

export interface Fracture {
  readonly cols: number
  readonly rows: number
  readonly impact: readonly [number, number]
  /** Per cell: −1 off the plate or on an old seam, 0 the plate outside the broken piece, 1 … `count` a shard. */
  readonly shard: Int16Array
  /** Shards (ids 1 … count). */
  readonly count: number
  /** Per cell: 1 on a new crack (the edge cells of the lower-id shard of each pair). */
  readonly crack: Uint8Array
  /** Per crack cell: its distance from the impact along the cracks (cells); −1 elsewhere. */
  readonly reach: Float32Array
  readonly maxReach: number
  /** Crack cells in reach order. */
  readonly order: Int32Array
  /** Per shard id: centroid, area, and the unit direction from the impact to the centroid (index 0 unused). */
  readonly cx: Float32Array
  readonly cy: Float32Array
  readonly area: Int32Array
  readonly ux: Float32Array
  readonly uy: Float32Array
  /** Per crack cell: the crack's unit tangent (a local fit over 5 × 5 cells); 0 elsewhere. */
  readonly tx: Float32Array
  readonly ty: Float32Array
}

const N4 = [1, 0, -1, 0, 0, 1, 0, -1]

/** The piece of plate joined to `start` without crossing a seam (4-connected flood). */
function pieceOf(o: FractureOptions, start: number): Uint8Array {
  const { cols, rows, plate, seams } = o, n = cols * rows, inPiece = new Uint8Array(n), stack = [start]
  const free = (i: number) => plate[i] === 1 && !(seams && seams[i])
  if (!free(start)) return inPiece
  inPiece[start] = 1
  while (stack.length) {
    const c = stack.pop()!, x = c % cols, y = (c / cols) | 0
    for (let k = 0; k < 8; k += 2) {
      const nx = x + N4[k], ny = y + N4[k + 1]
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      const q = ny * cols + nx
      if (!inPiece[q] && free(q)) { inPiece[q] = 1; stack.push(q) }
    }
  }
  return inPiece
}

/** The free cell nearest (x, y) (itself when free). */
function nearestFree(o: FractureOptions, x: number, y: number): number {
  const { cols, rows, plate, seams } = o
  let best = -1, bd = Infinity
  for (let r = 0; r < 6 && best < 0; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = x + dx, ny = y + dy
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
    const q = ny * cols + nx, d = dx * dx + dy * dy
    if (plate[q] === 1 && !(seams && seams[q]) && d < bd) { bd = d; best = q }
  }
  return best
}

/**
 * Merge every shard component that is not its label's largest, or is under `minArea`, into the neighbouring label it
 * shares the longest border with (ties to the lower label). Typed arrays only: this runs once a break. One pass per call
 * (`fracture` runs up to four, until a pass changes nothing); true when this one changed a cell.
 */
interface CleanScratch { comp: Int32Array; list: Int32Array; votes: Int32Array }
function cleanPass(shard: Int16Array, cols: number, rows: number, minArea: number, w: CleanScratch): boolean {
  const n = cols * rows, { comp, list, votes } = w
  comp.fill(-1)
  // components, flood-filled into `list` back to back: component k is list[start[k] … start[k + 1])
  const start: number[] = [], label: number[] = []
  let top = 0
  for (let s = 0; s < n; s++) {
    if (shard[s] < 1 || comp[s] >= 0) continue
    const id = start.length, l = shard[s]
    start.push(top); label.push(l)
    comp[s] = id; list[top++] = s
    for (let h = start[id]; h < top; h++) {
      const c = list[h], x = c % cols
      if (x > 0 && comp[c - 1] < 0 && shard[c - 1] === l) { comp[c - 1] = id; list[top++] = c - 1 }
      if (x < cols - 1 && comp[c + 1] < 0 && shard[c + 1] === l) { comp[c + 1] = id; list[top++] = c + 1 }
      if (c >= cols && comp[c - cols] < 0 && shard[c - cols] === l) { comp[c - cols] = id; list[top++] = c - cols }
      if (c < n - cols && comp[c + cols] < 0 && shard[c + cols] === l) { comp[c + cols] = id; list[top++] = c + cols }
    }
  }
  start.push(top)
  const K = label.length, biggest = new Int32Array(votes.length).fill(-1)
  for (let k = 0; k < K; k++) { const b = biggest[label[k]]; if (b < 0 || start[k + 1] - start[k] > start[b + 1] - start[b]) biggest[label[k]] = k }
  let changed = false
  for (let k = 0; k < K; k++) {
    if (biggest[label[k]] === k && start[k + 1] - start[k] >= minArea) continue
    votes.fill(0)
    for (let h = start[k]; h < start[k + 1]; h++) {
      const c = list[h], x = c % cols
      const nb = [x > 0 ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, c >= cols ? c - cols : -1, c < n - cols ? c + cols : -1]
      for (const q of nb) { if (q < 0) continue; const l = shard[q]; if (l >= 1 && l !== label[k]) votes[l]++ }
    }
    let to = -1, most = 0
    for (let l = 1; l < votes.length; l++) if (votes[l] > most) { most = votes[l]; to = l }
    if (to < 0) continue
    for (let h = start[k]; h < start[k + 1]; h++) shard[list[h]] = to
    changed = true
  }
  return changed
}

/** A min-heap of (cost, cell) for the crack walk. */
function dijkstra(crack: Uint8Array, cols: number, rows: number, start: Float64Array, reach: Float32Array): void {
  const heap: number[] = [], cost: number[] = []
  const push = (c: number, d: number) => {
    let i = heap.length
    heap.push(c); cost.push(d)
    while (i > 0) { const p = (i - 1) >> 1; if (cost[p] <= d) break; heap[i] = heap[p]; cost[i] = cost[p]; i = p }
    heap[i] = c; cost[i] = d
  }
  const pop = (): number => {
    const top = heap[0], c = heap.pop()!, d = cost.pop()!
    if (heap.length) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i, md = d
        if (l < heap.length && cost[l] < md) { m = l; md = cost[l] }
        if (r < heap.length && cost[r] < md) { m = r; md = cost[r] }
        if (m === i) break
        heap[i] = heap[m]; cost[i] = cost[m]; i = m
      }
      heap[i] = c; cost[i] = d
    }
    return top
  }
  const best = new Float64Array(crack.length).fill(Infinity)
  for (let i = 0; i < crack.length; i++) if (crack[i]) { best[i] = start[i]; push(i, start[i]) }
  while (heap.length) {
    const d0 = cost[0], c = pop()
    if (d0 > best[c]) continue
    reach[c] = d0
    const x = c % cols, y = (c / cols) | 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      const q = ny * cols + nx
      if (!crack[q]) continue
      const d = d0 + (dx && dy ? Math.SQRT2 : 1)
      if (d < best[q]) { best[q] = d; push(q, d) }
    }
  }
}

/** A break in progress (`fractureSteps`): what its stages have worked out so far. */
interface FractureBake {
  o: FractureOptions; n: number; stage: number; y: number; pass: number
  ix: number; iy: number; piece: Uint8Array; pieceArea: number; sx: number[]; sy: number[]; sux: number[]; suy: number[]
  gw: number; gh: number; WX: Float64Array; WY: Float64Array; warped: boolean; shard: Int16Array; clean: CleanScratch | null
  remap: Map<number, number>; crack: Uint8Array; reach: Float32Array; maxReach: number; order: Int32Array; done: Fracture | null
}
const NONE = new Uint8Array(0)

/** Stage 0: the impact, nudged onto a free cell, and the piece of plate it is in. */
function pieceStage(o: FractureOptions): FractureBake {
  const { cols, rows } = o, n = cols * rows
  const start = nearestFree(o, Math.round(o.impact[0]), Math.round(o.impact[1]))
  const ix = start < 0 ? o.impact[0] : start % cols, iy = start < 0 ? o.impact[1] : (start / cols) | 0
  const piece = start < 0 ? new Uint8Array(n) : pieceOf(o, start)
  return {
    o, n, stage: 1, y: 0, pass: 0, ix, iy, piece, pieceArea: 0, sx: [], sy: [], sux: [], suy: [], gw: 0, gh: 0, WX: new Float64Array(0), WY: new Float64Array(0), warped: false,
    shard: new Int16Array(0), clean: null, remap: new Map(), crack: NONE, reach: new Float32Array(0), maxReach: 0, order: new Int32Array(0), done: null,
  }
}

/** Stage 1: the piece's reach from the impact sets the rings' radii; the shard seeds on spokes × rings, jittered. */
function seedStage(p: FractureBake): void {
  const { o, n, piece, ix, iy } = p, cols = o.cols, rand = rngFor(o.seed, 31), rings = o.rings ?? 2, [lo, hi] = o.spokes ?? [4, 6]
  let far = 0, pieceArea = 0
  for (let i = 0; i < n; i++) if (piece[i]) { pieceArea++; const dx = (i % cols) - ix, dy = ((i / cols) | 0) - iy, d = dx * dx + dy * dy; if (d > far) far = d }
  far = Math.sqrt(far)
  // ring k's spokes turned half a spoke from ring k − 1's
  const spokes = lo + Math.floor(rand() * (hi - lo + 1)), a0 = rand() * 6.283185307179586, RING = [.24, .62, .95]
  for (let k = 0; k < rings; k++) for (let j = 0; j < spokes; j++) {
    const a = a0 + (j + (k % 2) * .5 + (rand() - .5) * .5) * 6.283185307179586 / spokes, r = far * RING[Math.min(2, k)] * (.85 + .3 * rand())
    const ux = dcos(a), uy = dsin(a)
    p.sx.push(ix + r * ux); p.sy.push(iy + r * uy); p.sux.push(ux); p.suy.push(uy)
  }
  // the warp on a 3-cell grid, read back bilinearly (it is smooth over 11 cells: a ninth of the noise, nothing lost)
  const [gw, gh] = warpSize(o), baked = o.warpGrid && o.warpGrid.key === fractureWarpKey(o) ? o.warpGrid : null
  p.pieceArea = pieceArea; p.gw = gw; p.gh = gh; p.shard = new Int16Array(n).fill(-1)
  if (baked) { p.WX = baked.WX; p.WY = baked.WY; p.warped = true } else { p.WX = new Float64Array(gw * gh); p.WY = new Float64Array(gw * gh) }
}

/** Stage 2: rows j0 … j1 − 1 of the warp grid. */
function warpRows(o: WarpOptions, gw: number, WX: Float64Array, WY: Float64Array, j0: number, j1: number): void {
  const warp = o.warp ?? 2.4, ws = o.warpScale ?? 11
  for (let j = j0; j < j1; j++) for (let k = 0; k < gw; k++) { const x = 3 * k / ws, y = 3 * j / ws; WX[j * gw + k] = warp * fbm2(x, y, 3, o.seed); WY[j * gw + k] = warp * fbm2(x + 17.3, y - 4.1, 3, o.seed) }
}
const warpSize = (o: WarpOptions) => [Math.ceil(o.cols / 3) + 2, Math.ceil(o.rows / 3) + 2] as const

/**
 * A break's warp grid in slices of `rows` grid rows (#707), before its impact is known. Pass the result as
 * `FractureOptions.warpGrid`: the break skips its own warp stage and comes out bit for bit the same
 * (scripts/verify/workshop-first-draw.ts checks it).
 */
export function fractureWarpSteps(o: WarpOptions): { step(rows?: number): boolean; result(): FractureWarp | null } {
  const [gw, gh] = warpSize(o), WX = new Float64Array(gw * gh), WY = new Float64Array(gw * gh)
  let j = 0, done: FractureWarp | null = null
  return {
    step: (rows = 8) => {
      if (done) return false
      const to = Math.min(gh, j + Math.max(1, rows))
      warpRows(o, gw, WX, WY, j, to)
      j = to
      if (j < gh) return true
      done = { key: fractureWarpKey(o), gw, gh, WX, WY }
      return false
    },
    result: () => done,
  }
}

/** Stage 3: card rows y0 … y1 − 1, each piece cell to the nearest seed under the stretched metric at its warped place. */
function shardRows(p: FractureBake, y0: number, y1: number): void {
  const { o, piece, shard, gw, WX, WY, sx, sy, sux, suy } = p, cols = o.cols, S = sx.length, stretch = o.stretch ?? .5
  for (let i = y0 * cols, end = y1 * cols; i < end; i++) {
    if (!o.plate[i] || (o.seams && o.seams[i])) continue
    if (!piece[i]) { shard[i] = 0; continue }
    const x = i % cols, y = (i / cols) | 0, gx = x / 3, gy = y / 3, k = Math.floor(gx), j = Math.floor(gy), u = gx - k, v = gy - j, g = j * gw + k
    const px = x + (WX[g] * (1 - u) + WX[g + 1] * u) * (1 - v) + (WX[g + gw] * (1 - u) + WX[g + gw + 1] * u) * v
    const py = y + (WY[g] * (1 - u) + WY[g + 1] * u) * (1 - v) + (WY[g + gw] * (1 - u) + WY[g + gw + 1] * u) * v
    let best = 0, bd = Infinity
    for (let s = 0; s < S; s++) {
      const dx = px - sx[s], dy = py - sy[s], along = (dx * sux[s] + dy * suy[s]) * stretch, across = dx * suy[s] - dy * sux[s], d = along * along + across * across
      if (d < bd) { bd = d; best = s }
    }
    shard[i] = best + 1
  }
}

/** Stage 5: rows y0 … y1 − 1 of relabelling the shards 1 … count in order of first appearance. */
function relabelRows(p: FractureBake, y0: number, y1: number): void {
  const { shard, remap } = p, cols = p.o.cols
  for (let i = y0 * cols, end = y1 * cols; i < end; i++) if (shard[i] >= 1) { let m = remap.get(shard[i]); if (!m) remap.set(shard[i], (m = remap.size + 1)); shard[i] = m }
}

/** Stage 6: rows y0 … y1 − 1 of the cracks, the edge cells of the lower-id shard of every touching pair. */
function crackRows(p: FractureBake, y0: number, y1: number): void {
  const { o, shard } = p, { cols, rows } = o
  if (p.crack === NONE) p.crack = new Uint8Array(p.n)
  const crack = p.crack
  for (let i = y0 * cols, end = y1 * cols; i < end; i++) {
    const s = shard[i]
    if (s < 1) continue
    const x = i % cols, y = (i / cols) | 0
    for (let k = 0; k < 8; k += 2) {
      const nx = x + N4[k], ny = y + N4[k + 1]
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      if (shard[ny * cols + nx] > s) { crack[i] = 1; break }
    }
  }
}

/** Stage 7: the walk along the cracks (a crack cell starts at 3 × its straight distance: jumping costs more than following). */
function walkStage(p: FractureBake): void {
  const { o, n, crack, ix, iy } = p, { cols, rows } = o
  const st = new Float64Array(n), reach = new Float32Array(n).fill(-1)
  for (let i = 0; i < n; i++) if (crack[i]) { const dx = (i % cols) - ix, dy = ((i / cols) | 0) - iy; st[i] = 3 * Math.sqrt(dx * dx + dy * dy) }
  dijkstra(crack, cols, rows, st, reach)
  p.reach = reach
}

/** Stage 8: the crack cells in reach order. */
function orderStage(p: FractureBake): void {
  const { n, crack, reach } = p
  let maxReach = 0, m = 0
  for (let i = 0; i < n; i++) if (crack[i]) { m++; if (reach[i] > maxReach) maxReach = reach[i] }
  const order = new Int32Array(m)
  for (let i = 0, k = 0; i < n; i++) if (crack[i]) order[k++] = i
  order.sort((a, b) => reach[a] - reach[b] || a - b)
  p.maxReach = maxReach; p.order = order
}

/** Stage 9: each shard's centroid, area and drift direction, and each crack cell's tangent. */
function readStage(p: FractureBake): Fracture {
  const { o, n, shard, crack, reach, maxReach, order, ix, iy } = p, { cols, rows } = o, m = order.length, count = p.remap.size
  const cx = new Float32Array(count + 1), cy = new Float32Array(count + 1), area = new Int32Array(count + 1), ux = new Float32Array(count + 1), uy = new Float32Array(count + 1)
  const sumX = new Float64Array(count + 1), sumY = new Float64Array(count + 1)
  for (let i = 0; i < n; i++) { const s = shard[i]; if (s >= 1) { area[s]++; sumX[s] += i % cols; sumY[s] += (i / cols) | 0 } }
  for (let s = 1; s <= count; s++) {
    cx[s] = sumX[s] / area[s]; cy[s] = sumY[s] / area[s]
    const dx = cx[s] - ix, dy = cy[s] - iy, l = Math.sqrt(dx * dx + dy * dy)
    if (l > 1e-9) { ux[s] = dx / l; uy[s] = dy / l }
  }
  // tangents: the principal axis of the crack cells round each one (5 × 5)
  const tx = new Float32Array(n), ty = new Float32Array(n)
  for (let k = 0; k < m; k++) {
    const i = order[k], x = i % cols, y = (i / cols) | 0
    let sxx = 0, syy = 0, sxy = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !crack[ny * cols + nx]) continue
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy
    }
    // the major eigenvector of [[sxx, sxy], [sxy, syy]]
    const d = sxx - syy, root = Math.sqrt(d * d + 4 * sxy * sxy), vx = d + root, vy = 2 * sxy
    const l = Math.sqrt(vx * vx + vy * vy)
    if (l > 1e-9) { tx[i] = vx / l; ty[i] = vy / l } else if (root < 1e-9) { tx[i] = 1 } else { tx[i] = 0; ty[i] = 1 }
  }
  return { cols, rows, impact: [ix, iy], shard, count, crack, reach, maxReach, order, cx, cy, area, ux, uy, tx, ty }
}

/** A fracture built in slices: `step(rows)` advances it and returns true while work remains; `result()` once it is done. */
export interface FractureSteps { step(rows?: number): boolean; result(): Fracture | null }
/**
 * `fracture` in slices (#781), so a warm-up can spread one break over several tasks. A slice is up to `rows` rows of
 * the warp grid, the shard assignment, the relabelling or the cracks (default 24), or one whole-grid stage (the piece,
 * the seeds, one clean-up pass, the walk along the cracks, their order, the read-outs). Bit for bit the one-shot result: the same stages in the same order
 * (scripts/verify/workshop-first-draw.ts checks it).
 */
export function fractureSteps(o: FractureOptions): FractureSteps {
  let p: FractureBake | null = null
  const step = (rows = 24): boolean => {
    if (!p) { p = pieceStage(o); return true }
    if (p.done) return false
    if (p.stage === 2 || p.stage === 3 || p.stage === 5 || p.stage === 6) {
      const total = p.stage === 2 ? p.gh : o.rows, to = Math.min(total, p.y + Math.max(1, rows))
      if (p.stage === 2) warpRows(o, p.gw, p.WX, p.WY, p.y, to)
      else (p.stage === 3 ? shardRows : p.stage === 5 ? relabelRows : crackRows)(p, p.y, to)
      p.y = to
      if (to >= total) { p.stage++; p.y = 0 }
      return true
    }
    if (p.stage === 4) {
      p.clean ??= { comp: new Int32Array(p.n), list: new Int32Array(p.n), votes: new Int32Array(p.sx.length + 2) }
      // up to four passes, until one changes nothing
      if (!cleanPass(p.shard, o.cols, o.rows, o.minArea ?? Math.max(30, Math.round(p.pieceArea / 14)), p.clean) || ++p.pass >= 4) { p.stage = 5; p.clean = null }
      return true
    }
    if (p.stage === 9) { p.done = readStage(p); return false }
    if (p.stage === 1) seedStage(p); else if (p.stage === 7) walkStage(p); else orderStage(p)
    // a warp grid baked ahead (`warpGrid`) skips the warp stage
    p.stage += p.stage === 1 && p.warped ? 2 : 1
    return true
  }
  return { step, result: () => p?.done ?? null }
}

export function fracture(o: FractureOptions): Fracture {
  const s = fractureSteps(o)
  while (s.step(Infinity)) { /* every stage, in order */ }
  return s.result()!
}
