/**
 * PHYSICS · WIND TUNNEL (#530), the flow: a mapped potential flow past a symmetric wing, and a stall model on top.
 *
 * The wing is a Joukowski airfoil (`z = ζ + 1/ζ` on a circle through ζ = 1, centre −ε): the circle's flow with the
 * Kutta circulation maps to the wing's flow, so the smoke parts at the nose, speeds over the top and leaves the sharp
 * tail smoothly. The tunnel is the card: the flow runs left to right and the wing pitches nose up about its quarter
 * chord. Streamlines are traced once per half degree (RK4, about a cell a step) and cached; a frame blends the two
 * nearest angles. Smoke is the steady flow's streaklines: a dot `a` seconds old sits `a` seconds down its line.
 *
 * The stall is drawn on top of that flow (potential flow cannot separate): past the stall angle the flow leaves the
 * upper surface at a separation point that runs forward from the tail, the upper streamlines are lifted over the dead
 * air (a shear layer), and eddies roll up in it and shed downstream, one from the shear layer and one from the tail in
 * turn. A smoke dot near an eddy is turned about its core, so the lines curl into it.
 * Plain math, card cells (144 square, y down), no state: everything is a function of the angle and t.
 */
import { smoothstep } from '../../engine/math'

type Pt = [number, number]
/** Joukowski thickness (about 16% thick), the circle, and the chord in mapped units. */
const EPS = .12, R = 1 + EPS, MU = -EPS
const Z_LE = -(1 + 2 * EPS) - 1 / (1 + 2 * EPS), CHORD = 2 - Z_LE, XQ = Z_LE + CHORD / 4
/** The wing on the card: chord in cells, the pivot (quarter chord) and the free stream (cells per second). */
export const WING = { chord: 74, px: 50, py: 74 }
const S = WING.chord / CHORD
export const SPEED = 22
const U = SPEED / S
/** Stall: the angle the flow leaves the top (degrees) and how wide the change is. */
export const STALL_AT = 14
/** How stalled the wing is at angle a (degrees): 0 attached, 1 fully separated. */
export const stallOf = (a: number) => smoothstep(STALL_AT - 1.5, STALL_AT + 1.5, a)
/** The angle range the visitor can set (degrees). */
export const A_MIN = 0, A_MAX = 20

// ── the mapped flow ────────────────────────────────────────────────────────────────────────────────────────────────
interface Angle { a: number; ca: number; sa: number; g: number }
const angle = (deg: number): Angle => { const a = (deg * Math.PI) / 180; return { a, ca: Math.cos(a), sa: Math.sin(a), g: 4 * Math.PI * U * R * Math.sin(a) } }
/** Card cell → the wing's own frame (mapped units, y up, chord on the real axis). */
function toWing(A: Angle, px: number, py: number, out: Float64Array) {
  const X = (px - WING.px) / S, Y = (WING.py - py) / S
  out[0] = X * A.ca - Y * A.sa + XQ; out[1] = X * A.sa + Y * A.ca
}
/** The wing's frame → card cells. */
function toCard(A: Angle, zx: number, zy: number): Pt {
  const X = zx - XQ, Y = zy
  return [WING.px + (X * A.ca + Y * A.sa) * S, WING.py - (-X * A.sa + Y * A.ca) * S]
}
const zw = new Float64Array(2)
/** The flow's velocity at a card cell (cells per second), into `out`. Inside the wing it is 0. */
export function velocity(A: Angle, px: number, py: number, out: Float64Array) {
  toWing(A, px, py, zw)
  const zx = zw[0], zy = zw[1]
  // ζ = (z ± √(z² − 4)) / 2, the root outside the circle
  const wx = zx * zx - zy * zy - 4, wy = 2 * zx * zy, m = Math.hypot(wx, wy)
  let sx = Math.sqrt((m + wx) / 2), sy = Math.sqrt(Math.max(0, (m - wx) / 2))
  if (wy < 0) sy = -sy
  let qx = (zx + sx) / 2, qy = (zy + sy) / 2
  const rx = (zx - sx) / 2, ry = (zy - sy) / 2
  if ((rx - MU) ** 2 + ry * ry > (qx - MU) ** 2 + qy * qy) { qx = rx; qy = ry }
  const cx = qx - MU, cy = qy, c2 = cx * cx + cy * cy
  if (c2 < R * R * .999) { out[0] = out[1] = 0; return }
  // W'(ζ) = U (e^{-iα} − R² e^{iα} / ζ'²) + iΓ / (2π ζ')
  const p2x = cx * cx - cy * cy, p2y = 2 * cx * cy, p2 = p2x * p2x + p2y * p2y
  const tx = (R * R * (A.ca * p2x + A.sa * p2y)) / p2, ty = (R * R * (A.sa * p2x - A.ca * p2y)) / p2
  const k = A.g / (2 * Math.PI * c2)
  const dwx = U * (A.ca - tx) + k * cy, dwy = U * (-A.sa - ty) + k * cx
  // dz/dζ = 1 − 1/ζ²
  const q2x = qx * qx - qy * qy, q2y = 2 * qx * qy, q2 = q2x * q2x + q2y * q2y
  const jx = 1 - q2x / q2, jy = q2y / q2, j2 = jx * jx + jy * jy
  if (j2 < 1e-9) { out[0] = out[1] = 0; return }
  // u − iv = W'/z'
  const ux = (dwx * jx + dwy * jy) / j2, vy = -(dwy * jx - dwx * jy) / j2
  // the wing's frame → the tunnel (turn by −α), → cells (y down)
  out[0] = (ux * A.ca + vy * A.sa) * S; out[1] = -(-ux * A.sa + vy * A.ca) * S
}

