import type { PathSink } from './canvasRenderer'

/**
 * Tile-split fill (#434): one big fill (a tone and opacity step) cut into several fills whose device pixels never meet.
 * Chrome rasterizes one path of thousands of sub-paths much slower than a few paths of a few hundred each
 * (`sq-ammann`'s turned squares). Cutting anywhere would draw a pixel twice where two dots share it (an anti-aliased
 * edge, or the tips of two diamonds), and twice at opacity .75 is a brighter pixel. So the dots are joined into
 * clusters: two dots whose device-pixel boxes (each grown by `MARGIN` px) overlap sit in one cluster, and a cluster is
 * never cut, and no pixel gets coverage from two fills (the `squares` probe checks that in Chrome). Clusters go to
 * fills in dot order, `chunk` dots a fill.
 *
 * Off by default: Chrome's rasterizer rounds a pixel's coverage by the other edges in its path, so a split fill moves
 * some edge pixels against the one fill. On the dark `sq-ammann` card the worst move measured is 3 levels at 1.25×,
 * 41 at 2× and 34 at 3× (most other squares cards 1 to 3; the `squares` probe prints the light theme beside it).
 * Whether that is acceptable is an owner call on #434. The site passes the `split` release flag as the number (src/site/split.ts: off by default,
 * on per browser or per build), so this engine module never reads a flag. Making the split the engine's own default
 * takes two edits: `SPLIT_DEFAULT = SPLIT_CHUNK` here, and the off-by-default assert (`SPLIT_DEFAULT === 0`) in
 * scripts/verify/canvas-split.ts.
 */

/** Device px a dot's box grows by on every side before two boxes count as touching (anti-aliasing reach and rounding). */
export const MARGIN = 1
/** A fill splits from this many dots up, about `SPLIT_CHUNK` dots a fill (measured in Chrome by the `card-time` probe). */
export const SPLIT_MIN = 1024, SPLIT_CHUNK = 256
/** Dots a split fill holds when `renderCanvasBuffer` is not told: 0 = one fill per group (see the header). */
export const SPLIT_DEFAULT: number = 0

/**
 * The canvas's scale and offset when it has no rotation or skew (a, d > 0), written into `out` (pass one to reuse it
 * across frames); undefined otherwise or when unknown.
 */
export function axisTransform(ctx: { getTransform?: () => DOMMatrix2DInit }, out: number[] = []): number[] | undefined {
  const m = ctx.getTransform?.()
  if (!m || m.b || m.c || !(m.a! > 0) || !(m.d! > 0)) return undefined
  out[0] = m.a!; out[1] = m.d!; out[2] = m.e ?? 0; out[3] = m.f ?? 0
  return out
}

// scratch, grown as needed and reused across fills and frames
let box = new Int32Array(0), next = new Int32Array(0), parent = new Int32Array(0), size = new Int32Array(0), fillOf = new Int32Array(0), head = new Int32Array(0)
const half = new Float64Array(2)
function root(k: number): number {
  while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k] }
  return k
}

/**
 * The dots `idx[from … from + len)` cut into paths (see the header), traced by `trace` into each. `halfOf(i, out)`
 * writes a half width and height about dot i's centre (x, y) that hold its outline. `m`: the canvas's [scale x,
 * scale y, offset x, offset y]. Returns the paths in fill order, written over `paths` (pass one to reuse it: it is
 * written by index and cut to length, so its store is kept across frames).
 */
export function splitFill<P extends PathSink>(idx: Int32Array, from: number, len: number, x: Float32Array, y: Float32Array, halfOf: (i: number, out: Float64Array) => void,
  trace: (p: PathSink, i: number) => void, m: readonly number[], makePath: () => P, chunk = SPLIT_CHUNK, paths: P[] = []): P[] {
  const sx = m[0], sy = m[1], ox = m[2], oy = m[3]
  if (box.length < len * 4) { const c = Math.max(len, box.length >> 1); box = new Int32Array(c * 4); next = new Int32Array(c); parent = new Int32Array(c); size = new Int32Array(c); fillOf = new Int32Array(c) }
  let big = 1, gx = Infinity, gy = Infinity, hx = -Infinity, hy = -Infinity
  for (let k = 0; k < len; k++) {
    const i = idx[from + k], o = k * 4
    halfOf(i, half)
    const x0 = Math.floor((x[i] - half[0]) * sx + ox) - MARGIN, y0 = Math.floor((y[i] - half[1]) * sy + oy) - MARGIN
    const x1 = Math.ceil((x[i] + half[0]) * sx + ox) + MARGIN, y1 = Math.ceil((y[i] + half[1]) * sy + oy) + MARGIN
    box[o] = x0; box[o + 1] = y0; box[o + 2] = x1; box[o + 3] = y1
    if (x1 - x0 > big) big = x1 - x0
    if (y1 - y0 > big) big = y1 - y0
    if (x0 < gx) gx = x0
    if (y0 < gy) gy = y0
    if (x0 > hx) hx = x0
    if (y0 > hy) hy = y0
  }
  // buckets `big` px wide by each box's corner: two boxes that overlap sit in the same or a neighbouring bucket
  const cols = Math.floor((hx - gx) / big) + 1, rows = Math.floor((hy - gy) / big) + 1
  if (!(cols * rows <= 1 << 22)) { const p = makePath(); for (let k = 0; k < len; k++) trace(p, idx[from + k]); paths[0] = p; paths.length = 1; return paths }
  if (head.length < cols * rows) head = new Int32Array(cols * rows)
  head.fill(-1, 0, cols * rows)
  for (let k = 0; k < len; k++) {
    parent[k] = k; size[k] = 1
    const o = k * 4, x0 = box[o], y0 = box[o + 1], x1 = box[o + 2], y1 = box[o + 3]
    const c = Math.floor((x0 - gx) / big), r = Math.floor((y0 - gy) / big)
    // `a`: k's cluster root so far (k is the newest dot, so it starts as its own root)
    let a = k
    for (let rr = r > 0 ? r - 1 : 0, re = r + 1 < rows ? r + 1 : r; rr <= re; rr++) for (let cc = c > 0 ? c - 1 : 0, ce = c + 1 < cols ? c + 1 : c; cc <= ce; cc++) {
      for (let j = head[rr * cols + cc]; j >= 0; j = next[j]) {
        const q = j * 4
        if (x0 >= box[q + 2] || box[q] >= x1 || y0 >= box[q + 3] || box[q + 1] >= y1) continue
        let b = j
        while (parent[b] !== b) { parent[b] = parent[parent[b]]; b = parent[b] }
        if (a === b) continue
        if (size[a] < size[b]) { parent[a] = b; size[b] += size[a]; a = b } else { parent[b] = a; size[a] += size[b] }
      }
    }
    next[k] = head[r * cols + c]; head[r * cols + c] = k
  }
  // clusters to fills in dot order (a cluster's first dot), `chunk` dots a fill; a cluster is never cut
  fillOf.fill(-1, 0, len)
  let filled = chunk, n = 0
  for (let k = 0; k < len; k++) {
    const top = root(k)
    if (fillOf[top] < 0) {
      if (filled >= chunk) { paths[n++] = makePath(); filled = 0 }
      fillOf[top] = n - 1; filled += size[top]
    }
    trace(paths[fillOf[top]], idx[from + k])
  }
  paths.length = n
  return paths
}
