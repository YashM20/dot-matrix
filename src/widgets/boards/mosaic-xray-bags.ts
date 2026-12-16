/**
 * MOSAIC · X-RAY BELT (#461, #506): the three bags and what is packed in them, as X-ray density in bag cells.
 *
 * Each object (`./mosaic-xray-objects.ts`) adds its density where it lies, so where two things overlap the sum is
 * denser than either. The card splits the sum into four clear steps (`band`): cloth faint, plastic and liquid mid,
 * overlaps a step up, metal bright; inside a step the dot grows with the density, like a halftone. Every bag has its
 * own hardware (zips with teeth, frame rods, wheel hubs with bearings, straps and buckles) and is packed full: clothes
 * as a soft low mass under everything, and the clutter in the gaps (a coiled cable, coins, a pen, a shirt). The clutter is drawn on coarse sites, one big dot per 2 × 2 cells (`coarseOf`), so it reads at card size (#514).
 *
 * A bag is a fixed picture: its density is worked out once per bag (`bagDensity`), and the card shifts it along.
 */
import { hash01 } from '../../engine/math'
import { BODY, CLOTH, METAL, RIM, around, at, beads, box, clothes, disc, loop, plate, ring, sdRect, spots, sum, tube, turn, type Dense, type Pt } from './mosaic-xray-draw'
import { camera, charger, coil, coin, coins, earbuds, headphones, keys, laptop, pen, phone, shirt, thermos, umbrella } from './mosaic-xray-objects'

export type Box = [number, number, number, number]
/** The densities, for the checks. */
export const MATERIALS = { CLOTH, BODY, RIM, METAL } as const

/** One packed object the operator can flag: its box in bag cells and where its tag sits (above or below the box). */
export interface Flag { name: string; box: Box; tag: 'above' | 'below' }
export interface Bag {
  w: number; h: number; r: number
  /** Top row on the card. */
  y: number
  /** The object the operator flags in this bag. */
  flag: Flag
  density: Dense
  /** The small stuff in the gaps, drawn on coarse sites (`coarseOf`). */
  clutter: Dense
}

/** A zip along `path`: two rows of interlocking teeth, and its slider. */
const zip = (path: Pt[], slider: Pt): Dense => sum([beads(path, 1.6, .5, .72), at(.8, .8, beads(path, 1.6, .45, .6)), box(slider[0] - 3, slider[1] - 2, 6, 4.5, 1, .85, .6)])
/** A spinner wheel seen from above: rubber tyre, metal hub, six bearing balls, the axle. */
const wheel = (cx: number, cy: number): Dense => sum([ring(cx, cy, 4.4, 2, .3), ring(cx, cy, 2.6, .9, .75), spots(around(cx, cy, 1.7, 6), .42, .95), disc(cx, cy, .6, .95)])

// ── A · a trolley suitcase: handle tubes, two wheels, the lid zip; headphones, a camera, a coiled cable, a coin ──
const suitcase: Bag = {
  w: 84, h: 90, r: 8, y: 16,
  flag: { name: 'CAMERA', box: [30, 53, 76, 86], tag: 'above' },
  density: sum([
    clothes(23, 5, 57, 80, 5, 1),
    zip(loop(3, 3, 78, 84, 7), [62, 3.5]),
    tube([[9, 6], [9, 74]], 2.4, .7, .85), tube([[19, 6], [19, 74]], 2.4, .7, .85), box(5, 3, 18, 5, 2, .6, .3), plate(5, 72, 18, 3, 1, .35),
    wheel(11, 82), wheel(77, 82),
    at(27, 0, headphones), at(31, 54, camera),
  ]),
  clutter: sum([at(42, 18, coil), at(24, 6, coin)]),
}

// ── B · a backpack: the top zip and a pocket zip, straps with buckles; a thermos, an umbrella, a phone, earbuds, a pen
const topZip: Pt[] = Array.from({ length: 17 }, (_, i) => { const a = Math.PI + (i / 16) * Math.PI; return [38 + 32 * Math.cos(a), 28 + 22 * Math.sin(a)] as Pt })
const backpack: Bag = {
  w: 76, h: 90, r: 20, y: 16,
  flag: { name: 'THERMOS', box: [7, 21, 33, 86], tag: 'above' },
  density: sum([
    clothes(8, 28, 60, 56, 8, 2),
    zip(topZip, [56, 9]), zip([[10, 70], [66, 70]], [30, 70]),
    box(13, 8, 6, 76, 1, .22, .07, 1), box(57, 8, 6, 76, 1, .22, .07, 1),
    box(11, 74, 10, 7, 1.5, .5, .12), box(55, 74, 10, 7, 1.5, .5, .12),
    at(8, 22, thermos),
    turn(56, 46, -.32, at(48, 8, umbrella)),
    at(36, 34, phone), at(46, 74, earbuds),
  ]),
  clutter: at(64, 18, pen),
}