/** The wing's outline in card cells at angle a: tail, over the top to the nose, back under (`n` points). */
export function outline(deg: number, n = 72): Pt[] {
  const A = angle(deg), out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2, x = MU + R * Math.cos(th), y = R * Math.sin(th), d = x * x + y * y
    out.push(toCard(A, x + x / d, y - y / d))
  }
  return out
}
/** A point on the upper surface at chord fraction f (0 nose, 1 tail), card cells. */
export function upperAt(deg: number, f: number): Pt {
  const A = angle(deg)
  // bisect θ in (0, π) for the chord fraction: x falls from the tail to the nose as θ grows
  let lo = 0, hi = Math.PI
  for (let i = 0; i < 30; i++) {
    const th = (lo + hi) / 2, x = MU + R * Math.cos(th), y = R * Math.sin(th), zx = x + x / (x * x + y * y)
    if ((zx - Z_LE) / CHORD > f) lo = th; else hi = th
  }
  const th = (lo + hi) / 2, x = MU + R * Math.cos(th), y = R * Math.sin(th), d = x * x + y * y
  return toCard(A, x + x / d, y - y / d)
}
export const tailAt = (deg: number): Pt => toCard(angle(deg), 2, 0)

// ── streamlines ────────────────────────────────────────────────────────────────────────────────────────────────────
/** The smoke rake: where the lines start (card column) and their rows. */
export const RAKE_X = 7
export const SEEDS = Array.from({ length: 13 }, (_, k) => 16 + k * 9)
/** A traced line: points and the time (s) the flow takes to reach each. */
export interface Line { x: Float32Array; y: Float32Array; t: Float32Array; n: number }
const MAX_T = 14, MAX_N = 420
const v0 = new Float64Array(2), v1 = new Float64Array(2), v2 = new Float64Array(2), v3 = new Float64Array(2)
function trace(A: Angle, x0: number, y0: number): Line {
  const xs = new Float32Array(MAX_N), ys = new Float32Array(MAX_N), ts = new Float32Array(MAX_N)
  let x = x0, y = y0, t = 0, n = 0
  while (n < MAX_N) {
    xs[n] = x; ys[n] = y; ts[n] = t; n++
    if (x > 150 || y < -6 || y > 150 || t > MAX_T) break
    velocity(A, x, y, v0)
    const sp = Math.hypot(v0[0], v0[1])
    if (sp < 1e-3) break
    // about a cell a step, finer near the wing where the flow turns (it is fast there, so the step is short in time)
    const h = Math.min(.25, 1 / sp)
    velocity(A, x + v0[0] * h / 2, y + v0[1] * h / 2, v1)
    velocity(A, x + v1[0] * h / 2, y + v1[1] * h / 2, v2)
    velocity(A, x + v2[0] * h, y + v2[1] * h, v3)
    x += (h / 6) * (v0[0] + 2 * v1[0] + 2 * v2[0] + v3[0]); y += (h / 6) * (v0[1] + 2 * v1[1] + 2 * v2[1] + v3[1]); t += h
  }
  return { x: xs, y: ys, t: ts, n }
}
/** Lines per half degree: the rake's lines and the line off the tail (the wake's lower edge). */
export interface Field { lines: Line[]; tail: Line }
const cache = new Map<number, Field>()
export const STEP = .5
export function fieldAt(i: number): Field {
  let f = cache.get(i)
  if (!f) {
    const A = angle(i * STEP), [tx, ty] = toCard(A, 2.02, 0)
    f = { lines: SEEDS.map(y => trace(A, RAKE_X, y)), tail: trace(A, tx, ty) }
    cache.set(i, f)
  }
  return f
}
/** Where a line is `age` seconds down it (NaN past its end), into out. */
export function along(l: Line, age: number, out: Float64Array, hint = 0): number {
  let i = Math.min(Math.max(0, hint), l.n - 1)
  if (age < 0 || age > l.t[l.n - 1]) { out[0] = out[1] = NaN; return i }
  while (i > 0 && l.t[i] > age) i--
  while (i < l.n - 2 && l.t[i + 1] < age) i++
  const dt = l.t[i + 1] - l.t[i], k = dt > 0 ? (age - l.t[i]) / dt : 0
  out[0] = l.x[i] + (l.x[i + 1] - l.x[i]) * k; out[1] = l.y[i] + (l.y[i + 1] - l.y[i]) * k
  return i
}
/** The line's height at column x (NaN off its ends): for the tail line, the wake's lower edge. */
export function yAtX(l: Line, x: number): number {
  if (x < l.x[0] || x > l.x[l.n - 1]) return NaN
  let lo = 0, hi = l.n - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l.x[m] > x) hi = m; else lo = m }
  const k = (x - l.x[lo]) / (l.x[hi] - l.x[lo] || 1)
  return l.y[lo] + (l.y[hi] - l.y[lo]) * k
}

