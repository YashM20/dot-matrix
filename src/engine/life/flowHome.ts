/**
 * Mass that flows home (the `pond-flow` loop's seam and its heal): carry one mass distribution onto another by moving
 * it, where a blend would fade one out and the other in. The gap between the two is a charge: −∇²ψ = A − T, solved by
 * one FFT (fft.ts), and the mass slides down ψ, away from where there is too much and into where some is missing. Bodies
 * that fused come apart this way, each part going to the nearest empty place. Two grids travel at once, each to its own
 * target, since two real fields fit in one complex transform.
 */
import { dexp } from '../noise/dmath'
import { fft2 } from './fft'
import { flowTransport, type FlowLenia } from './flowLenia'

export interface FlowHome { L: FlowLenia; inv: Float64Array; pr: Float64Array; pi: Float64Array }

/**
 * The solver's scratch, with 1 / |k|² on the n × n torus (the 5-point Laplacian's spectrum). The gap is smoothed over
 * about `blur` cells, so it carries whole bodies and leaves their shape to the Lenia flow; a wider blur moves bigger lumps.
 */
export function createFlowHome(L: FlowLenia, blur: number): FlowHome {
  const n = L.n, inv = new Float64Array(n * n)
  // 2 − 2 cos(2πk/n) is |1 − e^{-2πik/n}|², read off the FFT's own twiddles
  const c = (k: number) => 2 - 2 * (k < n / 2 ? L.fft.wr[k] : -L.fft.wr[k - n / 2])
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (x || y) { const k2 = c(x) + c(y); inv[y * n + x] = dexp(-.5 * blur * blur * k2) / k2 }
  return { L, inv, pr: new Float64Array(n * n), pi: new Float64Array(n * n) }
}

/** Slide `s[off …]` down ψ: `gain` cells per unit of slope, at most `most` cells. */
function slide(h: FlowHome, psi: Float64Array, s: Float32Array, off: number, gain: number, most: number): void {
  const { n, dx, dy } = h.L, m = n - 1
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x
    const gx = gain * .5 * (psi[y * n + ((x + m) & m)] - psi[y * n + ((x + 1) & m)])
    const gy = gain * .5 * (psi[((y + m) & m) * n + x] - psi[((y + 1) & m) * n + x])
    const g = Math.sqrt(gx * gx + gy * gy), k = g > most ? most / g : 1
    dx[i] = gx * k; dy[i] = gy * k
  }
  flowTransport(h.L, s, off, .5)
}

/** One homing step: the grids at `a` and `b` of `s` move toward the same grids of `target`. */
export function flowHomeStep(h: FlowHome, s: Float32Array, target: Float32Array, a: number, b: number, gain: number, most: number): void {
  const { pr, pi, inv } = h, { fft } = h.L
  for (let i = 0; i < pr.length; i++) { pr[i] = s[a + i] - target[a + i]; pi[i] = s[b + i] - target[b + i] }
  fft2(fft, pr, pi)
  for (let i = 0; i < pr.length; i++) { pr[i] *= inv[i]; pi[i] *= inv[i] }
  fft2(fft, pr, pi, true)
  slide(h, pr, s, a, gain, most)
  slide(h, pi, s, b, gain, most)
}
