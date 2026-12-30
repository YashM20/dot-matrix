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
export interface Angle { a: number; ca: number; sa: number; g: number }
/** The mapped flow at angle deg (degrees): its turn and the Kutta circulation. */
export const angle = (deg: number): Angle => { const a = (deg * Math.PI) / 180; return { a, ca: Math.cos(a), sa: Math.sin(a), g: 4 * Math.PI * U * R * Math.sin(a) } }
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
const zw = new Float64Array(2), zq = new Float64Array(2)
/** The circle plane's ζ for card cell (px, py) into `zq`: ζ = (z ± √(z² − 4)) / 2, the root outside the circle. */
function circleOf(A: Angle, px: number, py: number) {
  toWing(A, px, py, zw)
  const zx = zw[0], zy = zw[1]
  const wx = zx * zx - zy * zy - 4, wy = 2 * zx * zy, m = Math.hypot(wx, wy)
  let sx = Math.sqrt((m + wx) / 2), sy = Math.sqrt(Math.max(0, (m - wx) / 2))
  if (wy < 0) sy = -sy
  let qx = (zx + sx) / 2, qy = (zy + sy) / 2
  const rx = (zx - sx) / 2, ry = (zy - sy) / 2
  if ((rx - MU) ** 2 + ry * ry > (qx - MU) ** 2 + qy * qy) { qx = rx; qy = ry }
  zq[0] = qx; zq[1] = qy
}
/**
 * The stream function at a card cell (mapped units): constant along a streamline. On the wing it is Γ ln R / 2π, so
 * the line that splits at the nose is the one with that value.
 */
export function streamAt(A: Angle, px: number, py: number): number {
  circleOf(A, px, py)
  const cx = zq[0] - MU, cy = zq[1], c2 = cx * cx + cy * cy
  return U * (cy * A.ca - cx * A.sa) + (U * R * R * (A.sa * cx - A.ca * cy)) / c2 + (A.g / (2 * Math.PI)) * Math.log(Math.sqrt(c2))
}
/** The flow's velocity at a card cell (cells per second), into `out`. Inside the wing it is 0. */
export function velocity(A: Angle, px: number, py: number, out: Float64Array) {
  circleOf(A, px, py)
  const qx = zq[0], qy = zq[1], cx = qx - MU, cy = qy, c2 = cx * cx + cy * cy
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
/** A point in the wing's own frame on the card: u cells from the nose along the chord, v cells off it (+ the top side). */
export const wingPt = (A: Angle, u: number, v: number): Pt => toCard(A, Z_LE + u / S, v / S)
/** The wing's half thickness (cells) u cells from the nose: a table over the chord, read back interpolated. */
const HALF = new Float32Array(WING.chord + 1)
{
  const n = 1440, us: number[] = [], hs: number[] = []
  // θ from the tail (0) over the top to the nose (π): u falls as θ grows
  for (let i = 0; i <= n; i++) { const th = (i / n) * Math.PI, x = MU + R * Math.cos(th), y = R * Math.sin(th), d = x * x + y * y; us.push((x + x / d - Z_LE) * S); hs.push((y - y / d) * S) }
  for (let c = 0, i = n; c <= WING.chord; c++) {
    while (i > 1 && us[i - 1] < c) i--
    const k = (c - us[i]) / (us[i - 1] - us[i] || 1)
    HALF[c] = Math.max(0, hs[i] + (hs[i - 1] - hs[i]) * Math.min(1, Math.max(0, k)))
  }
}
export function halfThickness(u: number): number {
  if (!(u > 0) || u >= WING.chord) return 0
  const i = Math.floor(u), k = u - i
  return HALF[i] + (HALF[i + 1] - HALF[i]) * k
}

// ── streamlines ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The smoke rake: where the lines start (card column), how far apart, and the rows it covers. The rows slide with the
 * angle so the streamline that splits at the nose always falls midway between two lines: no line rides on the wing.
 * Line m starts at split + (m + ½) pitch, so a line slides smoothly as the angle turns and keeps its m.
 */
export const RAKE_X = 7, PITCH = 10.5, RAKE_TOP = 14, RAKE_BOT = 128
/** The rake row whose line splits at the nose at angle deg. */
export function splitAt(deg: number): number {
  const A = angle(deg), body = (A.g / (2 * Math.PI)) * Math.log(R)
  // ψ falls down the rake (y grows downward): bisect for the row where it crosses the wing's value
  let lo = 30, hi = 125
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (streamAt(A, RAKE_X, m) > body) lo = m; else hi = m }
  return (lo + hi) / 2
}
/** The m of the lines a rake with its split at `split` lets out (the rows inside the walls). */
export function linesOf(split: number): [number, number] {
  return [Math.ceil((RAKE_TOP - split) / PITCH - .5), Math.floor((RAKE_BOT - split) / PITCH - .5)]
}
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
  return { x: xs.slice(0, n), y: ys.slice(0, n), t: ts.slice(0, n), n }
}
/** Lines per half degree: the split row, line m (from `m0`, `lines[m - m0]`) and the line off the tail (the wake's lower edge). */
export interface Field { split: number; m0: number; lines: Line[]; tail: Line }
const cache = new Map<number, Field>()
/** A field part way through its build (`warmField`): the lines traced so far, in order. */
interface Building { A: Angle; split: number; m0: number; m1: number; lines: Line[] }
const building = new Map<number, Building>()
export const STEP = .5
function startField(i: number): Building {
  let w = building.get(i)
  if (!w) {
    const A = angle(i * STEP), split = splitAt(i * STEP), [a, b] = linesOf(split)
    // one more row each side than the rake shows, so a blend with the next angle always finds its line
    building.set(i, (w = { A, split, m0: a - 1, m1: b + 1, lines: [] }))
  }
  return w
}
/** Traces the next line of field i: the rake's lines in order, then the line off the tail, which finishes it. */
function traceNext(i: number, w: Building) {
  const m = w.m0 + w.lines.length
  if (m <= w.m1) { w.lines.push(trace(w.A, RAKE_X, w.split + (m + .5) * PITCH)); return }
  const [tx, ty] = toCard(w.A, 2.02, 0)
  cache.set(i, { split: w.split, m0: w.m0, lines: w.lines, tail: trace(w.A, tx, ty) })
  building.delete(i)
}
export function fieldAt(i: number): Field {
  let f = cache.get(i)
  if (!f) {
    const w = startField(i)
    while (!(f = cache.get(i))) traceNext(i, w)
  }
  return f
}
/**
 * One slice of field i's build (#794): its split, then a line a call. True while lines remain. A frame that asks for
 * the field before it is done traces the rest; every line is the one `fieldAt` traces, so the frames are the same.
 */
