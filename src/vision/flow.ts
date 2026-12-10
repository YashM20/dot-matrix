/**
 * Dense optical flow (Horn & Schunck, "Determining optical flow", AI 17, 1981) on a small luma grid, for the pond's
 * senses (#22, docs/living-matter/X-advanced.md #9). It tells which way things move, where `silhouette.ts` only says
 * that they moved.
 *
 *   gradients  I_x, I_y, I_t from the 2×2×2 cube of the last two frames (HS §7), each frame normalised to its own
 *              mean and spread first, so an exposure or gain step is not read as motion
 *   iterate    u = ū − I_x·(I_x ū + I_y v̄ + I_t) / (α² + I_x² + I_y²), v likewise; ū, v̄ the HS neighbour mean
 *              (edges 1/6, corners 1/12), Gauss–Seidel in place, warm-started from the last frame's flow at half
 *   gate       a cell moves when |w| > τ, |I_t| beats the frame's own noise (k × the median |I_t|) and at least 4 of
 *              its 3×3 pass too, so a still camera's sensor noise (speckle) never turns into motion
 *
 * Flow is in grid cells per pushed frame, x right, y down. Pure TypeScript, no allocation per frame; about
 * 2k cells × 12 iterations, well under a millisecond.
 */

export interface FlowOptions {
  /** Smoothness weight α (HS's α), in the normalised luma (z-score × 50, about 0..255 luma's spread). */
  alpha?: number
  /** Gauss–Seidel iterations per frame. */
  iters?: number
  /** Least |w| (cells per frame) that counts as motion. */
  tau?: number
  /** |I_t| must beat this many times the frame's median |I_t| (and `minIt`) for a cell to count. */
  noiseK?: number
  /** Floor for the |I_t| gate, normalised luma. */
  minIt?: number
}

/** One moving cell: grid position, its flow (cells per frame) and |w|. */
export interface FlowCell { x: number; y: number; u: number; v: number; mag: number }

export interface Flow {
  readonly w: number
  readonly h: number
  /** Flow of the last frame, cells per frame. */
  readonly u: Float32Array
  readonly v: Float32Array
  /** 1 where the last frame moved (|w| > τ and |I_t| over the noise gate). */
  readonly moving: Uint8Array
  /** Fraction of cells that moved in the last frame. */
  readonly energy: number
  /** Push one luma frame (0..1, `w`×`h`). The first frame only primes. */
  push(luma: ArrayLike<number>): void
  /** Up to `max` moving cells, strongest first, at least `gap` cells apart. */
  strongest(max: number, gap?: number, out?: FlowCell[]): FlowCell[]
  reset(): void
}

