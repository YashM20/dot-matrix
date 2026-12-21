/**
 * Terrain for the mountain trail card (#465): a baked peak (`./world-trail-data.ts`) decoded into heights, its trail,
 * and a camera that tilts the terrain into perspective on a coarse lattice. Projection runs when the view changes
 * (a z-buffer of the terrain, one visible ground point per lattice site); lighting runs per frame (one normal dot
 * the sun per site), so the sun can cross every frame.
 *
 * The peak and the projection are bakes in slices (#794): `peakBaking` and `projecting` yield between rows, so the
 * card's warm-up (`./world-trail-scene.ts`) spreads them over small tasks. `peakOf` and `project` run them through.
 */
import { PACK } from './world-land'
import { PEAK_DATA, TRAIL_N as N, TRAIL_Q as Q, type PeakData } from './world-trail-data'

export type Pt = [number, number]
/** The decoded tile and its trail: all the hiker's readout needs. */
export interface Heights {
  data: PeakData
  /** Heights (m), N × N, north up. */
  h: Float32Array
  /** Metres a grid cell. */
  cell: number
  top: number; low: number
  /** The highest grid cell. */
  summit: Pt
  /** The trail in grid cells, the distance walked (m, along the real trail) and the height (m) at each point. */
  path: Pt[]; dist: number[]; elev: number[]
}
export interface Peak extends Heights {
  /** Per grid cell, how much it stands above (ridge, > 0) or sinks below (gully, < 0) the ground around it, -1…1. */
  relief: Float32Array
  /** The same at the scale of one cell's neighbours: the erosion lines of the cone. */
  fine: Float32Array
}

/** Run a bake to its end at once. */
export function drain<T>(g: Generator<void, T>): T {
  let r = g.next()
  while (!r.done) r = g.next()
  return r.value
}

/** PACK's characters to their values (`PACK.indexOf` per character was most of the decode). */
const UNPACK = new Int8Array(128).fill(-1)
for (let i = 0; i < PACK.length; i++) UNPACK[PACK.charCodeAt(i)] = i
const heights = new Map<string, Heights>()
/** The tile's heights and the trail, decoded once: no relief, so the hiker's readout stays cheap. */
export function heightsOf(id: string): Heights {
  let p = heights.get(id)
  if (p) return p
  const data = PEAK_DATA.find(d => d.id === id) ?? PEAK_DATA[0], h = new Float32Array(N * N), s = data.heights
  h[0] = (UNPACK[s.charCodeAt(0)] * 64 + UNPACK[s.charCodeAt(1)]) * Q
  for (let i = 1, k = 2; i < N * N; i++, k++) {
    const z = UNPACK[s.charCodeAt(k)], d = z & 1 ? -(z + 1) / 2 : z / 2
    h[i] = (i % N ? h[i - 1] : h[i - N]) + d * Q
  }
  let top = -1e9, low = 1e9, summit: Pt = [0, 0]
  for (let i = 0; i < h.length; i++) { if (h[i] > top) { top = h[i]; summit = [i % N, Math.floor(i / N)] } low = Math.min(low, h[i]) }
  const cell = (data.km * 1000) / N, path: Pt[] = [], dist: number[] = [], elev: number[] = []
  for (let i = 0; i < data.path.length; i += 3) { path.push([data.path[i] / 10, data.path[i + 1] / 10]); dist.push(data.path[i + 2]) }
  p = { data, h, cell, top, low, summit, path, dist, elev }
  for (const q of path) elev.push(heightAt(p, q[0], q[1]))
  heights.set(id, p)
  return p
}

const peaks = new Map<string, Peak>()
/** The peak with its relief, `rows` grid rows a slice. */
export function* peakBaking(id: string, rows = 16): Generator<void, Peak> {
  const hit = peaks.get(id)
  if (hit) return hit
  const base = heightsOf(id), { h, cell } = base
  yield
  const relief = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let sum = 0, n = 0
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const u = x + i, w = y + j; if ((i || j) && u >= 0 && w >= 0 && u < N && w < N) { sum += h[w * N + u]; n++ } }
      relief[y * N + x] = Math.max(-1, Math.min(1, (h[y * N + x] - sum / n) / (cell * .35)))
    }
    if (y % rows === rows - 1) yield
  }
  const fine = new Float32Array(N * N)
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x, m = (h[i - 1] + h[i + 1] + h[i - N] + h[i + N]) / 4
    fine[i] = Math.max(-1, Math.min(1, (h[i] - m) / (cell * .06)))
  }
  const p: Peak = { ...base, relief, fine }
  peaks.set(id, p)
  return p
}
export const peakOf = (id: string): Peak => drain(peakBaking(id))