export function warmField(i: number): boolean {
  if (cache.has(i)) return false
  if (!building.has(i)) { startField(i); return true }
  traceNext(i, building.get(i)!)
  return !cache.has(i)
}
/** True once field i is traced. */
export const hasField = (i: number) => cache.has(i)
/** Forgets every traced field (for the checks: a cold draw after a warm one). */
export function forgetFields() { cache.clear(); building.clear() }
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
/** Where the flow leaves the top, as a chord fraction: the tail as the stall starts, the nose once stalled. */
export const separationOf = (a: number) => 1 - .92 * stallOf(a)
/** Eddies: one is shed every `SHED` s from the shear layer, and one from the tail between them; they drift at `DRIFT` (about .42 of the stream; both divide the 24 s loop, so its frames repeat). */
export const SHED = 2.4, DRIFT = 9.25
export interface Eddy { x: number; y: number; r: number; spin: 1 | -1; age: number; k: number; strength: number }
/**
 * The dead air at angle a: `top` is the attached flow's upper edge over columns (the upper surface, then the line off
 * the tail), `shear` the line the flow leaves along from the separation point (x0, y0), and `depth` how far the
 * smoke above is lifted (the dead air's height, growing in from the separation point). `s`: how separated (0 to 1).
 */
export interface Bubble { x0: number; y0: number; xTail: number; top: (x: number) => number; shear: (x: number) => number; depth: (x: number) => number; s: number }
export function bubbleAt(a: number, tail: Line): Bubble {
  const s = stallOf(a), f = separationOf(a), [x0, y0] = upperAt(a, f), [xt, yt] = tailAt(a)
  // the upper surface as y over x: a short table between the separation point and the tail
  const N = 24, ux: number[] = [], uy: number[] = []
  for (let i = 0; i <= N; i++) { const [x, y] = upperAt(a, f + ((1 - f) * i) / N); ux.push(x); uy.push(y) }
  const topOf = (x: number): number => {
    if (x <= xt) {
      if (x <= ux[0]) return uy[0]
      for (let i = 1; i <= N; i++) if (ux[i] >= x) { const k = (x - ux[i - 1]) / (ux[i] - ux[i - 1] || 1); return uy[i - 1] + (uy[i] - uy[i - 1]) * k }
      return yt
    }
    const y = yAtX(tail, x)
    return Number.isNaN(y) ? yt : y
  }
  // the shear layer leaves the separation point a little upward and sags slowly downstream (the wake closing)
  const shear = (x: number): number => y0 - 2.5 * Math.min(1, Math.max(0, x - x0) / 14) + .05 * Math.max(0, x - xt)
  // a frame asks these per smoke dot: tabulate them per column, read them back interpolated (one bubble at a time)
  for (let c = 0; c < COLS; c++) {
    TOP[c] = topOf(c)
    DEPTH[c] = c <= x0 || s <= 0 ? 0 : s * Math.max(0, TOP[c] - shear(c)) * smoothstep(0, 10, c - x0)
  }
  return { x0, y0, xTail: xt, top: x => lerpCol(TOP, x), shear, depth: x => (x <= x0 ? 0 : lerpCol(DEPTH, x)), s }
}
const COLS = 161, TOP = new Float32Array(COLS), DEPTH = new Float32Array(COLS)
function lerpCol(tab: Float32Array, x: number): number {
  if (!(x > 0)) return tab[0]
  if (x >= COLS - 1) return tab[COLS - 1]
  const i = Math.floor(x), k = x - i
  return tab[i] + (tab[i + 1] - tab[i]) * k
}
/** The tunnel's top wall (card row): the smoke over the wing is squeezed between it and the dead air. */
export const WALL = 12
/** The smoke over the top, lifted over the dead air: the space between the wall and the top shrinks by the depth, evenly. */
export function lift(b: Bubble, x: number, y: number): number {
  const d = b.depth(x)
  if (d <= 0) return y
  const top = b.top(x)
  if (y > top + .5) return y
  return WALL + ((y - WALL) * (top - d - WALL)) / (top - WALL)
}
/**
 * The eddies alive at t: the shear layer's roll up on it and turn clockwise (the fast flow above them), the tail's sit
 * on the line off the tail and turn the other way. `strength(tb)`: how stalled the wing was when eddy k was shed at tb.
 */
