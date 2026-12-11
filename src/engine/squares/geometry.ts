/**
 * Joined-cell geometry (docs/living-matter/Q-squares.md §1.1, §2.4): one source for every renderer.
 *
 *   insideJoined  the CPU reference (point in shape), used by the snap raster and the parity probe
 *   joinOutline   one clockwise closed outline into a path sink (Canvas Path2D, the SVG string sink, a recorder)
 *   joinArea      the analytic area (ink checks)
 *   inkRadius     the radius that gives a superellipse of exponent n the ink of a circle of radius r
 *
 * A cell of half side `s` (the sampler's r; `hs` = s·aspect down a rect cell, squares Q2) centred at (cx, cy) reaches
 * the cell boundary `hj = h − seam/2` on its joined sides; in quadrant-local coordinates a = |p − c| each quadrant is
 * one of the five shapes of `mask.ts`: CONVEX [0, s] × [0, hs] with its outer corner rounded by ro; EDGE_H [0, hj] ×
 * [0, hs]; EDGE_V [0, s] × [0, hj]; FULL [0, hj]²; INNER [0, hj]² minus the notch {a.x > s, a.y > hs}, whose corner
 * is filleted by ri. ro is a fraction of the shorter half side. Arcs use explicit centres and
 * quarter angles (exact, no trig), so Canvas and SVG trace the same curve.
 */
import type { JointGeom } from '../types'
import { BEZIER_MAX_N, bezierHandle, cornerFraction } from '../renderer/shapePath'
import { dpow } from '../noise/dmath'
import { ALL_FULL, EDGE_H, EDGE_V, FULL, INNER, quadrant } from './mask'

/** What `joinOutline` draws into: Canvas `Path2D` / context methods satisfy it (they ignore the arc's end point). */
export interface OutlineSink {
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  /** Arc around (cx, cy) from angle a0 to a1 (radians, y down), counter-clockwise when `ccw`; it ends at (ex, ey). */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw: boolean, ex: number, ey: number): void
  rect(x: number, y: number, w: number, h: number): void
  closePath(): void
}

/** Resolved extents of one cell: joined half extents (with `bleed`), convex radius and fillet (px). */
const EXT = new Float64Array(4)
function extents(s: number, hs: number, g: JointGeom, bleed: number): Float64Array {
  const hjx = Math.max(s, g.hx - g.seam / 2), hjy = Math.max(hs, g.hy - g.seam / 2)
  EXT[0] = hjx + bleed; EXT[1] = hjy + bleed; EXT[2] = Math.max(0, Math.min(1, g.ro)) * Math.min(s, hs); EXT[3] = Math.max(0, Math.min(g.ri, hjx - s, hjy - hs))
  return EXT
}

const HALF_PI = Math.PI / 2, PI = Math.PI

/**
 * Append the outline of a joined cell (centre cx, cy, half side s, half height `hs`: s on a square cell) as one
 * clockwise sub-path. `bleed` extends the joined sides past the cell edge (SVG, where abutting elements would
 * conflate). An interior cell is one rect, and an isolated square-cornered cell is the plain square (or rect) dot.
 * `close: false` leaves it open (Canvas `fill` closes it).
 */
