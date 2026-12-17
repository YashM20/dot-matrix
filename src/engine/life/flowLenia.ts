/**
 * Flow-Lenia (Plantec, Hamon, Etcheverry, Oudeyer, Moulin-Frier and Chan, 2023), written from the published math:
 * a Lenia whose growth field moves matter instead of making or destroying it, so a step never changes the total mass.
 *
 *   K_i(x) = σ(−10 (D − 1)) · Σ_j b_ij exp(−(D − a_ij)² / w_ij),  D = |x| / (r_i R),  normalised to Σ_x K_i = 1
 *   G_i(u) = 2 exp(−(u − m_i)² / (2 s_i²)) − 1                     growth, in [−1, 1]
 *   U = Σ_i h_i G_i(K_i ∗ A)                                        the affinity map
 *   α = clip((A / θ_A)², 0, 1),  F = (1 − α) ∇U − α ∇A               flow: up the affinity, down the crowding
 *   μ(x) = x + dt F(x)                                               where each cell's mass goes
 *   A′(x) = Σ_y A(y) · |[x ± ½] ∩ [μ(y) ± σ]| / (2σ)²                reintegration tracking: a square of side 2σ
 *
 * The overlaps of each square with the cells it lands on add up to its whole area, so Σ A′ = Σ A (to rounding: the
 * state is Float32). Grids are tori of n × n cells (n a power of two) with the convolutions done by FFT (fft.ts, two
 * kernels per inverse transform), and ∇ is the 3 × 3 Sobel stencil, unnormalised. The scatter runs in cell order, so
 * a step is a fixed sequence of +, ×, ÷ and `dexp` on doubles, bit-identical across engines. Scratch is allocated once.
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
  /** Time step, and the critical mass θ_A past which crowding wins over affinity. */
  dt: number; thetaA: number
  /** The reintegration square's half side, and the most a cell's mass can move in a step (cells). */
  sigma: number; reach: number
}

export interface FlowLenia {
  n: number
  params: FlowLeniaParams
  fft: Fft2
  /** The tank: an affinity added to U (walls are low), and a current added to every step's displacement (cells). */
  bias: Float64Array; cx: Float64Array; cy: Float64Array
  /** Each kernel's spectrum, and its growth G over m ± GW·s (GTAB + 2 samples, read with linear interpolation). */
  kr: Float64Array[]; ki: Float64Array[]; gTab: Float64Array[]
  /** Scratch: A's spectrum, a transform buffer, U, the displacement, the reintegrated mass. */
  ar: Float64Array; ai: Float64Array; re: Float64Array; im: Float64Array; U: Float64Array
  dx: Float64Array; dy: Float64Array; next: Float64Array
}

/** Growth table size, and its half width in s: past 6.5 s from m the bell is below 1e-9, so G is −1 there. */
const GTAB = 1024, GW = 6.5

/** G(u) = 2 exp(−(u − m)² / (2 s²)) − 1. */
export const flowGrowth = (u: number, m: number, s: number) => { const z = (u - m) / s; return 2 * dexp(-.5 * z * z) - 1 }

/** A solver for an n × n torus, with no walls and still water until `bias`, `cx` and `cy` are filled. */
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
      v /= 1 + dexp(10 * (D - 1))
      re[y * n + x] = v; sum += v
    }
    for (let i = 0; i < N; i++) re[i] /= sum
    fft2(fft, re, im)
    kr.push(re); ki.push(im)
  }
  const gTab = params.kernels.map(k => Float64Array.from({ length: GTAB + 2 }, (_, i) => flowGrowth(k.m + GW * k.s * (2 * i / GTAB - 1), k.m, k.s)))
  return { n, params, fft, kr, ki, gTab, bias: f(), cx: f(), cy: f(), ar: f(), ai: f(), re: f(), im: f(), U: f(), dx: f(), dy: f(), next: f() }
}

/** U += h · G(u) for every cell, G read from kernel k's table (−1 off it; interpolation error below 5e-5). */
function addGrowth(L: FlowLenia, k: number, conv: Float64Array): void {
  const { m, s, h } = L.params.kernels[k], tab = L.gTab[k], U = L.U, scale = GTAB / (2 * GW * s), lo = m - GW * s
  for (let i = 0; i < U.length; i++) {
    const a = (conv[i] - lo) * scale
    if (a <= 0 || a >= GTAB) { U[i] -= h; continue }
    const j = a | 0
    U[i] += h * (tab[j] + (tab[j + 1] - tab[j]) * (a - j))
  }
}

