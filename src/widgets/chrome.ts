/**
 * Card chrome and narrow-screen helpers split from `types.ts` so first-load components
 * (`DotWidget`, `DotName`, `cardExport`, `registry`) can draw card labels and resolve
 * phone forms without pulling `layoutFor`, icon SDFs, site helpers and CJK fallbacks into first load.
 */
import type { Field, GridConfig, Layer, Tone } from '../engine/types'
import { textAt } from '../engine/layout'
import { isStable, stableLayers } from '../engine/sampler/repeat'
import { dirtyStamp, stampDirty } from '../engine/sampler/dirty'
import type { LatticeField, WidgetContext, WidgetPreset } from './types'

const narrowed = new WeakMap<WidgetPreset, WidgetPreset>()
/** The preset in its narrow form (the preset itself when it has none). Stable per preset, so its layers cache once. */
export function narrowForm(p: WidgetPreset): WidgetPreset {
  const n = p.narrow
  if (!n) return p
  let q = narrowed.get(p)
  if (!q) narrowed.set(p, (q = { ...p, grid: n.grid, controls: n.controls ?? p.controls, layers: n.layers, narrow: undefined }))
  return q
}
/** The preset a viewport `width` px wide shows: its narrow form below the breakpoint, else the preset itself. */
export const atWidth = (p: WidgetPreset, width: number): WidgetPreset => (p.narrow && width < p.narrow.below ? narrowForm(p) : p)

const one: Field = () => 1
export const layer = (src: Field | LatticeField, tone: Tone = 'value'): Layer => (typeof src === 'function' ? { field: src, tone } : { ...src, tone })

/** Size of the chrome's live dot (`cardChrome`, 4 cells in from the right edge, centred on the label row). A card that draws its own LIVE or REC dot uses this size. */
export const LIVE_DOT = 7
/** The chrome's red live dot on `grid`'s label row. A card that turns it on and off itself (a live source) draws this. */
export const liveDot = (grid: GridConfig): Layer => asLabel({ field: one, sites: [[grid.cols - 4, 3]], size: LIVE_DOT, tone: 'active' })
/**
 * The layer tagged as the card's label row (`Layer.part`, metadata only: pixels never change). A shared helper that
 * draws on the label row tags its layers with this, so the wallpaper maker's LABEL option drops them for every card
 * at once (#680); `scripts/verify/label-row.ts` lists any card whose label-row text has no tag.
 */
export const asLabel = (l: Layer): Layer => ({ ...l, part: 'label' })
/** Label row drawn in dots (TILE cards): name top-left, red live dot top-right. Both are tagged as the label. */
export function cardChrome(p: WidgetPreset): Layer[] {
  if (p.chrome !== 'dots') return []
  const label = (p.label ?? p.name).toUpperCase()
  return [...(label ? [{ ...asLabel(layer(textAt(p.grid, label, 0, 0), 'idle')), dirty: null }] : []), ...(p.live ? [{ ...liveDot(p.grid), dirty: null }] : [])]
}
/** The preset's layers with its chrome in front, cached per preset so callers get a stable function. */
const chromed = new WeakMap<WidgetPreset, WidgetPreset['layers']>()
/** The preset's layers plus its dot-drawn label. Cached per preset so callers get a stable function (no needless re-samples). */
export const withChrome = (p: WidgetPreset): WidgetPreset['layers'] => {
  if (p.chrome !== 'dots') return p.layers
  let f = chromed.get(p)
  if (!f) {
    // a card frame that repeats (`stableLayers`, `frameMemo`) keeps repeating with its label in front: one wrapped array per
    // card array, so a short loop (pond-waterfall's 8 marked frames) hits the repeat cache on every lap (#746)
    const wrapped = new WeakMap<Layer[], Layer[]>()
    chromed.set(p, (f = (ctx: WidgetContext) => {
      const next = p.layers(ctx)
      if (!isStable(next)) {
        const out = [...cardChrome(p), ...next], st = dirtyStamp(next)
        return st ? stampDirty(out, st.from, st.to) : out
      }
      let out = wrapped.get(next)
      if (!out) wrapped.set(next, (out = stableLayers([...cardChrome(p), ...next])))
      return out
    }))
  }
  return f
}
