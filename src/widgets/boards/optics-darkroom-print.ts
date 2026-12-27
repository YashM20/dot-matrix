/**
 * OPTICS · the darkroom's print (#917): the viewfinder's scenes (`./optics-scenes.ts`) as a latent image on a sheet of
 * paper, and how that image develops.
 *
 * The sheet is `SW` × `SH` paper cells (one card cell each when it lies flat): a white border round an `IW` × `IH`
 * picture, the viewfinder's window scaled down whole. Each picture cell holds its exposure `E`, read from the scene's
 * luma (3 × 3 samples a cell, a little grain), so that a sheet developed to `u` = 1 shows the scene's tones.
 *
 * Development is a race of silver grains: a cell's density is `1 − exp(−(u·E − θ)^1.5)` of the paper's black, nothing
 * below the threshold θ. A cell that got a lot of light (the scene's shadows) has a big `E` and comes up first; the
 * mid-tones start about three times later and the highlights six, each on its own S curve, so the print is never a
 * plain fade. The paper's black deepens over
 * the last part (contrast builds), and past `u` ≈ 1.4 chemical fog creeps over everything, the border too, until the
 * print goes dark. `u` is the developer's work so far: it starts after the induction time, grows with agitation and
 * varies a little across the sheet (`mottle`, the side that went in first leads).
 *
 * Pure and seeded (no engine-specific Math, `scripts/lib/detLint.ts`); bakes run in slices (`bakeStep`).
 */
import { clamp, hash01, smoothstep } from '../../engine/math'
import { dexp, dlog, dpow } from '../../engine/noise/dmath'
import { scenes } from './optics-scenes'

/** The picture, the border and the whole sheet, in paper cells. */
export const IW = 104, IH = 88, B = 5, SW = IW + 2 * B, SH = IH + 2 * B
/** The viewfinder's window in its card cells (`./optics-view.ts`: columns 1 to 55 of a 2.5-cell lattice). */
const WX = 4, WY = 11.5, WW = 135, WH = 115
/** Darkest density a scene's black asks for (a touch under the paper's own black, so shadows keep a little shape). */
const DSTAR = .995
/** A print: scene k, blurred by `blur` paper cells (a frame shot out of focus), 0 for sharp. */
export interface PrintKey { scene: number; blur: number }
export const keyOf = (p: PrintKey) => `${p.scene}:${p.blur}`

// ── the latent image ──────────────────────────────────────────────────────────
/** Scene luma per picture cell, sharp, per scene; exposure per picture cell, per print. */
const lumas = new Map<number, Float32Array>(), exposures = new Map<string, Float32Array>()
interface Bake { phase: 0 | 1 | 2; row: number; luma: Float32Array; blurred: Float32Array | null; e: Float32Array | null }
const bakes = new Map<string, Bake>()
const SS = [-1 / 3, 0, 1 / 3]
/** Row j of scene k's luma into `out`: 3 × 3 samples a cell, a little grain, the enlarger's falloff to the corners. */
function lumaRow(k: number, out: Float32Array, j: number): void {
  const f = scenes[k].luma, sx = WW / IW, sy = WH / IH
  for (let i = 0; i < IW; i++) {
    let s = 0
    for (const dy of SS) for (const dx of SS) s += clamp(f(WX + (i + .5 + dx) * sx, WY + (j + .5 + dy) * sy))
    const vx = (i - IW / 2) / IW, vy = (j - IH / 2) / IH
    out[j * IW + i] = clamp((s / 9) * (1 - .22 * (vx * vx + vy * vy)) + .035 * (hash01(i, j, 9170 + k) - .5))
  }
}
/** Rows j0 to j1 of a disc blur of radius r (paper cells) of `src` into `out`, edges clamped. */
function blurRows(src: Float32Array, r: number, out: Float32Array, j0: number, j1: number): void {
  const R = Math.ceil(r), taps: number[] = []
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= r * r + .25) taps.push(x, y)
  const n = taps.length / 2
  for (let j = j0; j < j1; j++) for (let i = 0; i < IW; i++) {
    let s = 0
    for (let q = 0; q < taps.length; q += 2) s += src[Math.min(IH - 1, Math.max(0, j + taps[q + 1])) * IW + Math.min(IW - 1, Math.max(0, i + taps[q]))]
    out[j * IW + i] = s / n
  }
}
/**
 * The grains' S curve: density 1 − exp(−(u·E − θ)^GRAIN). Below the threshold θ a grain hasn't started, so a cell with
 * little exposure stays white until the developer has done θ / E: the highlights start late and on their own curve.
 */
