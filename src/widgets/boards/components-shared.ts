/**
 * COMPONENTS · what the board's own cards share: the layout, the circle style, the 1.3 body text lattice, the plus /
 * minus arms of the icon buttons, and the v2 helpers (integer data, the primary pointer). Only the components board's
 * modules import it; other boards borrow the drawing primitives from `./components-kit.ts`.
 */
import { clamp } from '../../engine/math'
import { TILE, layoutFor, tileCircleStyle, type LatticeField, type WidgetContext } from '../types'

export const T = layoutFor(TILE)
/** Knobs and status dots are true circles at this size, so roundness drops to 0 (n = 2). */
export const style = tileCircleStyle
export const BODY = { lattice: 1.3 }
export type Pt = [number, number]

/** Plus (or minus) arms `half` cells long as sites at the button ring's pitch and size, not fine card-pitch rules. */
export const cross = (cx: number, cy: number, half: number, vertical = true): LatticeField => {
  const n = Math.round(half / 2.6), arm = Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * 2.6)
  return T.dots([...arm.map((d): Pt => [cx + d, cy]), ...(vertical ? arm.map((d): Pt => [cx, cy + d]) : [])], 1.3)
}

type Ctx = WidgetContext
export const int = (x: number, lo: number, hi: number) => Math.round(clamp(Number.isFinite(x) ? x : lo, lo, hi))
export const frac = (x: number) => x - Math.floor(x)

/** Primary pointer (card cells), when the input layer provides one. */
export const ptr = (ctx: Ctx) => ctx.pointers?.find(q => !q.up)