/** Height (m) at grid point (x, y), bilinear, clamped to the tile. */
export function heightAt(p: Pick<Heights, 'h'>, x: number, y: number): number {
  const cx = Math.max(0, Math.min(N - 1.001, x)), cy = Math.max(0, Math.min(N - 1.001, y)), i = Math.floor(cx), j = Math.floor(cy), fx = cx - i, fy = cy - j, h = p.h
  const a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1]
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}
/** Relief (ridge > 0, gully < 0) at grid point (x, y), nearest cell. */
export const reliefAt = (p: Peak, x: number, y: number) => p.relief[Math.max(0, Math.min(N - 1, Math.round(y))) * N + Math.max(0, Math.min(N - 1, Math.round(x)))]
/** Fine relief at (x, y), bilinear: gullies one or two cells wide. */
export function fineAt(p: Peak, x: number, y: number): number {
  const cx = Math.max(0, Math.min(N - 1.001, x)), cy = Math.max(0, Math.min(N - 1.001, y)), i = Math.floor(cx), j = Math.floor(cy), fx = cx - i, fy = cy - j, f = p.fine
  return (f[j * N + i] * (1 - fx) + f[j * N + i + 1] * fx) * (1 - fy) + (f[(j + 1) * N + i] * (1 - fx) + f[(j + 1) * N + i + 1] * fx) * fy
}
/**
 * How deep (x, y) sits in the terrain's shadow under a sun `sun` (unit vector: east, north, up), 0 (lit) … 1: marches
 * toward the sun 1.5 grid cells a step until the ray clears the summit or leaves the tile.
 */
export function shadowAt(p: Peak, x: number, y: number, sun: readonly number[], exag: number): number {
  const l = Math.hypot(sun[0], sun[1]) || 1, st = 1.5, dx = (sun[0] / l) * st, dy = (-sun[1] / l) * st, rise = ((sun[2] / l) * p.cell * st) / exag
  let z = heightAt(p, x, y) + 3, deep = 0, u = x, w = y
  for (let s = 0; s < 90; s++) {
    u += dx; w += dy; z += rise
    if (z > p.top || u < 0 || w < 0 || u > N - 1 || w > N - 1) break
    const over = heightAt(p, u, w) - z
    if (over > deep) { deep = over; if (deep >= 40) return 1 }
  }
  return deep / 40
}
/** Unit normal at (x, y), heights times `exag`: x east, y north, z up. */
export function normalAt(p: Peak, x: number, y: number, exag = 1): [number, number, number] {
  const e = .75, k = exag / (2 * e * p.cell), dx = (heightAt(p, x + e, y) - heightAt(p, x - e, y)) * k, dy = (heightAt(p, x, y - e) - heightAt(p, x, y + e)) * k
  const l = Math.hypot(dx, dy, 1)
  return [-dx / l, -dy / l, 1 / l]
}

// ── the camera ────────────────────────────────────────────────────────────────
export interface View {
  /** Where the camera stands, clockwise from north (rad). */
  az: number
  /** How far it looks down (rad). */
  tilt: number
  /** Screen size in lattice sites, and the screen point the tile's centre lands on. */
  cols: number; rows: number; cx: number; cy: number
  /** Sites a grid cell at the centre's depth. */
  scale: number
  /** Vertical exaggeration. */
  exag: number
  /** Camera distance in grid cells (smaller = stronger perspective). */
  dist: number
}
export interface Projected {
  view: View
  /** Per screen site: the grid point seen there (NaN = sky), and its depth. */
  gx: Float32Array; gy: Float32Array; depth: Float32Array
  /** Grid point → screen site (fractional) and depth. */
  project: (x: number, y: number, z: number) => [number, number, number]
}
/**
 * `v` with `scale`, `cx` and `cy` set so the whole tile fits the screen with `margin` sites spare, centred across and
 * resting on the bottom edge. Cards fit once at their home view and keep that fit while the camera orbits.
 */
