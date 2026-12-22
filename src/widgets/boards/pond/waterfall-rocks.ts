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

const ROCK_H = 112
/** Boulders whose horizontal span covers column x (built once on first paintRocks call). */
let colBoulders: readonly (readonly Boulder[])[] | undefined
function bouldersByCol(): readonly (readonly Boulder[])[] {
  if (colBoulders) return colBoulders
  const cols: Boulder[][] = Array.from({ length: W }, () => [])
  for (const b of BOULDERS) {
    const x0 = Math.max(0, Math.ceil(b[0] - b[2])), x1 = Math.min(W - 1, Math.floor(b[0] + b[2]))
    for (let x = x0; x <= x1; x++) cols[x].push(b)
  }
  return (colBoulders = cols)
}
const isOpen = (list: readonly Boulder[], x: number, y: number): boolean => {
  for (let i = 0; i < list.length; i++) if (inside(list[i], x, y)) return false
  return true
}

/** Paint the rocks, yielding every few boulders and rows (`./waterfall-art.ts` `paintSteps`). Pixel (x, y) is drawn by the last boulder holding it. */
export function* paintRocks(put: Put): Generator<void, void, void> {
  const top = new Int8Array(W * ROCK_H).fill(-1), under = new Uint8Array(W * ROCK_H)
  for (let i = 0; i < BOULDERS.length; i++) {
    if (i % 4 === 3) yield
    const b = BOULDERS[i], [cx, cy, rx, ry] = b
    const x0 = Math.max(0, Math.ceil(cx - rx)), x1 = Math.min(W - 1, Math.floor(cx + rx))
    const y0 = Math.max(0, Math.ceil(cy - ry)), y1 = Math.min(ROCK_H - 1, Math.floor(cy + ry))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (level(b, x, y) > 1) continue
      const k = y * W + x
      if (top[k] >= 0) under[k] = 1
      top[k] = i
    }
  }
  const byCol = bouldersByCol()
  for (let y = 0; y < ROCK_H; y++) {
    if (y % 4 === 0) yield
    for (let x = 0; x < W; x++) {
      const k = y * W + x, ti = top[k]
      if (ti < 0) continue
      const b = BOULDERS[ti], [, cy, , ry] = b
      // the gap: the boulder's rim where it lies over another
      if (under[k] && (!inside(b, x - 1, y) || !inside(b, x + 1, y) || !inside(b, x, y - 1) || !inside(b, x, y + 1))) continue
      // lit only where open to the sky: the ledges' tops; a stone under another shows its face and underside
      const ny = (y - cy) / ry, speck = hash01(x, y, 634), list = byCol[x]
      const ink = isOpen(list, x, y - 1.2) ? R_TOP : isOpen(list, x, y - 3.2) ? (speck < .1 ? R_FACE : R_UP)
        : !inside(b, x, y + 2) || ny > .5 ? R_UNDER : ny < -.35 ? R_UP : speck < .03 ? R_UNDER : R_FACE
      put(x, y, ink)
    }
  }
}

/** Tufts: first and last column, the row the blades stand on, the tallest blade. */
const TUFTS = [[6, 25, 14, 6], [88, 119, 14, 8]] as const
/** Paint the grass: a dark clump along the ledge, then blades, tallest mid-tuft, leaning out at the sides. */
export function* paintGrass(put: Put): Generator<void, void, void> {
  for (const [x0, x1, base, tall] of TUFTS) {
    const mid = (x0 + x1) / 2, half = (x1 - x0) / 2 + 1
    // the clump: a low mound, its top row lighter
    const mound = (x: number) => Math.round((1 - ((x - mid) / half) ** 2) * (tall / 3))
    for (let x = x0; x <= x1; x++) for (let k = 0; k <= mound(x); k++) put(x, base - k, k === mound(x) ? G_BLADE : G_BASE)
    yield
    for (let x = x0; x <= x1; x++) {
      const r = hash01(x, 634, 5)
      if (r < .1) continue
      const h = Math.max(2, Math.round((1 - Math.abs(x - mid) / half) * tall * (.55 + .45 * hash01(x, 634, 6)))), lean = x < mid - 3 ? -1 : x > mid + 3 ? 1 : 0
      const lit = hash01(x, 634, 7) < .2
      for (let k = mound(x) + 1; k <= mound(x) + h; k++) put(x + Math.round(lean * Math.max(0, k - mound(x) - h * .5) / 2), base - k, lit ? G_LIT : k === mound(x) + h && r > .6 ? G_LIT : G_BLADE)
    }
  }
}