// ── the stall ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Where the flow leaves the top, as a chord fraction: the tail below 9°, creeping forward, the nose once stalled. */
export const separationOf = (a: number) => 1 - .22 * smoothstep(9, 13.5, a) - .7 * stallOf(a)
/** Eddies: one is shed every `SHED` s from the shear layer, and one from the tail between them; they drift at `DRIFT`. */
export const SHED = 1.15, DRIFT = SPEED * .42
export interface Eddy { x: number; y: number; r: number; spin: 1 | -1; age: number; k: number; strength: number }
/**
 * The dead air at angle a: the top's height over columns (the upper surface, then the tail line) and how far the
 * shear layer sits above it. Rebuilt per frame (cheap: a few dozen columns).
 */
export interface Bubble { x0: number; xTail: number; top: (x: number) => number; depth: (x: number) => number; s: number; a: number }
export function bubbleAt(a: number, tail: Line): Bubble {
  const s = Math.max(stallOf(a), .35 * smoothstep(9, 13.5, a)), f = separationOf(a), [x0, y0] = upperAt(a, f), [xt, yt] = tailAt(a)
  // the upper surface as y over x: a short table between the separation point and the tail
  const N = 24, ux: number[] = [], uy: number[] = []
  for (let i = 0; i <= N; i++) { const [x, y] = upperAt(a, f + ((1 - f) * i) / N); ux.push(x); uy.push(y) }
  const top = (x: number): number => {
    if (x <= xt) {
      if (x <= ux[0]) return uy[0]
      for (let i = 1; i <= N; i++) if (ux[i] >= x) { const k = (x - ux[i - 1]) / (ux[i] - ux[i - 1] || 1); return uy[i - 1] + (uy[i] - uy[i - 1]) * k }
      return yt
    }
    const y = yAtX(tail, x)
    return Number.isNaN(y) ? yt : y
  }
  // the shear layer leaves the separation point near level and sags a little downstream; the dead air is what lies
  // between it and the top, growing in from the separation point
  const depth = (x: number): number => {
    if (x <= x0 || s <= 0) return 0
    const shear = y0 - 2.5 * Math.min(1, (x - x0) / 14) + .06 * Math.max(0, x - xt)
    return s * Math.max(0, top(x) - shear) * smoothstep(0, 12, x - x0)
  }
  return { x0, xTail: xt, top, depth, s, a }
}
/** Lift the smoke above the dead air: a point over the top moves up by the depth, less the higher it already is. */
export function lift(b: Bubble, x: number, y: number): number {
  const d = b.depth(x)
  if (d <= 0) return y
  const above = b.top(x) - y
  if (above < -.5) return y
  const L = Math.max(20, 1.4 * d)
  return y - d * Math.exp(-Math.max(0, above) / L)
}
/**
 * The eddies alive at t: the shear layer's turn clockwise (the fast flow above them), the tail's the other way.
 * `strength(tb)`: how stalled the wing was when eddy k was shed at tb (0 sheds none).
 */
export function eddiesAt(b: Bubble, t: number, strength: (tb: number) => number): Eddy[] {
  const out: Eddy[] = [], span = (160 - b.x0) / DRIFT
  for (let k = Math.floor((t - span) / SHED) - 1; k <= Math.floor(t / SHED); k++) {
    for (const tailOne of [false, true]) {
      const tb = (k + (tailOne ? .5 : 0)) * SHED, age = t - tb
      if (age < 0) continue
      const st = strength(tb)
      if (st <= .05) continue
      const xStart = tailOne ? b.xTail - 2 : b.x0 + .35 * (b.xTail - b.x0), x = xStart + DRIFT * age
      if (x > 158) continue
      const d = b.depth(x), top = b.top(x)
      if (d < 3) continue
      const r = Math.max(3, Math.min(tailOne ? 8 : 12, (tailOne ? .32 : .42) * d))
      const y = tailOne ? top - r * .9 : top - d * .52
      out.push({ x, y, r, spin: tailOne ? -1 : 1, age, k: k * 2 + (tailOne ? 1 : 0), strength: st * smoothstep(0, .5, age) })
    }
  }
  return out
}
/** Turn a smoke point about the eddies near it (the lines curl into the cores). */
export function swirl(es: Eddy[], x: number, y: number, out: Float64Array) {
  for (const e of es) {
    const dx = x - e.x, dy = y - e.y, q = (dx * dx + dy * dy) / (e.r * e.r * 2.2)
    if (q > 4) continue
    const th = e.spin * e.strength * 1.5 * Math.exp(-q), c = Math.cos(th), s = Math.sin(th)
    x = e.x + dx * c - dy * s; y = e.y + dx * s + dy * c
  }
  out[0] = x; out[1] = y
}