export function joinOutline(p: OutlineSink, cx: number, cy: number, s: number, g: JointGeom, mask: number, bleed = 0, close = true, hs = s): void {
  const hjx0 = Math.max(s, g.hx - g.seam / 2), hjy0 = Math.max(hs, g.hy - g.seam / 2)
  const hjx = hjx0 + bleed, hjy = hjy0 + bleed
  const ro = Math.max(0, Math.min(1, g.ro)) * Math.min(s, hs)
  if (mask === ALL_FULL) { p.rect(cx - hjx, cy - hjy, 2 * hjx, 2 * hjy); return }
  if (mask === 0 && ro === 0) { p.rect(cx - s, cy - hs, 2 * s, 2 * hs); return }
  const ri = Math.max(0, Math.min(g.ri, hjx0 - s, hjy0 - hs))
  const q0 = mask & 7, q1 = (mask >> 3) & 7, q2 = (mask >> 6) & 7, q3 = (mask >> 9) & 7
  // q1 (NE: +x, -y, top → right)
  p.moveTo(cx, cy - (q1 === EDGE_V || q1 === FULL || q1 === INNER ? hjy : hs))
  if (q1 === EDGE_H) { p.lineTo(cx + hjx, cy - hs); p.lineTo(cx + hjx, cy) }
  else if (q1 === EDGE_V) { p.lineTo(cx + s, cy - hjy); p.lineTo(cx + s, cy) }
  else if (q1 === FULL) { p.lineTo(cx + hjx, cy - hjy); p.lineTo(cx + hjx, cy) }
  else if (q1 === INNER) {
    p.lineTo(cx + s, cy - hjy)
    if (ri > 0) { p.lineTo(cx + s, cy - hs - ri); p.arc(cx + s + ri, cy - hs - ri, ri, PI, HALF_PI, true, cx + s + ri, cy - hs) } else p.lineTo(cx + s, cy - hs)
    p.lineTo(cx + hjx, cy - hs); p.lineTo(cx + hjx, cy)
  } else {
    if (ro > 0) { p.lineTo(cx + s - ro, cy - hs); p.arc(cx + s - ro, cy - hs + ro, ro, -HALF_PI, 0, false, cx + s, cy - hs + ro) } else p.lineTo(cx + s, cy - hs)
    p.lineTo(cx + s, cy)
  }
  // q2 (SE: +x, +y, right → bottom)
  if (q2 === EDGE_H) { p.lineTo(cx + hjx, cy + hs); p.lineTo(cx, cy + hs) }
  else if (q2 === EDGE_V) { p.lineTo(cx + s, cy + hjy); p.lineTo(cx, cy + hjy) }
  else if (q2 === FULL) { p.lineTo(cx + hjx, cy + hjy); p.lineTo(cx, cy + hjy) }
  else if (q2 === INNER) {
    p.lineTo(cx + hjx, cy + hs)
    if (ri > 0) { p.lineTo(cx + s + ri, cy + hs); p.arc(cx + s + ri, cy + hs + ri, ri, -HALF_PI, -PI, true, cx + s, cy + hs + ri) } else p.lineTo(cx + s, cy + hs)
    p.lineTo(cx + s, cy + hjy); p.lineTo(cx, cy + hjy)
  } else {
    if (ro > 0) { p.lineTo(cx + s, cy + hs - ro); p.arc(cx + s - ro, cy + hs - ro, ro, 0, HALF_PI, false, cx + s - ro, cy + hs) } else p.lineTo(cx + s, cy + hs)
    p.lineTo(cx, cy + hs)
  }
  // q3 (SW: -x, +y, bottom → left)
  if (q3 === EDGE_H) { p.lineTo(cx - hjx, cy + hs); p.lineTo(cx - hjx, cy) }
  else if (q3 === EDGE_V) { p.lineTo(cx - s, cy + hjy); p.lineTo(cx - s, cy) }
  else if (q3 === FULL) { p.lineTo(cx - hjx, cy + hjy); p.lineTo(cx - hjx, cy) }
  else if (q3 === INNER) {
    p.lineTo(cx - s, cy + hjy)
    if (ri > 0) { p.lineTo(cx - s, cy + hs + ri); p.arc(cx - s - ri, cy + hs + ri, ri, 0, -HALF_PI, true, cx - s - ri, cy + hs) } else p.lineTo(cx - s, cy + hs)
    p.lineTo(cx - hjx, cy + hs); p.lineTo(cx - hjx, cy)
  } else {
    if (ro > 0) { p.lineTo(cx - s + ro, cy + hs); p.arc(cx - s + ro, cy + hs - ro, ro, HALF_PI, PI, false, cx - s, cy + hs - ro) } else p.lineTo(cx - s, cy + hs)
    p.lineTo(cx - s, cy)
  }
  // q0 (NW: -x, -y, left → top)
  if (q0 === EDGE_H) { p.lineTo(cx - hjx, cy - hs); p.lineTo(cx, cy - hs) }
  else if (q0 === EDGE_V) { p.lineTo(cx - s, cy - hjy); p.lineTo(cx, cy - hjy) }
  else if (q0 === FULL) { p.lineTo(cx - hjx, cy - hjy); p.lineTo(cx, cy - hjy) }
  else if (q0 === INNER) {
    p.lineTo(cx - hjx, cy - hs)
    if (ri > 0) { p.lineTo(cx - s - ri, cy - hs); p.arc(cx - s - ri, cy - hs - ri, ri, HALF_PI, 0, true, cx - s, cy - hs - ri) } else p.lineTo(cx - s, cy - hs)
    p.lineTo(cx - s, cy - hjy); p.lineTo(cx, cy - hjy)
  } else {
    if (ro > 0) { p.lineTo(cx - s, cy - hs + ro); p.arc(cx - s + ro, cy - hs + ro, ro, PI, PI + HALF_PI, false, cx - s + ro, cy - hs) } else p.lineTo(cx - s, cy - hs)
    p.lineTo(cx, cy - hs)
  }
  if (close) p.closePath()
}

