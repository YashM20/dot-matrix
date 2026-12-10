/**
 * Flow-Lenia (Plantec, Hamon, Etcheverry, Oudeyer, Moulin-Frier and Chan, 2023), written from the published math:
 * a Lenia whose growth field moves matter instead of making or destroying it, so the total mass never changes.
 *
 *   K_i(x) = σ(−10 (D − 1)) · Σ_j b_ij exp(−(D − a_ij)² / w_ij),  D = |x| / (r_i R),  normalised to Σ_x K_i = 1
 *   G_i(u) = 2 exp(−(u − m_i)² / (2 s_i²)) − 1                     growth, in [−1, 1]
 *   U = Σ_i h_i G_i(K_i ∗ A)                                        the affinity map
 *   α = clip((A / θ_A)ⁿ, 0, 1),  F = (1 − α) ∇U − α ∇A               flow: up the affinity, down the crowding
 *   μ(x) = x + clip(dt F(x), −(dd − σ), dd − σ)                      where each cell's mass goes
 *   A′(x) = Σ_y A(y) · |[x ± ½] ∩ [μ(y) ± σ]| / (2σ)²                reintegration tracking: a square of side 2σ
 *
 * The overlaps of each square with the cells it lands on add up to its whole area, so Σ A′ = Σ A (to rounding: the
 * state is Float32). One channel, a torus of n × n cells (n a power of two), the convolutions by FFT (fft.ts, two
 * kernels per inverse transform), ∇ by the 3 × 3 Sobel stencil as in the reference code. The reintegration scatters
 * each cell's square into at most 3 × 3 cells in cell order, so a step is a fixed sequence of +, ×, ÷ and `dexp` on
 * doubles: bit-identical across engines. Scratch is allocated once; a step allocates nothing.
 */
import { dexp } from '../noise/dmath'
import { createFft2, fft2, type Fft2 } from './fft'

export interface FlowKernel {
  /** Reach as a fraction of R, the rings' centres (fractions of the reach), their weights and widths. */
  r: number; a: readonly number[]; b: readonly number[]; w: readonly number[]
  /** Growth centre and width, and this kernel's weight in U. */
  m: number; s: number; h: number
}
export interface FlowLeniaParams {
  /** Kernel radius scale, cells. */
  R: number
  kernels: readonly FlowKernel[]
  /** Time step, the critical mass θ_A and its exponent n, the most a cell's mass can move (cells), the square's half side. */
  dt: number; thetaA: number; nA: number; dd: number; sigma: number
}

export interface FlowLenia {
  n: number
  params: FlowLeniaParams
  fft: Fft2
  /** Each kernel's spectrum. */
  kr: Float64Array[]; ki: Float64Array[]
  /** Each kernel's growth G over [m − 6.5 s, m + 6.5 s] (GTAB + 2 samples, read with linear interpolation). */
  gTab: Float64Array[]
  /** Scratch: A's spectrum, a transform buffer, U, the reintegrated mass. */
  ar: Float64Array; ai: Float64Array; re: Float64Array; im: Float64Array; U: Float64Array; next: Float64Array
}

const sigmoid = (x: number) => 1 / (1 + dexp(-x))

/** A solver for an n × n torus. */
export function createFlowLenia(n: number, params: FlowLeniaParams): FlowLenia {
  const fft = createFft2(n), N = n * n, f = () => new Float64Array(N)
  const kr: Float64Array[] = [], ki: Float64Array[] = []
  for (const k of params.kernels) {
    const re = f(), im = f(), reach = params.R * k.r
    let sum = 0
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = x < n / 2 ? x : x - n, dy = y < n / 2 ? y : y - n, D = Math.sqrt(dx * dx + dy * dy) / reach
      let v = 0
      for (let j = 0; j < k.a.length; j++) { const z = D - k.a[j]; v += k.b[j] * dexp(-(z * z) / k.w[j]) }
      v *= sigmoid(-10 * (D - 1))
      re[y * n + x] = v; sum += v
    }
    for (let i = 0; i < N; i++) re[i] /= sum
    fft2(fft, re, im)
    kr.push(re); ki.push(im)
  }
  const gTab = params.kernels.map(k => Float64Array.from({ length: GTAB + 2 }, (_, i) => flowGrowth(k.m + GW * k.s * (2 * i / GTAB - 1), k.m, k.s)))
  return { n, params, fft, kr, ki, gTab, ar: f(), ai: f(), re: f(), im: f(), U: f(), next: f() }
}

/** Growth table size, and its half width in s: past 6.5 s from m the bell is below 1e-9, so G is −1 there. */
const GTAB = 1024, GW = 6.5
/** G(u) = 2 exp(−(u − m)² / (2 s²)) − 1, exactly. */
export const flowGrowth = (u: number, m: number, s: number) => { const z = (u - m) / s; return 2 * dexp(-.5 * z * z) - 1 }
/** G(u) from kernel k's table (−1 off it); interpolation error below 5e-5. */
function growthAt(tab: Float64Array, k: FlowKernel, u: number): number {
  const a = ((u - k.m) / (GW * k.s) + 1) * (GTAB / 2)
  if (a <= 0 || a >= GTAB) return -1
  const i = a | 0
  return tab[i] + (tab[i + 1] - tab[i]) * (a - i)
}

