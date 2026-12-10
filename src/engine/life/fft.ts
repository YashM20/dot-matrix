/**
 * A small 2D FFT for periodic convolution on a square power-of-two grid (Flow-Lenia's kernels, flowLenia.ts).
 * Iterative radix-2 Cooley-Tukey on split re / im Float64Arrays, by rows with a transpose between, in place. Twiddles come from
 * `dsin` / `dcos` once at creation and the butterflies use only + and ×, in a fixed order, so a transform is
 * bit-identical in every engine. The inverse is unscaled until `fft2(…, true)` divides by N² at the end.
 */
import { dcos, dsin } from '../noise/dmath'

export interface Fft2 {
  n: number
  /** Bit-reversal permutation and the twiddles e^{-2πik/n}, k < n/2. */
  rev: Int32Array; wr: Float64Array; wi: Float64Array
}

export function createFft2(n: number): Fft2 {
  if (n < 2 || (n & (n - 1)) !== 0) throw new Error(`fft: n must be a power of two (got ${n})`)
  let bits = 0
  while ((1 << bits) < n) bits++
  const rev = new Int32Array(n)
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r }
  const wr = new Float64Array(n / 2), wi = new Float64Array(n / 2)
  for (let k = 0; k < n / 2; k++) { const a = (-2 * Math.PI * k) / n; wr[k] = dcos(a); wi[k] = dsin(a) }
  return { n, rev, wr, wi }
}

/** One length-n transform of the row starting at `o` (inverse: conjugate twiddles). */
function row(f: Fft2, re: Float64Array, im: Float64Array, o: number, inv: boolean) {
  const { n, rev, wr, wi } = f
  for (let i = 0; i < n; i++) {
    const j = rev[i]
    if (j > i) {
      const a = o + i, b = o + j
      let t = re[a]; re[a] = re[b]; re[b] = t
      t = im[a]; im[a] = im[b]; im[b] = t
    }
  }
  const sign = inv ? -1 : 1
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size
    for (let k = 0, w = 0; k < half; k++, w += step) {
      const cr = wr[w], ci = sign * wi[w]
      for (let a = o + k; a < o + n; a += size) {
        const b = a + half, br = re[b], bi = im[b]
        const xr = br * cr - bi * ci, xi = br * ci + bi * cr
        re[b] = re[a] - xr; im[b] = im[a] - xi
        re[a] += xr; im[a] += xi
      }
    }
  }
}
/** Transpose an n × n grid in place. */
function transpose(n: number, a: Float64Array) {
  for (let y = 0; y < n; y++) for (let x = y + 1; x < n; x++) { const i = y * n + x, j = x * n + y, t = a[i]; a[i] = a[j]; a[j] = t }
}

/**
 * 2D transform in place of an n × n grid (row-major): rows, a transpose, rows again. The spectrum comes out
 * transposed, which a convolution doesn't mind as long as both factors are made this way; the inverse undoes the
 * transpose. `inv` runs the inverse and divides by n².
 */
export function fft2(f: Fft2, re: Float64Array, im: Float64Array, inv = false): void {
  const n = f.n
  for (let y = 0; y < n; y++) row(f, re, im, y * n, inv)
  transpose(n, re); transpose(n, im)
  for (let y = 0; y < n; y++) row(f, re, im, y * n, inv)
  if (inv) { const k = 1 / (n * n); for (let i = 0; i < n * n; i++) { re[i] *= k; im[i] *= k } }
}
