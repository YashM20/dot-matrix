/**
 * Presets known to this page, filled as board chunks load (`manifest.loadBoard`) or all at once by the
 * eager registry (`./index.ts`). Lookups are by the layers function `withChrome(p)` hands out, which is
 * what the sampler sees: the static-sample cache (`useDotField`) and the worker path (`workers/client`)
 * read this instead of importing every board.
 */
import { narrowForm, withChrome } from './chrome'
import type { WidgetPreset } from './types'

/** Layers functions of static presets (not `animated`, no `clock`): safe to cache by key. */
export const staticLayers = new WeakSet<object>()
/**
 * Preset id behind a layers function the worker can rebuild. A camera card's plain layers count: they draw its camera-off
 * frames from ctx alone, and DotWidget hands DotCanvas other layers while a feed is in use (src/components/cardFeed.ts).
 */
export const workerIds = new WeakMap<object, string>()
const byId = new Map<string, WidgetPreset>()

export function registerPresets(items: readonly WidgetPreset[]) {
  for (const p of items) {
    for (const q of p.narrow ? [p, narrowForm(p)] : [p]) {
      const layers = withChrome(q)
      if (!p.animated && !p.clock) staticLayers.add(layers)
      if (!p.mainThread) workerIds.set(layers, p.id)
    }
    if (!byId.has(p.id)) byId.set(p.id, p)
  }
}
/** A registered preset by id (only boards loaded so far). */
export const registeredPreset = (id: string): WidgetPreset | undefined => byId.get(id)