export function fitView(p: Peak, v: View, margin = 1, top = margin, zoom = 0): View {
  const probe = projector(p, { ...v, scale: 1, cx: 0, cy: 0, cols: 0, rows: 0 })
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let j = 0; j < N; j += 3) for (let i = 0; i < N; i += 3) {
    if (!inside(i, j)) continue
    const [x, y] = probe.project(i, j, p.h[j * N + i])
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  }
  // tall: fill the height and let the foothills run off the sides, with the summit centred across
  const ky = (v.rows - 1 - margin - top) / (y1 - y0)
  if (!zoom) { const k = Math.min((v.cols - 1 - 2 * margin) / (x1 - x0), ky); return { ...v, scale: k, cx: (v.cols - 1) / 2 - ((x0 + x1) / 2) * k, cy: v.rows - 1 - margin - y1 * k } }
  // zoomed: the summit centred across and `top` sites down, the near ground running off the bottom and sides
  const k = ky * zoom, [sx, sy] = probe.project(p.summit[0], p.summit[1], p.top)
  return { ...v, scale: k, cx: (v.cols - 1) / 2 - sx * k, cy: top - sy * k }
}
/** The tile is drawn as a disc around its centre, so no square corner shows. */
const R2 = ((N - 2) / 2) ** 2
const inside = (x: number, y: number) => (x - (N - 1) / 2) ** 2 + (y - (N - 1) / 2) ** 2 <= R2
const keyOf = (id: string, v: View) => `${id}|${v.az.toFixed(3)}|${v.tilt}|${v.cols}|${v.rows}|${v.cx}|${v.cy}|${v.scale}|${v.exag}|${v.dist}`
const views = new Map<string, Projected>()

/** Grid point → screen site (fractional) and depth through `v`; the projection's numbers, for a splat to inline. */
function projector(p: Peak, v: View) {
  const c = (N - 1) / 2, sa = Math.sin(v.az), ca = Math.cos(v.az), st = Math.sin(v.tilt), ct = Math.cos(v.tilt), f = v.scale * v.dist
  const zk = v.exag / p.cell
  const project = (x: number, y: number, z: number): [number, number, number] => {
    // east, north from the centre; forward points away from the camera, right is screen right
    const e = x - c, n = c - y, fw = -(e * sa + n * ca), rt = -e * ca + n * sa
    const zz = (z - p.low) * zk, up = fw * st + zz * ct, depth = v.dist + fw * ct - zz * st
    return [v.cx + (f * rt) / depth, v.cy - (f * up) / depth, depth]
  }
  return { c, sa, ca, st, ct, f, zk, project }
}

/**
 * The terrain seen through `v`: a z-buffer splat of the tile, sampled at least 2 × 2 a grid cell, `rows` splat rows a
 * slice. Cached per peak and view.
 */
export function* projecting(p: Peak, v: View, rows = 24): Generator<void, Projected> {
  const key = keyOf(p.data.id, v), hit = views.get(key)
  if (hit) return hit
  const { c, sa, ca, st, ct, f, zk, project: projectPt } = projector(p, v), low = p.low, cols = v.cols, dist = v.dist, vx = v.cx, vy = v.cy
  const n = v.cols * v.rows, gx = new Float32Array(n).fill(NaN), gy = new Float32Array(n).fill(NaN), depth = new Float32Array(n).fill(Infinity)
  // splat finely enough that the nearest ground still lands on every site it covers (no banding up close)
  const S = Math.max(2, Math.min(6, Math.ceil(1.6 * f / Math.max(1, v.dist - N * .7))))
  for (let j = 0; j <= (N - 1) * S; j++) {
    for (let i = 0; i <= (N - 1) * S; i++) {
      const x = i / S, y = j / S
      if (!inside(x, y)) continue
      // projectPt's arithmetic inline, in the same order (the same numbers, with no array a point)
      const e = x - c, nn = c - y, fw = -(e * sa + nn * ca), rt = -e * ca + nn * sa
      const zz = (heightAt(p, x, y) - low) * zk, up = fw * st + zz * ct, d = dist + fw * ct - zz * st
      const ix = Math.round(vx + (f * rt) / d), iy = Math.round(vy - (f * up) / d)
      if (ix < 0 || iy < 0 || ix >= cols || iy >= v.rows) continue
      const k = iy * cols + ix
      if (d < depth[k]) { depth[k] = d; gx[k] = x; gy[k] = y }
    }
    if (j % rows === rows - 1) yield
  }
  // a site the splat skipped between two ground sites above and below takes the nearer one (no pinholes)
  for (let iy = 1; iy < v.rows - 1; iy++) for (let ix = 0; ix < v.cols; ix++) {
    const k = iy * v.cols + ix
    if (gx[k] === gx[k] || gx[k - v.cols] !== gx[k - v.cols] || gx[k + v.cols] !== gx[k + v.cols]) continue
    const m = depth[k - v.cols] < depth[k + v.cols] ? k - v.cols : k + v.cols
    gx[k] = gx[m]; gy[k] = gy[m]; depth[k] = depth[m]
  }
  const out: Projected = { view: v, gx, gy, depth, project: projectPt }
  if (views.size > 6) views.delete(views.keys().next().value!)
  views.set(key, out)
  return out
}
export const project = (p: Peak, v: View): Projected => drain(projecting(p, v))