export function eddiesAt(b: Bubble, t: number, strength: (tb: number) => number): Eddy[] {
  const out: Eddy[] = [], span = (160 - b.x0) / DRIFT
  for (let k = Math.floor((t - span) / SHED) - 1; k <= Math.floor(t / SHED); k++) {
    for (const tailOne of [false, true]) {
      const tb = (k + (tailOne ? .5 : 0)) * SHED, age = t - tb
      if (age < 0) continue
      const st = strength(tb) * b.s
      if (st <= .05) continue
      const xStart = tailOne ? b.xTail + 3 : b.x0 + .3 * (b.xTail - b.x0) + 4, x = xStart + DRIFT * age
      if (x > 160) continue
      const d = Math.max(b.depth(x), b.depth(b.xTail)), gap = Math.max(0, b.top(x) - b.shear(x))
      // they grow as they drift, to fill about the dead air under the shear layer
      const r = Math.min(tailOne ? 8 : 11, 3 + age * 4, Math.max(3, tailOne ? .3 * d : .5 * Math.max(d, gap)))
      out.push({ x, y: tailOne ? b.top(x) - r * .5 : b.shear(x) + Math.min(r, gap / 2), r, spin: tailOne ? -1 : 1, age, k: k * 2 + (tailOne ? 1 : 0), strength: st * smoothstep(0, .4, age) })
    }
  }
  return out
}
/**
 * Turn a point about the eddies near it. `wind` scales the turn: a line through an eddy's core (the shear layer, the
 * tail line) winds into a spiral; the smoke further out only waves as the eddies pass.
 */
export function swirl(es: Eddy[], x: number, y: number, out: Float64Array, wind: number, reach = 1) {
  for (const e of es) {
    const dx = x - e.x, dy = y - e.y, R2 = e.r * e.r * reach * reach, q = (dx * dx + dy * dy) / R2
    if (q > 6) continue
    const turns = wind * e.strength * Math.min(2.2 * Math.PI, 1 + e.age * 4.5), th = e.spin * turns * Math.exp(-q), c = Math.cos(th), s = Math.sin(th)
    x = e.x + dx * c - dy * s; y = e.y + dx * s + dy * c
  }
  out[0] = x; out[1] = y
}
/** Dots `gap` apart by arc length along a polyline, the first `phase` in (a line whose dots crawl along it). */
export function beads(xs: number[], ys: number[], gap: number, phase: number): Pt[] {
  const out: Pt[] = []
  let next = phase, s = 0
  for (let i = 1; i < xs.length; i++) {
    const seg = Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
    while (next <= s + seg) { const k = seg ? (next - s) / seg : 0; out.push([xs[i - 1] + (xs[i] - xs[i - 1]) * k, ys[i - 1] + (ys[i] - ys[i - 1]) * k]); next += gap }
    s += seg
  }
  return out
}