const GRAIN = 1.5, THRESHOLD = .3
/** Exposure for luma L: the E that a print developed to u = 1 needs to show L. */
const exposureOf = (L: number) => (L >= 1 ? 0 : THRESHOLD + dpow(-dlog(1 - Math.min(DSTAR, 1 - L)), 1 / GRAIN))
/** Rows a slice does: one row of luma (936 scene samples) or of blur, eleven of exposure; each well under a millisecond. */
const ROWS = 1, EROWS = 11
/** One slice of print p's bake (its scene's luma, then its blur, then the exposure); true while slices remain. */
export function bakeStep(p: PrintKey): boolean {
  const key = keyOf(p)
  if (exposures.has(key)) return false
  let b = bakes.get(key)
  if (!b) {
    const luma = lumas.get(p.scene)
    b = luma ? { phase: p.blur > 0 ? 1 : 2, row: 0, luma, blurred: null, e: null } : { phase: 0, row: 0, luma: new Float32Array(IW * IH), blurred: null, e: null }
    bakes.set(key, b)
  }
  if (b.phase === 0) {
    const end = Math.min(IH, b.row + ROWS)
    for (let j = b.row; j < end; j++) lumaRow(p.scene, b.luma, j)
    b.row = end
    if (b.row < IH) return true
    lumas.set(p.scene, b.luma); b.phase = p.blur > 0 ? 1 : 2; b.row = 0
    return true
  }
  if (b.phase === 1) {
    b.blurred ??= new Float32Array(IW * IH)
    const end = Math.min(IH, b.row + ROWS)
    blurRows(b.luma, p.blur, b.blurred, b.row, end)
    b.row = end
    if (b.row >= IH) { b.phase = 2; b.row = 0 }
    return true
  }
  const src = p.blur > 0 ? b.blurred! : b.luma, e = (b.e ??= new Float32Array(IW * IH)), end = Math.min(IH, b.row + EROWS)
  for (let i = b.row * IW; i < end * IW; i++) e[i] = exposureOf(src[i])
  b.row = end
  if (b.row < IH) return true
  exposures.set(key, e); bakes.delete(key)
  return false
}
export const isBaked = (p: PrintKey) => exposures.has(keyOf(p))
/** Print p's exposure, baked now if it isn't yet. */
export function exposureMap(p: PrintKey): Float32Array {
  while (bakeStep(p));
  return exposures.get(keyOf(p))!
}

