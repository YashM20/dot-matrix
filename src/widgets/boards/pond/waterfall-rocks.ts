/**
 * 10 WATERFALL (#634): the two rock ledges and their grass, the still part of the scene (`./waterfall-art.ts`).
 *
 * Each side is a stack of rounded boulders (superellipses), drawn back to front. A boulder has a lit top edge, an
 * upper face, a face and a dark underside; where a boulder sits on one drawn before it, a one-cell dark gap keeps the
 * stones apart. Grass tufts stand on the two top ledges: blades of 2 to 9 pixels, some leaning, a few lit.
 */
import { hash01 } from '../../../engine/math'
import { G_BASE, G_BLADE, G_LIT, R_FACE, R_TOP, R_UNDER, R_UP, W, type Put } from './waterfall-ink'

/** A boulder: centre, half width and half height (cells), and its squareness (an even exponent: 4 round, 8 flat). */
type Boulder = readonly [cx: number, cy: number, rx: number, ry: number, n?: number]
/** Back to front. Left: the top ledge, the column narrowing to the middle, the low ledge by the pool. Right: the top ledge, the column, the jutting ledge and two steps. */
export const BOULDERS: readonly Boulder[] = [
  [12, 35, 6, 5], [23, 34, 10, 6], [25, 44, 8, 6], [17, 49, 5, 5], [26, 55, 6, 6], [20, 62, 5, 5], [27, 67, 5, 6],
  [21, 74, 6, 5], [28, 79, 4, 4], [15, 22, 17, 8, 6], [9, 103, 9, 5], [25, 103, 9, 5], [17, 92, 16, 8, 6],
  [126, 35, 6, 5], [111, 34, 9, 6], [110, 45, 8, 6], [118, 50, 6, 5], [108, 56, 6, 5], [121, 22, 18, 8, 6],
  [114, 68, 11, 6.5, 6], [117, 81, 11, 5, 6], [108, 99, 7, 4], [121, 92, 15, 6.5, 6],
]

/** How far inside boulder b point (x, y) is: < 1 inside. */
function level([cx, cy, rx, ry, n = 4]: Boulder, x: number, y: number): number {
  const a = ((x - cx) / rx) ** 2, b = ((y - cy) / ry) ** 2
  let p = a, q = b
  for (let k = 2; k < n; k += 2) { p *= a; q *= b }
  return p + q
}
const inside = (b: Boulder, x: number, y: number) => Math.abs(x - b[0]) <= b[2] && Math.abs(y - b[1]) <= b[3] && level(b, x, y) <= 1

/** Paint the rocks. Pixel (x, y) is drawn by the last boulder holding it. */
export function paintRocks(put: Put) {
  for (let y = 0; y < 112; y++) for (let x = 0; x < W; x++) {
    let top = -1, under = false
    for (let i = 0; i < BOULDERS.length; i++) if (inside(BOULDERS[i], x, y)) { if (top >= 0) under = true; top = i }
    if (top < 0) continue
    const b = BOULDERS[top], [, cy, , ry] = b
    // the gap: the boulder's rim where it lies over another
    if (under && (!inside(b, x - 1, y) || !inside(b, x + 1, y) || !inside(b, x, y - 1) || !inside(b, x, y + 1))) continue
    // lit only where open to the sky: the ledges' tops; a stone under another shows its face and underside
    const ny = (y - cy) / ry, speck = hash01(x, y, 634), open = (d: number) => !BOULDERS.some(o => inside(o, x, y - d))
    const ink = open(1.2) ? R_TOP : open(3.2) ? (speck < .1 ? R_FACE : R_UP)
      : !inside(b, x, y + 2) || ny > .5 ? R_UNDER : ny < -.35 ? R_UP : speck < .03 ? R_UNDER : R_FACE
    put(x, y, ink)
  }
}

/** Tufts: first and last column, the row the blades stand on, the tallest blade. */
const TUFTS = [[6, 25, 14, 6], [88, 119, 14, 8]] as const
/** Paint the grass: a dark clump along the ledge, then blades, tallest mid-tuft, leaning out at the sides. */
export function paintGrass(put: Put) {
  for (const [x0, x1, base, tall] of TUFTS) {
    const mid = (x0 + x1) / 2, half = (x1 - x0) / 2 + 1
    // the clump: a low mound, its top row lighter
    const mound = (x: number) => Math.round((1 - ((x - mid) / half) ** 2) * (tall / 3))
    for (let x = x0; x <= x1; x++) for (let k = 0; k <= mound(x); k++) put(x, base - k, k === mound(x) ? G_BLADE : G_BASE)
    for (let x = x0; x <= x1; x++) {
      const r = hash01(x, 634, 5)
      if (r < .1) continue
      const h = Math.max(2, Math.round((1 - Math.abs(x - mid) / half) * tall * (.55 + .45 * hash01(x, 634, 6)))), lean = x < mid - 3 ? -1 : x > mid + 3 ? 1 : 0
      const lit = hash01(x, 634, 7) < .2
      for (let k = mound(x) + 1; k <= mound(x) + h; k++) put(x + Math.round(lean * Math.max(0, k - mound(x) - h * .5) / 2), base - k, lit ? G_LIT : k === mound(x) + h && r > .6 ? G_LIT : G_BLADE)
    }
  }
}
