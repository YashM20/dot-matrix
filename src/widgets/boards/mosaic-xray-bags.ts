/**
 * MOSAIC · X-RAY BELT (#461): the three bags and what is packed in them, as X-ray density in bag cells.
 *
 * Each object adds its density where it lies (cloth thin, plastic and liquid thicker, metal thickest), so where two
 * things overlap the sum is denser than either. The card splits the sum into four clear steps (`band`): cloth faint,
 * plastic and liquid mid, overlaps a step up, metal bright. Every solid gets a one-cell rim a little denser than its
 * body, as an X-ray edge, so two objects of the same stuff still part at their edges instead of melting into a blob.
 *
 * A bag is a fixed picture: its density is worked out once per bag (`bagDensity`), and the card shifts it along.
 */
import { clamp, len } from '../../engine/math'

export type Box = [number, number, number, number]
type Pt = [number, number]
/** Density at a bag cell (x, y from the bag's top-left corner). */
type Dense = (x: number, y: number) => number

/** Material densities: one layer of cloth, a plastic or liquid body, the extra on a solid's rim, metal. */
const CLOTH = .13, BODY = .38, RIM = .14, METAL = .95
/** The densities, for the checks. */
export const MATERIALS = { CLOTH, BODY, RIM, METAL } as const

/** Signed distance to a rounded rectangle [x0, y0] w × h, corner r (negative inside). */
const sdRect = (x: number, y: number, x0: number, y0: number, w: number, h: number, r: number) => {
  const qx = Math.abs(x - x0 - w / 2) - (w / 2 - r), qy = Math.abs(y - y0 - h / 2) - (h / 2 - r)
  return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
const segDist = (x: number, y: number, [ax, ay]: Pt, [bx, by]: Pt) => {
  const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
  return len(x - ax - t * dx, y - ay - t * dy)
}
/** A solid with a body density and a denser one-cell rim. */
const solid = (sd: (x: number, y: number) => number, body: number, rim = RIM): Dense => (x, y) => {
  const d = sd(x, y)
  return d > 0 ? 0 : d > -1.2 ? body + rim : body
}
const rect = (x0: number, y0: number, w: number, h: number, r: number, body: number, rim = RIM): Dense =>
  solid((x, y) => sdRect(x, y, x0, y0, w, h, r), body, rim)
/** Plain cloth: one even layer, no rim (folds don't show as edges). */
const cloth = (x0: number, y0: number, w: number, h: number, r = 3): Dense => (x, y) => (sdRect(x, y, x0, y0, w, h, r) <= 0 ? CLOTH : 0)
/** A stroke `th` cells wide along a polyline. */
const stroke = (pts: Pt[], th: number, d: number): Dense => (x, y) => {
  for (let i = 0; i < pts.length - 1; i++) if (segDist(x, y, pts[i], pts[i + 1]) <= th / 2) return d
  return 0
}
/** A ring of radius r, `th` wide, limited to the arc where `keep(angle)` holds (angle 0 = right, y down). */
const ring = (cx: number, cy: number, r: number, th: number, d: number, keep: (a: number) => boolean = () => true): Dense => (x, y) =>
  Math.abs(len(x - cx, y - cy) - r) <= th / 2 && keep(Math.atan2(y - cy, x - cx)) ? d : 0
const disc = (cx: number, cy: number, r: number, d: number): Dense => (x, y) => (len(x - cx, y - cy) <= r ? d : 0)
const sum = (parts: Dense[]): Dense => (x, y) => { let s = 0; for (const p of parts) s += p(x, y); return s }

/** One packed object the operator can flag: its box in bag cells and where its tag sits (above or below the box). */
export interface Flag { name: string; box: Box; tag: 'above' | 'below' }
export interface Bag {
  w: number; h: number; r: number
  /** Top row on the card. */
  y: number
  /** The object the operator flags in this bag. */
  flag: Flag
  density: Dense
}

// ── A · a trolley suitcase: the handle tubes down one side and two wheels, headphones, a camera ─────────────────
const camera = sum([
  rect(21, 47, 33, 20, 3, BODY),
  rect(25, 43, 11, 5, 1.5, BODY),
  // the lens from the front: a metal barrel ring, a glass element inside it
  ring(42, 57, 7, 1.8, METAL), ring(42, 57, 3.6, 1.2, .3), disc(42, 57, 1.2, .3),
  // the battery: a dense block on the grip side
  rect(24, 51, 6, 13, 1, .3, 0),
])
const headphones = sum([
  ring(36, 18, 13, 1.6, METAL, a => a <= 0),
  rect(19, 12, 9, 14, 4, BODY), rect(45, 12, 9, 14, 4, BODY),
  disc(23.5, 19, 2.2, .45), disc(49.5, 19, 2.2, .45),
])
const suitcase: Bag = {
  w: 64, h: 80, r: 6, y: 21,
  flag: { name: 'CAMERA', box: [20, 42, 55, 67], tag: 'above' },
  density: sum([
    cloth(16, 4, 44, 38), cloth(18, 36, 42, 40),
    stroke([[7, 6], [7, 70]], 1.4, METAL), stroke([[12, 6], [12, 70]], 1.4, METAL), rect(4, 2, 12, 5, 2, BODY),
    ring(7, 74, 2.8, 1.4, METAL), ring(57, 74, 2.8, 1.4, METAL), disc(7, 74, .8, METAL), disc(57, 74, .8, METAL),
    headphones, camera,
  ]),
}

// ── B · a backpack: a thermos and a folded umbrella ─────────────────────────────────────────────────────────────
/** The folded umbrella: canopy as a long spindle around the shaft, the shaft and tip in metal, a hooked handle. */
const umbrella: Dense = (() => {
  const SX = 49, top = 9, bot = 54
  const canopy: Dense = (x, y) => {
    if (y < top || y > bot) return 0
    const half = 5.2 * Math.sin((Math.PI * (y - top)) / (bot - top)), d = Math.abs(x - SX)
    return d > half ? 0 : d > half - 1.2 ? BODY + RIM : BODY
  }
  return sum([
    canopy,
    stroke([[SX, 4], [SX, 60]], 1.2, METAL),
    ring(SX - 5, 60, 5, 2.4, .5, a => a >= 0),
    stroke([[SX - 10, 60], [SX - 10, 57]], 2.4, .5),
  ])
})()
const thermos = sum([
  // double steel wall: a bright rim round a liquid core
  rect(12, 29, 17, 38, 4, .42, METAL - .42),
  rect(13, 21, 15, 7, 2, BODY),
  stroke([[13, 28.5], [28, 28.5]], 1, .5),
])
const backpack: Bag = {
  w: 60, h: 72, r: 13, y: 27,
  flag: { name: 'THERMOS', box: [11, 20, 29, 67], tag: 'above' },
  density: sum([cloth(6, 30, 48, 36, 5), cloth(10, 6, 30, 22, 4), umbrella, thermos]),
}

// ── C · a briefcase: a laptop, its charger, and a bunch of keys over the laptop's corner ────────────────────────
/** A key: head ring at (hx, hy), blade along (dx, dy), teeth on one side. */
const key = (hx: number, hy: number, dx: number, dy: number): Dense => {
  const L = 10, end: Pt = [hx + dx * (3 + L), hy + dy * (3 + L)]
  const blade = stroke([[hx + dx * 2.5, hy + dy * 2.5], end], 1.6, METAL)
  return (x, y) => {
    const r = len(x - hx, y - hy)
    if (r <= 3) return r < 1 ? 0 : METAL
    const b = blade(x, y)
    if (b) return b
    // teeth: every other cell along the blade, a cell out on its left side
    const along = (x - hx) * dx + (y - hy) * dy, side = (x - hx) * -dy + (y - hy) * dx
    return along > 5 && along < 3 + L && Math.round(along) % 2 === 0 && side > .8 && side < 2 ? METAL : 0
  }
}
const keys = sum([ring(54, 40, 4.2, 1.3, METAL), key(47, 44, -.8, .6), key(51.5, 47.5, -.3, .95)])
const laptop = sum([
  rect(6, 6, 46, 32, 2, .3),
  // three battery cells along the hinge side, the fan and two chips on the board
  ...[10, 22, 34].map(x => rect(x, 27, 10, 7, 1, .28, 0)),
  ring(42, 15, 4.5, 1.3, .3), disc(42, 15, 1.3, .3),
  rect(14, 11, 6, 6, 1, .24, 0), rect(24, 12, 9, 4, 1, .24, 0),
])
const charger = sum([rect(14, 44, 12, 8, 2, BODY), stroke([[26, 48], [32, 50], [34, 54]], 1, .4)])
const briefcase: Bag = {
  w: 68, h: 60, r: 4, y: 31,
  flag: { name: 'KEYS', box: [36, 34, 60, 58], tag: 'below' },
  density: sum([
    cloth(4, 4, 60, 52, 2),
    stroke([[18, 2], [24, 2]], 1.6, METAL), stroke([[44, 2], [50, 2]], 1.6, METAL),
    laptop, charger, keys,
  ]),
}

/** The bags in belt order: the first one reaches the scanner first. */
export const BAGS: readonly Bag[] = [suitcase, backpack, briefcase]

const tables = new Map<Bag, Float32Array>()
/** A bag's density, w × h cells, row by row: computed once. The shell's own cells (its outline) are left empty. */
export function bagDensity(b: Bag): Float32Array {
  let a = tables.get(b)
  if (!a) {
    a = new Float32Array(b.w * b.h)
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      if (!inside(b, x, y, 1.5)) continue
      a[y * b.w + x] = b.density(x, y)
    }
    tables.set(b, a)
  }
  return a
}

/** The four density steps: cloth, a solid body, two solids or a body and its rim, metal. */
export const STEPS = [.06, .3, .62, .85] as const
/** The step a density falls in (0 to 3), or -1 for none. */
export const band = (d: number) => (d >= STEPS[3] ? 3 : d >= STEPS[2] ? 2 : d >= STEPS[1] ? 1 : d >= STEPS[0] ? 0 : -1)
/** Is bag cell (x, y) at least `inset` cells inside the bag's shell? */
export const inside = (b: Bag, x: number, y: number, inset: number) => sdRect(x, y, 0, 0, b.w - 1, b.h - 1, b.r) <= -inset