// ── C · a briefcase: its wire frame, handle, two latches; a laptop, keys over its corner, a shirt, coins, a charger
const briefcase: Bag = {
  w: 92, h: 78, r: 5, y: 22,
  flag: { name: 'KEYS', box: [58, 42, 88, 74], tag: 'above' },
  density: sum([
    tube(loop(2.5, 2.5, 87, 73, 4), .9, .4, .6),
    tube([[34, 5], [37, 2], [55, 2], [58, 5]], 1.6, .6, .55), plate(32, 3, 4, 4, 1, .8), plate(56, 3, 4, 4, 1, .8),
    box(17, 2, 9, 5, 1, .95, .6), box(66, 2, 9, 5, 1, .95, .6),
    at(5, 8, laptop), at(58, 42, keys),
    at(41, 58, charger), clothes(40, 54, 16, 18, 3, 3),
  ]),
  clutter: sum([at(4, 56, shirt), at(74, 4, coins)]),
}

/** The bags in belt order: the first one reaches the scanner first. */
export const BAGS: readonly Bag[] = [suitcase, backpack, briefcase]

/** Is bag cell (x, y) at least `inset` cells inside the bag's shell? */
export const inside = (b: Bag, x: number, y: number, inset: number) => sdRect(x, y, 0, 0, b.w - 1, b.h - 1, b.r) <= -inset
/** The bag's own fabric: its walls seen edge on (bright round the rim), a thin skin across the middle. */
const fabric = (b: Bag, x: number, y: number) => {
  const d = -sdRect(x, y, 0, 0, b.w - 1, b.h - 1, b.r)
  return d < 0 ? 0 : d < 1.6 ? .42 : d < 3 ? .2 : .07
}
const tables = new Map<Bag, Float32Array>()
const partial = new Map<Bag, { a: Float32Array; y: number }>()
/** True once a bag's density table is fully built. */
export const bagDensityReady = (b: Bag): boolean => tables.has(b)
/** Advance a bag's density build by up to `rows` rows; returns true while more rows remain. */
export function stepBagDensity(b: Bag, rows = 15): boolean {
  if (tables.has(b)) return false
  let p = partial.get(b)
  if (!p) { p = { a: new Float32Array(b.w * b.h), y: 0 }; partial.set(b, p) }
  const end = Math.min(b.h, p.y + rows)
  for (let y = p.y; y < end; y++) for (let x = 0; x < b.w; x++) {
    const f = fabric(b, x, y)
    if (f > 0) p.a[y * b.w + x] = f + b.density(x, y) + b.clutter(x, y)
  }
  p.y = end
  if (p.y < b.h) return true
  tables.set(b, p.a); partial.delete(b)
  return false
}
/** A bag's density, w × h cells, row by row: computed once. */
export function bagDensity(b: Bag): Float32Array {
  let a = tables.get(b)
  if (!a) {
    while (stepBagDensity(b, b.h)) { /* finish remaining rows */ }
    a = tables.get(b)!
  }
  return a
}

/** One coarse site: the 2 × 2 cells from bag cell (x, y), and its density. */
export interface Coarse { x: number; y: number; d: number }
const coarse = new Map<Bag, Coarse[]>()
/** The coarse sites of a bag's clutter: every 2 × 2 block whose centre the clutter covers, worked out once. */
export function coarseOf(b: Bag): Coarse[] {
  let list = coarse.get(b)
  if (!list) {
    list = []
    for (let y = 0; y + 1 < b.h; y += 2) for (let x = 0; x + 1 < b.w; x += 2) {
      const cx = x + .5, cy = y + .5, f = fabric(b, cx, cy)
      // the clutter lies on top: its site shows the clutter over the bag's skin, whatever is packed under it
      if (f > 0 && b.clutter(cx, cy) >= .04) list.push({ x, y, d: f + b.clutter(cx, cy) })
    }
    coarse.set(b, list)
  }
  return list
}

/** The four density steps: cloth, a solid body, two solids or a body and its rim, metal. */
export const STEPS = [.06, .3, .62, .85] as const
/** The step a density falls in (0 to 3), or -1 for none. */
export const band = (d: number) => (d >= STEPS[3] ? 3 : d >= STEPS[2] ? 2 : d >= STEPS[1] ? 1 : d >= STEPS[0] ? 0 : -1)
/** How far below a step its dots start to mix in (a dither, so a soft edge reads as a gradient, not a contour). */
const BLEND = .05
/** The step a bag cell shows: `band`, dithered into the next step just below it. The hash rides with the bag. */
export const stepAt = (d: number, x: number, y: number) => {
  const s = band(d)
  if (s < 0 || s === 3) return s
  const next = STEPS[s + 1]
  return d > next - BLEND && hash01(x * 151 + y, 11) < (d - next + BLEND) / BLEND ? s + 1 : s
}
