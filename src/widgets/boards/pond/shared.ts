/**
 * The pond board's card shell (docs/living-matter/L-pond.md §2 "Card shell"): every pond card is a TILE card with
 * dot chrome, refuses the sampling worker (its live state lives on the main thread, as on the physics board), has
 * one touch surface below the label, and maps pointers into its scene's units. A `mid` caption sits top-right.
 */
import { framePointers, type FrameInput } from '../../../engine/physics/world'
import type { Control } from '../../../engine/context'
import type { Layer } from '../../../engine/types'
import { TILE, layoutFor, tileStyle, type WidgetContext } from '../../types'
import { caption } from '../../captions'
import { LABEL_SWITCH, clock, marching, ui } from '../../dot-controls'

export const T = layoutFor(TILE)
export const tile = { group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, mainThread: true } as const

// The sampling worker would run its own (pristine) copy of a world and snap back when the pointer leaves.
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** First line of every pond card's `layers`: pond cards keep their live state on the main thread. */
export const mainThread = () => { if (IN_WORKER) throw new Error('pond cards keep their live state on the main thread') }

/**
 * The whole card below the label is one press target: pointers reach the card, Enter / Space kick it. On touch it
 * is a drag surface (UX-PLAN §10): a horizontal drag or a 300 ms hold engages it, a vertical swipe scrolls the page.
 */
export const touch = (key: string, label: string): Control[] => [{ key, kind: 'button', gesture: 'surface', box: [0, 10, 144, 134], label }]

/**
 * A dotted line under the label row (the label is rows 0 to 6, the tiles start on row 11): card dots on the shared
 * underline row (`LABEL_SWITCH.row`), every other cell, from `x0` for `w` cells.
 */
export const labelLine = (x0: number, w: number): [number, number][] => {
  const pts: [number, number][] = []
  for (let x = x0; x < x0 + w; x += 2) pts.push([x, LABEL_SWITCH.row])
  return pts
}
/**
 * The touch surface's focus (#393): the pond fills the card, so a ring has no room. Focus marches the label row's
 * line instead, `w` cells from column 1 (the whole row unless the card has a label row control), in the kit's focus
 * dash and tone, still under reduced motion. Hover draws nothing: the scene itself answers the pointer.
 */
export function surfaceFocus(ctx: WidgetContext, key: string, w = TILE.cols - 1): Layer[] {
  const s = ui(ctx, key)
  return s.focus ? [marching(() => labelLine(1, w), clock(s, ctx.t), 0)] : []
}

type Map2 = (x: number, y: number) => [number, number]
const ident: Map2 = (x, y) => [x, y]
/**
 * This frame's input: pointers mapped into scene units, a keyboard press as a kick, and with `tilt` the light hub's
 * tilt (`tx`, `ty`, 0 at rest) as the world's gravity channel (L3.6; such a world sets `gravity: [0, 0]`).
 * Reduced motion: no input at all, so the card always shows its pristine t.
 */
export function frameOf(ctx: WidgetContext, key: string, map: Map2 = ident, tilt = false): FrameInput | undefined {
  if (ctx.reducedMotion) return undefined
  const busy = ctx.pointers?.some(p => !p.up && (p.down || p.inside)) ?? false
  const f: FrameInput = { pointers: framePointers(ctx.pointers, map), kick: (ctx.data[key] ?? 0) >= .5 && !busy }
  if (tilt) { f.gx = ctx.data.tx ?? 0; f.gy = ctx.data.ty ?? 0 }
  return f
}

/** Top-right caption (`captions.ts`). */
export { caption }

/** Local hour (fractional) of the wall clock (frozen at 09:41 in goldens). */
export const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60 }
/** The pond's time-of-day caption. */
export const timeOfDay = (h: number) => (h >= 5 && h < 12 ? 'MORNING' : h >= 12 && h < 17 ? 'AFTERNOON' : h >= 17 && h < 20.5 ? 'EVENING' : 'NIGHT')