// ── development ───────────────────────────────────────────────────────────────
/** The mottle across the sheet, −.5 to .5: soft blotches and streaks, the same for every sheet. */
export const mottle = new Float32Array(SW * SH)
/** The mottle and the curves below, filled on first use: a page whose darkroom draws in the worker never pays for them. */
let ready = false
function tables(): void {
  ready = true
  // value noise in two octaves: each lattice point hashed once, then eased between
  const octave = (w: number, fx: number, fy: number, s: number, seed: number) => {
    const nx = Math.floor(((SW - 1) * fx) / s) + 2, ny = Math.floor(((SH - 1) * fy) / s) + 2, h = new Float64Array(nx * ny)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = hash01(i, j, seed)
    for (let y = 0; y < SH; y++) {
      const gy = (y * fy) / s, y0 = Math.floor(gy), ty = smoothstep(0, 1, gy - y0)
      for (let x = 0; x < SW; x++) {
        const gx = (x * fx) / s, x0 = Math.floor(gx), tx = smoothstep(0, 1, gx - x0), k = y0 * nx + x0
        acc[y * SW + x] += w * ((h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + nx] * (1 - tx) + h[k + nx + 1] * tx) * ty)
      }
    }
  }
  const acc = new Float64Array(SW * SH)
  octave(.65, 1, 1, 22, 9180)
  octave(.35, .35, 2, 9, 9181)
  for (let i = 0; i < acc.length; i++) mottle[i] = acc[i] - .5
  for (let i = 0; i <= LUT_X; i++) { const x = Math.max(0, (i / LUT_X) * X_MAX - THRESHOLD); grains[i] = 1 - dexp(-x * Math.sqrt(x)) }
  for (let i = 0; i <= LUT_U; i++) { const u = (i / LUT_U) * U_MAX; black[i] = .86 + .14 * smoothstep(.5, 1.05, u); fogs[i] = .78 * smoothstep(FOG_START, FOG_END, u) }
  for (let i = 0; i <= LUT_D; i++) { const R = 1 - i / LUT_D; dots[i] = R < .02 ? 0 : WHITE * dpow(R, .66) }
}
/** How much later (in seconds of developer at the mean rate) column x got wet: the left edge went in first. */
export const LAG = 1.1
const LUT_X = 2048, X_MAX = 8, LUT_U = 1024, U_MAX = 4, LUT_D = 1024
/** The grains' curve over x = u·E; the paper's black and the fog over u; the dot size of a density. */
const grains = new Float32Array(LUT_X + 1), black = new Float32Array(LUT_U + 1), fogs = new Float32Array(LUT_U + 1), dots = new Float32Array(LUT_D + 1)
/** Past this much development the print starts to fog; by `FOG_END` the fog is at its thickest. */
export const FOG_START = 1.4, FOG_END = 3.4
/**
 * Paper white's dot size, and a density's: the dot's area follows the paper's reflectance a little steeper than
 * linear (mid-tones stay open, the deepest shadows close up to nothing).
 */
export const WHITE = .98
/** The density (0 paper to 1 black) of a cell with exposure E developed to u. */
/** Fill the tables now (a warm-up slice, so the first frame doesn't). */
export const warmTables = () => { if (!ready) tables() }
export function density(u: number, E: number): number {
  if (u <= 0) return 0
  if (!ready) tables()
  const ui = Math.min(LUT_U, Math.round((u / U_MAX) * LUT_U)), x = Math.min(LUT_X, Math.round(((u * E) / X_MAX) * LUT_X))
  const d = black[ui] * grains[x]
  return d + fogs[ui] * (1 - d)
}
/** The dot size of density d. */
export const dotOf = (d: number) => (ready || tables(), dots)[Math.max(0, Math.min(LUT_D, Math.round(d * LUT_D)))]
/** Where the developer has got to: its mean work `u`, how uneven it is (`spread`, the mottle's weight), the rate it ran at. */
export interface Dev { u: number; spread: number; rate: number }
/** The developer's work at sheet cell (x, y). */
export const uAt = (dev: Dev, x: number, y: number) => dev.u - dev.rate * LAG * (x / SW) + dev.spread * (ready || tables(), mottle)[y * SW + x]
/**
 * Sheet p developed to `dev`, as dot sizes per sheet cell into `out` (`SW` × `SH`): the picture and the white border,
 * which only fog can darken.
 */
const last = { out: null as Float32Array | null, key: '', u: NaN, spread: NaN, rate: NaN }
export function develop(p: PrintKey, dev: Dev, out: Float32Array): void {
  // the same sheet at the same point (a lifted print, a frame drawn twice) is already in `out`
  const key = keyOf(p)
  if (last.out === out && last.key === key && last.u === dev.u && last.spread === dev.spread && last.rate === dev.rate) return
  Object.assign(last, { out, key, u: dev.u, spread: dev.spread, rate: dev.rate })
  // nothing developed anywhere yet (a sheet going in, the induction time): plain paper
  if (dev.u + .5 * Math.abs(dev.spread) <= 0) { out.fill(dotOf(0)); return }
  const E = exposureMap(p)
  for (let y = 0; y < SH; y++) {
    const pic = y >= B && y < B + IH
    for (let x = 0; x < SW; x++) {
      const u = uAt(dev, x, y), e = pic && x >= B && x < B + IW ? E[(y - B) * IW + x - B] : 0
      out[y * SW + x] = dotOf(density(u, e))
    }
  }
}