/** Is (px, py) inside the joined cell (centre cx, cy, half side s, half height hs)? The CPU reference for every renderer. */
export function insideJoined(px: number, py: number, cx: number, cy: number, s: number, g: JointGeom, mask: number, hs = s): boolean {
  const dx = px - cx, dy = py - cy, q = dy < 0 ? (dx < 0 ? 0 : 1) : dx < 0 ? 3 : 2, ax = Math.abs(dx), ay = Math.abs(dy)
  const e = extents(s, hs, g, 0), hjx = e[0], hjy = e[1], ro = e[2], ri = e[3], code = quadrant(mask, q)
  if (code === EDGE_H) return ax <= hjx && ay <= hs
  if (code === EDGE_V) return ax <= s && ay <= hjy
  if (code === FULL) return ax <= hjx && ay <= hjy
  if (code === INNER) {
    if (ax > hjx || ay > hjy) return false
    if (ax <= s || ay <= hs) return true
    const fx = ax - s - ri, fy = ay - hs - ri
    return ri > 0 && fx <= 0 && fy <= 0 && fx * fx + fy * fy >= ri * ri
  }
  if (ax > s || ay > hs) return false
  const fx = ax - s + ro, fy = ay - hs + ro
  return !(ro > 0 && fx > 0 && fy > 0) || fx * fx + fy * fy <= ro * ro
}

/**
 * A rect cell's plain outline (squares Q2; half sides sx × sy, exponent n, Infinity = 'square'), clockwise: the box;
 * for a square-like squircle (n > 8) the rounded rect whose corner is min(sx, sy)·cornerFraction(n), the same corner
 * the round renderers give a square cell; for n ≤ 8 (circles, soft squircles) the superellipse stretched to sx × sy
 * (its four béziers scale exactly). Canvas `Path2D` and the SVG string sink both take it. True when it drew a `rect`,
 * which is already closed: a caller that closes the outline must not close it again (a second `closePath` is an empty
 * contour to Chrome, and doubled the fill time of `sq-ammann`'s turned squares, #416).
 */
