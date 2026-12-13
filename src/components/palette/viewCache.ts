import { byGroup, rank } from './fuzzy'
import { sortedPaletteItems, type PaletteItem } from './api'
import { warmBlurbs } from '../useBlurbs'
import { isPro } from '../../site/pro'

export const PALETTE_MAX_ROWS = 60

export type GroupedRow = ReturnType<typeof byGroup<ReturnType<typeof rank<PaletteItem>>[number]>>[number]

const emptyCache = new WeakMap<PaletteItem[], GroupedRow[]>()

/** Cached empty-query grouped palette results so repeated and idle-warmed opens skip fuzzy ranking (#683). */
export function emptyPaletteResults(items: PaletteItem[]): GroupedRow[] {
  let out = emptyCache.get(items)
  if (!out) { out = byGroup(rank(items, '', PALETTE_MAX_ROWS)); emptyCache.set(items, out) }
  return out
}

/** Pre-computes empty-query grouped results and preloads board blurbs during idle so cold open matches warm (#683). */
export function warmPaletteView() {
  emptyPaletteResults(sortedPaletteItems(undefined, isPro()))
  warmBlurbs()
}