/** U, the affinity map, of the mass at `s[off …]`, the tank's bias included (into `L.U`). */
export function flowAffinity(L: FlowLenia, s: Float32Array, off: number): void {
  const { n, fft, kr, ki, ar, ai, re, im, U } = L, N = n * n, count = kr.length
  for (let i = 0; i < N; i++) { ar[i] = s[off + i]; ai[i] = 0 }
  fft2(fft, ar, ai)
  U.set(L.bias)
  // two real convolutions per inverse transform: IFFT(P + iQ) = p + iq when p and q are real
  for (let k = 0; k < count; k += 2) {
    const two = k + 1 < count, pr = kr[k], pi = ki[k], qr = two ? kr[k + 1] : pr, qi = two ? ki[k + 1] : pi
    for (let i = 0; i < N; i++) {
      const Ar = ar[i], Ai = ai[i], Pr = Ar * pr[i] - Ai * pi[i], Pi = Ar * pi[i] + Ai * pr[i]
      if (two) { re[i] = Pr - (Ar * qi[i] + Ai * qr[i]); im[i] = Pi + (Ar * qr[i] - Ai * qi[i]) } else { re[i] = Pr; im[i] = Pi }
    }
    fft2(fft, re, im, true)
    addGrowth(L, k, re)
    if (two) addGrowth(L, k + 1, im)
  }
}

/** Where each cell's mass goes this step (into `L.dx`, `L.dy`): dt · F plus the tank's current, clipped to the reach. */
export function flowDisplace(L: FlowLenia, s: Float32Array, off: number): void {
  const { n, U, cx, cy } = L, { dt, thetaA, reach } = L.params, m = n - 1
  const clip = (v: number) => (v < -reach ? -reach : v > reach ? reach : v)
  for (let y = 0; y < n; y++) {
    const u = ((y + m) & m) * n, c = y * n, d = ((y + 1) & m) * n
    for (let x = 0; x < n; x++) {
      const i = c + x, mass = s[off + i]
      if (mass <= 0) continue
      const l = (x + m) & m, r = (x + 1) & m, o = off
      const ux = U[u + r] + 2 * U[c + r] + U[d + r] - U[u + l] - 2 * U[c + l] - U[d + l]
      const uy = U[d + l] + 2 * U[d + x] + U[d + r] - U[u + l] - 2 * U[u + x] - U[u + r]
      const ax = s[o + u + r] + 2 * s[o + c + r] + s[o + d + r] - s[o + u + l] - 2 * s[o + c + l] - s[o + d + l]
      const ay = s[o + d + l] + 2 * s[o + d + x] + s[o + d + r] - s[o + u + l] - 2 * s[o + u + x] - s[o + u + r]
      const q = mass / thetaA, al = q >= 1 ? 1 : q * q
      L.dx[i] = clip(dt * ((1 - al) * ux - al * ax) + cx[i])
      L.dy[i] = clip(dt * ((1 - al) * uy - al * ay) + cy[i])
    }
  }
}

/**
 * Reintegration tracking: move the mass at `s[off …]` by `L.dx`, `L.dy`, in place. Each cell's mass spreads evenly
 * over the square [μ ± σ] and lands in the cells it overlaps (cell j spans [j − ½, j + ½]), at most 3 × 3 for σ < 1.
 */
export function flowTransport(L: FlowLenia, s: Float32Array, off: number, sigma = L.params.sigma): void {
  const { n, dx, dy, next } = L, m = n - 1, inv = 1 / (4 * sigma * sigma)
  next.fill(0)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, mass = s[off + i]
    if (mass <= 0) continue
    const px = x + dx[i] + .5, py = y + dy[i] + .5, x0 = px - sigma, x1 = px + sigma, y0 = py - sigma, y1 = py + sigma
    const jx0 = Math.floor(x0), jx1 = Math.floor(x1), jy0 = Math.floor(y0), jy1 = Math.floor(y1), k = mass * inv
    for (let jy = jy0; jy <= jy1; jy++) {
      const ky = k * ((jy + 1 < y1 ? jy + 1 : y1) - (jy > y0 ? jy : y0)), row = (jy & m) * n
      for (let jx = jx0; jx <= jx1; jx++) next[row + (jx & m)] += ky * ((jx + 1 < x1 ? jx + 1 : x1) - (jx > x0 ? jx : x0))
    }
  }
  for (let i = 0; i < next.length; i++) s[off + i] = next[i]
}

/** One step in place on the mass at `s[off …]`; `tag` is a second grid that rides along (a part of the same mass). */
export function flowStep(L: FlowLenia, s: Float32Array, off: number, tag?: number): void {
  flowAffinity(L, s, off)
  flowDisplace(L, s, off)
  flowTransport(L, s, off)
  if (tag !== undefined) flowTransport(L, s, tag)
}

/** Total mass of the grid at `s[off …]` (summed in double, cell order). */
export function flowMass(s: Float32Array, off: number, n: number): number {
  let m = 0
  for (let i = 0; i < n * n; i++) m += s[off + i]
  return m
}