export function rectOutline(p: OutlineSink & { bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void }, x: number, y: number, sx: number, sy: number, n: number): boolean {
  if (n > BEZIER_MAX_N) {
    const c = n === Infinity ? 0 : Math.min(sx, sy) * cornerFraction(n)
    if (c <= 0) { p.rect(x - sx, y - sy, 2 * sx, 2 * sy); return true }
    const H = Math.PI / 2
    p.moveTo(x - sx + c, y - sy); p.lineTo(x + sx - c, y - sy); p.arc(x + sx - c, y - sy + c, c, -H, 0, false, x + sx, y - sy + c)
    p.lineTo(x + sx, y + sy - c); p.arc(x + sx - c, y + sy - c, c, 0, H, false, x + sx - c, y + sy)
    p.lineTo(x - sx + c, y + sy); p.arc(x - sx + c, y + sy - c, c, H, Math.PI, false, x - sx, y + sy - c)
    p.lineTo(x - sx, y - sy + c); p.arc(x - sx + c, y - sy + c, c, Math.PI, 3 * H, false, x - sx + c, y - sy)
    return false
  }
  const h = bezierHandle(n), kx = sx * h, ky = sy * h
  p.moveTo(x, y - sy); p.bezierCurveTo(x + kx, y - sy, x + sx, y - ky, x + sx, y)
  p.bezierCurveTo(x + sx, y + ky, x + kx, y + sy, x, y + sy)
  p.bezierCurveTo(x - kx, y + sy, x - sx, y + ky, x - sx, y)
  p.bezierCurveTo(x - sx, y - ky, x - kx, y - sy, x, y - sy)
  return false
}
/** Is (px, py) inside the rect cell of `rectOutline`? (The superellipse itself for n ≤ 8: the béziers are within 0.1% of it.) */
export function insideRect(px: number, py: number, cx: number, cy: number, sx: number, sy: number, n: number): boolean {
  const ax = Math.abs(px - cx), ay = Math.abs(py - cy)
  if (ax > sx || ay > sy) return false
  if (n > BEZIER_MAX_N) {
    const c = n === Infinity ? 0 : Math.min(sx, sy) * cornerFraction(n), fx = ax - sx + c, fy = ay - sy + c
    return !(c > 0 && fx > 0 && fy > 0) || fx * fx + fy * fy <= c * c
  }
  return dpow(ax / sx, n) + dpow(ay / sy, n) <= 1
}

const CORNER = 1 - Math.PI / 4
/** Analytic area (px²) of a joined cell (half height hs = s on a square cell). */
export function joinArea(s: number, g: JointGeom, mask: number, hs = s): number {
  const e = extents(s, hs, g, 0), hjx = e[0], hjy = e[1], ro = e[2], ri = e[3]
  let a = 0
  for (let q = 0; q < 4; q++) {
    const code = quadrant(mask, q)
    a += code === EDGE_H ? hjx * hs : code === EDGE_V ? s * hjy : code === FULL ? hjx * hjy
      : code === INNER ? hjx * hjy - (hjx - s) * (hjy - hs) + CORNER * ri * ri : s * hs - CORNER * ro * ro
  }
  return a
}

/** Γ(1 + x) for x in [0, 1] (Abramowitz & Stegun 6.1.36, |error| ≤ 3e-7): polynomial only, deterministic. */
function gamma1p(x: number): number {
  const b = [-.577191652, .988205891, -.897056937, .918206857, -.756704078, .482199394, -.193527818, .035868343]
  let s = 0
  for (let i = b.length - 1; i >= 0; i--) s = (s + b[i]) * x
  return 1 + s
}
/** Area of the superellipse |x/r|^n + |y/r|^n ≤ 1 at r = 1: 4Γ(1 + 1/n)² / Γ(1 + 2/n) (π at n = 2, 4 for the square). */
export const superellipseArea = (n: number): number => (n === Infinity ? 4 : 4 * gamma1p(1 / n) ** 2 / gamma1p(Math.min(1, 2 / n)))
/** Radius at which a superellipse of exponent n (≥ 2) holds the ink of a circle of radius r (equal-ink dot ↔ square morphs). */
export const inkRadius = (r: number, n: number): number => r * Math.sqrt(Math.PI / superellipseArea(Math.max(2, n)))