/** U, the affinity map, of the mass at `s[off …]` (into `L.U`). */
export function flowAffinity(L: FlowLenia, s: Float32Array, off: number): void {
  const { n, fft, kr, ki, ar, ai, re, im, U } = L, N = n * n, ks = L.params.kernels
  for (let i = 0; i < N; i++) { ar[i] = s[off + i]; ai[i] = 0 }
  fft2(fft, ar, ai)
  U.fill(0)
  // two real convolutions per inverse transform: IFFT(P + iQ) = p + iq when p and q are real
  for (let k = 0; k < ks.length; k += 2) {
    const two = k + 1 < ks.length, pr = kr[k], pi = ki[k], qr = two ? kr[k + 1] : pr, qi = two ? ki[k + 1] : pi
    for (let i = 0; i < N; i++) {
      const Pr = ar[i] * pr[i] - ai[i] * pi[i], Pi = ar[i] * pi[i] + ai[i] * pr[i]
      if (two) { const Qr = ar[i] * qr[i] - ai[i] * qi[i], Qi = ar[i] * qi[i] + ai[i] * qr[i]; re[i] = Pr - Qi; im[i] = Pi + Qr } else { re[i] = Pr; im[i] = Pi }
    }
    fft2(fft, re, im, true)
    const a = ks[k], b = two ? ks[k + 1] : a, ga = L.gTab[k], gb = two ? L.gTab[k + 1] : ga
    for (let i = 0; i < N; i++) {
      U[i] += a.h * growthAt(ga, a, re[i])
      if (two) U[i] += b.h * growthAt(gb, b, im[i])
    }
  }
}

/**
 * One step in place on the n × n mass grid at `s[off …]`. Returns the largest displacement this step (cells), a
 * read-out for checks.
 */
export function flowStep(L: FlowLenia, s: Float32Array, off: number): number {
  flowAffinity(L, s, off)
  const { n, U, next } = L, { dt, thetaA, nA, dd, sigma } = L.params, lim = dd - sigma, N = n * n, m = n - 1
  const inv = 1 / (4 * sigma * sigma)
  next.fill(0)
  let most = 0
  for (let y = 0; y < n; y++) {
    const yu = ((y + m) & m) * n, yc = y * n, yd = ((y + 1) & m) * n
    for (let x = 0; x < n; x++) {
      const c = yc + x, mass = s[off + c]
      if (mass <= 0) continue
      const xl = (x + m) & m, xr = (x + 1) & m
      // Sobel: the x and y gradients of U and of A (unnormalised, as in the reference code)
      const ux = U[yu + xr] + 2 * U[yc + xr] + U[yd + xr] - U[yu + xl] - 2 * U[yc + xl] - U[yd + xl]
      const uy = U[yd + xl] + 2 * U[yd + x] + U[yd + xr] - U[yu + xl] - 2 * U[yu + x] - U[yu + xr]
      const ax = s[off + yu + xr] + 2 * s[off + yc + xr] + s[off + yd + xr] - s[off + yu + xl] - 2 * s[off + yc + xl] - s[off + yd + xl]
      const ay = s[off + yd + xl] + 2 * s[off + yd + x] + s[off + yd + xr] - s[off + yu + xl] - 2 * s[off + yu + x] - s[off + yu + xr]
      let al = mass / thetaA
      al = al >= 1 ? 1 : nA === 2 ? al * al : intPow(al, nA)
      let dx = dt * ((1 - al) * ux - al * ax), dy = dt * ((1 - al) * uy - al * ay)
      dx = dx < -lim ? -lim : dx > lim ? lim : dx; dy = dy < -lim ? -lim : dy > lim ? lim : dy
      const d = dx * dx + dy * dy
      if (d > most) most = d
      // the square [μ ± σ] over the cells it overlaps (cell j spans [j − ½, j + ½])
      const x0 = x + dx - sigma, x1 = x + dx + sigma, y0 = y + dy - sigma, y1 = y + dy + sigma
      const jx0 = Math.floor(x0 + .5), jx1 = Math.floor(x1 + .5), jy0 = Math.floor(y0 + .5), jy1 = Math.floor(y1 + .5)
      const k = mass * inv
      for (let jy = jy0; jy <= jy1; jy++) {
        const oy = (jy + .5 < y1 ? jy + .5 : y1) - (jy - .5 > y0 ? jy - .5 : y0)
        if (oy <= 0) continue
        const row = (((jy % n) + n) % n) * n, ky = k * oy
        for (let jx = jx0; jx <= jx1; jx++) {
          const ox = (jx + .5 < x1 ? jx + .5 : x1) - (jx - .5 > x0 ? jx - .5 : x0)
          if (ox > 0) next[row + (((jx % n) + n) % n)] += ky * ox
        }
      }
    }
  }
  for (let i = 0; i < N; i++) s[off + i] = next[i]
  return Math.sqrt(most)
}
const intPow = (x: number, k: number) => { let r = 1; for (let i = 0; i < k; i++) r *= x; return r }

/** Total mass of the grid at `s[off …]` (summed in double, cell order). */
export function flowMass(s: Float32Array, off: number, n: number): number {
  let m = 0
  for (let i = 0; i < n * n; i++) m += s[off + i]
  return m
}

/**
 * Add a blob of total mass `mass` centred at (x, y) (cells, on the torus): a smooth bump (1 − d²/r²)² of radius `r`,
 * scaled so its cells sum to `mass` exactly in double. Returns the mass added.
 */
export function flowDrop(s: Float32Array, off: number, n: number, x: number, y: number, r: number, mass: number): number {
  let sum = 0
  const i0 = Math.ceil(x - r), i1 = Math.floor(x + r), j0 = Math.ceil(y - r), j1 = Math.floor(y + r), r2 = r * r
  const w = (i: number, j: number) => { const d = ((i - x) * (i - x) + (j - y) * (j - y)) / r2; return d < 1 ? (1 - d) * (1 - d) : 0 }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) sum += w(i, j)
  if (sum <= 0) return 0
  const k = mass / sum
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const v = w(i, j)
    if (v > 0) s[off + (((j % n) + n) % n) * n + (((i % n) + n) % n)] += k * v
  }
  return mass
}
