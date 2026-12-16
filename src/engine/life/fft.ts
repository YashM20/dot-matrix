/**
 * A small 2D FFT for periodic convolution on a square power-of-two grid (Flow-Lenia's kernels, flowLenia.ts).
 * Iterative radix-2 Cooley-Tukey on split re / im Float64Arrays, in place. One pass transforms every column at once:
 * each butterfly runs along two whole rows with one fixed twiddle, so the inner loop is a straight walk through memory.
 * Twiddles come from `dsin` / `dcos` once at creation and the butterflies use only + and ×, in a fixed order, so a
 * transform is bit-identical in every engine.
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

function swapRows(n: number, a: Float64Array, i: number, j: number) {
  for (let x = 0, p = i * n, q = j * n; x < n; x++, p++, q++) { const t = a[p]; a[p] = a[q]; a[q] = t }
}
/** One butterfly along rows p and q (their offsets), with the twiddle (c, s). */
function butterfly(n: number, re: Float64Array, im: Float64Array, p: number, q: number, c: number, s: number) {
  for (const end = p + n; p < end; p++, q++) {
    const br = re[q], bi = im[q], xr = br * c - bi * s, xi = br * s + bi * c, ar = re[p], ai = im[p]
    re[q] = ar - xr; im[q] = ai - xi; re[p] = ar + xr; im[p] = ai + xi
  }
}
/** The butterfly with twiddle 1 (most of the early stages). */
function butterfly1(n: number, re: Float64Array, im: Float64Array, p: number, q: number) {
  for (const end = p + n; p < end; p++, q++) {
    const br = re[q], bi = im[q], ar = re[p], ai = im[p]
    re[q] = ar - br; im[q] = ai - bi; re[p] = ar + br; im[p] = ai + bi
  }
}
/** A length-n transform of every column (inverse: conjugate twiddles, unscaled). */
function columns(f: Fft2, re: Float64Array, im: Float64Array, inv: boolean) {
  const { n, rev, wr, wi } = f
  for (let i = 0; i < n; i++) if (rev[i] > i) { swapRows(n, re, i, rev[i]); swapRows(n, im, i, rev[i]) }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size
    for (let a = 0; a < n; a += size) {
      butterfly1(n, re, im, a * n, (a + half) * n)
      for (let k = 1; k < half; k++) butterfly(n, re, im, (a + k) * n, (a + k + half) * n, wr[k * step], inv ? -wi[k * step] : wi[k * step])
    }
  }
}
function transpose(n: number, a: Float64Array) {
  for (let y = 0; y < n; y++) for (let x = y + 1; x < n; x++) { const i = y * n + x, j = x * n + y, t = a[i]; a[i] = a[j]; a[j] = t }
}

/**
 * 2D transform in place of an n × n grid (row-major): columns, a transpose, columns again. The spectrum comes out
 * transposed, which a convolution doesn't mind as long as both factors are made this way; the inverse undoes it.
 * `inv` runs the inverse and divides by n².
 */
export function fft2(f: Fft2, re: Float64Array, im: Float64Array, inv = false): void {
  const { n } = f
  columns(f, re, im, inv)
  transpose(n, re); transpose(n, im)
  columns(f, re, im, inv)
  if (inv) { const k = 1 / (n * n); for (let i = 0; i < re.length; i++) { re[i] *= k; im[i] *= k } }
}