export function createFlow(w: number, h: number, opts: FlowOptions = {}): Flow {
  const { alpha = 1.5, iters = 12, tau = .35, noiseK = 4, minIt = 6 } = opts
  const n = w * h, a2 = alpha * alpha
  const prev = new Float32Array(n), cur = new Float32Array(n)
  const ix = new Float32Array(n), iy = new Float32Array(n), it = new Float32Array(n), den = new Float32Array(n)
  const u = new Float32Array(n), v = new Float32Array(n), moving = new Uint8Array(n)
  const hist = new Uint32Array(64)
  let primed = false, energy = 0

  /** Frame into `dst` as a z-score × 50 (about the spread of 0..255 luma), so exposure and gain steps cancel. */
  const load = (src: ArrayLike<number>, dst: Float32Array) => {
    let m = 0, q = 0
    for (let i = 0; i < n; i++) m += src[i]
    m /= n
    for (let i = 0; i < n; i++) { const d = src[i] - m; q += d * d }
    const k = 50 / Math.max(.02, Math.sqrt(q / n))
    for (let i = 0; i < n; i++) dst[i] = (src[i] - m) * k
  }

  const flow: Flow = {
    w, h, u, v, moving,
    get energy() { return energy },
    push(luma) {
      if (!primed) { load(luma, prev); primed = true; u.fill(0); v.fill(0); moving.fill(0); energy = 0; return }
      load(luma, cur)
      // HS §7: each derivative is the mean of four first differences over the 2×2×2 cube (edges clamp)
      hist.fill(0)
      for (let y = 0; y < h; y++) {
        const y1 = y < h - 1 ? y + 1 : y
        for (let x = 0; x < w; x++) {
          const x1 = x < w - 1 ? x + 1 : x, i = y * w + x, r = y * w + x1, d = y1 * w + x, rd = y1 * w + x1
          ix[i] = .25 * (prev[r] - prev[i] + prev[rd] - prev[d] + cur[r] - cur[i] + cur[rd] - cur[d])
          iy[i] = .25 * (prev[d] - prev[i] + prev[rd] - prev[r] + cur[d] - cur[i] + cur[rd] - cur[r])
          it[i] = .25 * (cur[i] - prev[i] + cur[r] - prev[r] + cur[d] - prev[d] + cur[rd] - prev[rd])
          den[i] = 1 / (a2 + ix[i] * ix[i] + iy[i] * iy[i])
          hist[Math.min(63, Math.abs(it[i]) | 0)]++
        }
      }
      // the frame's noise: the median |I_t| (a hand covers well under half the frame)
      let med = 63
      for (let b = 0, c = 0; b < 64; b++) { c += hist[b]; if (c >= n / 2) { med = b + .5; break } }
      const gate = Math.max(minIt, noiseK * med)
      // warm start: last frame's flow at half, so a stopped hand fades instead of lingering
      // (tiny values flush to 0: denormal floats make every later iteration many times slower)
      for (let i = 0; i < n; i++) { const a = u[i] * .5, b = v[i] * .5; u[i] = a > 1e-6 || a < -1e-6 ? a : 0; v[i] = b > 1e-6 || b < -1e-6 ? b : 0 }
      for (let k = 0; k < iters; k++) {
        for (let y = 0; y < h; y++) {
          const ym = y > 0 ? y - 1 : y, yp = y < h - 1 ? y + 1 : y
          for (let x = 0; x < w; x++) {
            const xm = x > 0 ? x - 1 : x, xp = x < w - 1 ? x + 1 : x, i = y * w + x
            const a = ym * w, b = y * w, c = yp * w
            const ub = (u[a + x] + u[b + xm] + u[b + xp] + u[c + x]) / 6 + (u[a + xm] + u[a + xp] + u[c + xm] + u[c + xp]) / 12
            const vb = (v[a + x] + v[b + xm] + v[b + xp] + v[c + x]) / 6 + (v[a + xm] + v[a + xp] + v[c + xm] + v[c + xp]) / 12
            const t = (ix[i] * ub + iy[i] * vb + it[i]) * den[i]
            u[i] = ub - ix[i] * t; v[i] = vb - iy[i] * t
          }
        }
      }
      // raw gate into `den` (free now), then keep only cells with at least 4 of their 3×3 over it: noise is speckle,
      // a hand is a patch
      for (let i = 0; i < n; i++) den[i] = Math.abs(it[i]) > gate && u[i] * u[i] + v[i] * v[i] > tau * tau ? 1 : 0
      let m = 0
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let c = 0
        for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w) c += den[yy * w + xx] } }
        const i = y * w + x, on = den[i] && c >= 4 ? 1 : 0
        moving[i] = on; m += on
      }
      energy = m / n
      prev.set(cur)
    },
    strongest(max, gap = 4, out = []) {
      out.length = 0
      for (let i = 0; i < n; i++) {
        if (!moving[i]) continue
        const x = i % w, y = (i - x) / w, mag = Math.sqrt(u[i] * u[i] + v[i] * v[i])
        // keep the strongest `max`, none within `gap` of a stronger one
        let near = -1
        for (let k = 0; k < out.length; k++) if (Math.abs(out[k].x - x) < gap && Math.abs(out[k].y - y) < gap) { near = k; break }
        if (near >= 0) { if (out[near].mag >= mag) continue; out.splice(near, 1) }
        if (out.length >= max && out[out.length - 1].mag >= mag) continue
        let at = out.length
        while (at > 0 && out[at - 1].mag < mag) at--
        out.splice(at, 0, { x, y, u: u[i], v: v[i], mag })
        if (out.length > max) out.pop()
      }
      return out
    },
    reset() { primed = false; u.fill(0); v.fill(0); moving.fill(0); energy = 0 },
  }
  return flow
}

/**
 * Box-average a `cols`-wide luma raster's block from (`x0`, `y0`) into `out` (`w`×`h` cells of `k`×`k`). Returns the
 * summed absolute change from what `out` held before, so a caller can skip a frame the camera has not replaced yet.
 */
export function boxDown(src: ArrayLike<number>, cols: number, x0: number, y0: number, k: number, w: number, h: number, out: Float32Array): number {
  let change = 0
  const inv = 1 / (k * k)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0
    for (let dy = 0; dy < k; dy++) { const row = (y0 + y * k + dy) * cols + x0 + x * k; for (let dx = 0; dx < k; dx++) s += src[row + dx] }
    const i = y * w + x, val = s * inv
    change += Math.abs(val - out[i]); out[i] = val
  }
  return change
}
