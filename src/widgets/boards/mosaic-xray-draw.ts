/**
 * MOSAIC · X-RAY BELT (#461, #506): the drawing kit for packed objects, as X-ray density in bag cells.
 *
 * A scan shows how much stuff the beam passes through, so every shape here is a projected thickness, not a fill:
 * a solid rod is thickest down its middle, a hollow tube or a shell is brightest at its walls (the beam runs along
 * them there) and faint inside, a lens is thick at its centre. Densities add where things overlap.
 */
import { clamp, hash01, len } from '../../engine/math'

export type Pt = [number, number]
/** Density at a bag cell (x, y from the bag's top-left corner). */
export type Dense = (x: number, y: number) => number

/** Material densities: one layer of cloth, a plastic or liquid body, the extra on a solid's rim, metal. */
export const CLOTH = .13, BODY = .38, RIM = .14, METAL = .95

/** Signed distance to a rounded rectangle [x0, y0] w × h, corner r (negative inside). */
export const sdRect = (x: number, y: number, x0: number, y0: number, w: number, h: number, r: number) => {
  const qx = Math.abs(x - x0 - w / 2) - (w / 2 - r), qy = Math.abs(y - y0 - h / 2) - (h / 2 - r)
  return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
/** Distance to a polyline. */
export const lineDist = (x: number, y: number, pts: Pt[]) => {
  let m = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
    m = Math.min(m, len(x - ax - t * dx, y - ay - t * dy))
  }
  return m
}
/** Half-chord of a circle of radius r at distance d from its centre, as a share of r (1 in the middle, 0 at the edge). */
const chord = (d: number, r: number) => (d < r ? Math.sqrt(1 - (d / r) ** 2) : 0)

/** A shell (a case, a cup, a bag wall): `wall` cells of `k` round the edge, `fill` inside. */
export const shell = (sd: (x: number, y: number) => number, k: number, fill: number, wall = 1.3): Dense => (x, y) => {
  const d = sd(x, y)
  return d > 0 ? 0 : d > -wall ? k : fill
}
export const box = (x0: number, y0: number, w: number, h: number, r: number, k: number, fill = k * .45, wall = 1.3): Dense =>
  shell((x, y) => sdRect(x, y, x0, y0, w, h, r), k, fill, wall)
/** A flat plate of even thickness (a coin, a circuit board, a page). */
export const plate = (x0: number, y0: number, w: number, h: number, r: number, k: number): Dense => (x, y) => (sdRect(x, y, x0, y0, w, h, r) <= 0 ? k : 0)
export const disc = (cx: number, cy: number, r: number, k: number): Dense => (x, y) => (len(x - cx, y - cy) <= r ? k : 0)
/** A solid rod of radius r along a polyline: thickest down its middle. */
export const rod = (pts: Pt[], r: number, k: number): Dense => (x, y) => k * chord(lineDist(x, y, pts), r)
/** A hollow tube of radius r along a polyline: its two walls bright, its bore faint. */
export const tube = (pts: Pt[], r: number, wall: number, k: number): Dense => {
  const ri = r - wall, peak = Math.sqrt(r * r - ri * ri) / wall
  return (x, y) => {
    const d = lineDist(x, y, pts)
    if (d >= r) return 0
    return (k * (Math.sqrt(r * r - d * d) - (d < ri ? Math.sqrt(ri * ri - d * d) : 0))) / (wall * peak)
  }
}
/** A ball or a lens seen face on: thickest at its centre. */
export const dome = (cx: number, cy: number, r: number, k: number): Dense => (x, y) => k * chord(len(x - cx, y - cy), r)
/** A ring `th` wide, optionally only where `keep(angle)` (angle 0 = right, y down). */
export const ring = (cx: number, cy: number, r: number, th: number, k: number, keep: (a: number) => boolean = () => true): Dense => (x, y) =>
  Math.abs(len(x - cx, y - cy) - r) <= th / 2 && keep(Math.atan2(y - cy, x - cx)) ? k : 0
/** A line `th` wide. */
export const stroke = (pts: Pt[], th: number, k: number): Dense => (x, y) => (lineDist(x, y, pts) <= th / 2 ? k : 0)
/** Dots `gap` apart along a polyline (zip teeth, stitches, bearing balls), each `r` wide. */
export const beads = (pts: Pt[], gap: number, r: number, k: number, closed = false): Dense => {
  const path = closed ? [...pts, pts[0]] : pts, sites: Pt[] = []
  let carry = 0
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = path[i], [bx, by] = path[i + 1], l = len(bx - ax, by - ay)
    for (let s = carry; s < l; s += gap) sites.push([ax + ((bx - ax) * s) / l, ay + ((by - ay) * s) / l])
    carry = (carry - l) % gap; if (carry < 0) carry += gap
  }
  return (x, y) => (sites.some(([sx, sy]) => Math.abs(x - sx) <= r && Math.abs(y - sy) <= r && len(x - sx, y - sy) <= r) ? k : 0)
}
/** Round spots of radius r at `pts` (bearing balls, screws, knurling). */
export const spots = (pts: Pt[], r: number, k: number): Dense => (x, y) => (pts.some(([sx, sy]) => len(x - sx, y - sy) <= r) ? k : 0)
/** Points on a circle (bearing balls, screw rings). */
export const around = (cx: number, cy: number, r: number, n: number, a0 = 0): Pt[] =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos(a0 + (i / n) * Math.PI * 2), cy + r * Math.sin(a0 + (i / n) * Math.PI * 2)] as Pt)
/** A rounded-rectangle path, for zips and seams. */
export const loop = (x0: number, y0: number, w: number, h: number, r: number, n = 6): Pt[] => {
  const pts: Pt[] = []
  const corner = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]) } }
  corner(x0 + w - r, y0 + r, -Math.PI / 2); corner(x0 + w - r, y0 + h - r, 0); corner(x0 + r, y0 + h - r, Math.PI / 2); corner(x0 + r, y0 + r, Math.PI)
  return pts
}
/** Soft value noise in [0, 1] at a scale of `s` cells (cloth folds, packed mass). */
export const noise = (x: number, y: number, s: number, seed: number) => {
  const gx = x / s, gy = y / s, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), h = (a: number, b: number) => hash01(a * 73 + b * 151, seed)
  return (h(ix, iy) * (1 - u) + h(ix + 1, iy) * u) * (1 - v) + (h(ix, iy + 1) * (1 - u) + h(ix + 1, iy + 1) * u) * v
}
/**
 * Folded clothes inside a rounded box: a soft layered mass, thicker where folds stack, with a few crease lines.
 * Stays in the cloth step (under a body's density) so the objects on it keep their edges.
 */
export const clothes = (x0: number, y0: number, w: number, h: number, r: number, seed: number): Dense => (x, y) => {
  const d = sdRect(x, y, x0, y0, w, h, r)
  if (d > 0) return 0
  const folds = noise(x, y, 7, seed) * .6 + noise(x, y, 3, seed + 1) * .4, crease = Math.abs(Math.sin((x * .35 + y * .9 + 9 * noise(x, y, 11, seed + 2)) * .5))
  return (.09 + .1 * folds + (crease < .12 ? .05 : 0)) * clamp(-d / 2.5)
}
/** Densities of a `sprite`'s characters, over the bag's thin skin: cloth ('.' ':'), a body ('o'), a step up ('O'), metal ('#'). */
const INK: Readonly<Record<string, number>> = { '.': .1, ':': .2, o: .4, O: .7, '#': .9 }
/** A hand-made bitmap on the coarse lattice: one character per 2 × 2 cells, from (0, 0). */
export const sprite = (rows: string[]): Dense => (x, y) => (x < 0 || y < 0 ? 0 : INK[rows[Math.floor(y / 2)]?.[Math.floor(x / 2)] ?? ' '] ?? 0)
export const sum = (parts: Dense[]): Dense => (x, y) => { let s = 0; for (const p of parts) s += p(x, y); return s }
/** `parts` moved by (dx, dy). */
export const at = (dx: number, dy: number, part: Dense): Dense => (x, y) => part(x - dx, y - dy)
/** `part` turned by angle `a` (radians) about (cx, cy). */
export const turn = (cx: number, cy: number, a: number, part: Dense): Dense => {
  const c = Math.cos(a), s = Math.sin(a)
  return (x, y) => part(cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c)
}
