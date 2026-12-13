import { byGroup, rank } from './fuzzy'
import { sortedPaletteItems, type PaletteItem } from './api'
import { warmBlurbs } from '../useBlurbs'
import { isPro } from '../../site/pro'

export const PALETTE_MAX_ROWS = 60

export type GroupedRow = ReturnType<typeof byGroup<ReturnType<typeof rank<PaletteItem>>[number]>>[number]

const emptyCache = new WeakMap<PaletteItem[], GroupedRow[]>()
let warmEmpty: GroupedRow[] | null = null
let warmPro: boolean | null = null

/** Cached empty-query grouped palette results so repeated and idle-warmed opens skip fuzzy ranking (#683). */
export function emptyPaletteResults(items: PaletteItem[]): GroupedRow[] {
  let out = emptyCache.get(items)
  if (!out) { out = byGroup(rank(items, '', PALETTE_MAX_ROWS)); emptyCache.set(items, out) }
  return out
}

/** Fast O(1) read of the pre-warmed empty-query list for frame 1 when Pro state matches (#683). */
export function peekEmptyPaletteResults(pro: boolean): GroupedRow[] | null {
  return warmPro === pro ? warmEmpty : null
}

/** Pre-computes empty-query grouped results and preloads board blurbs during idle so cold open matches warm (#683). */
export function warmPaletteView() {
  const pro = isPro()
  warmEmpty = emptyPaletteResults(sortedPaletteItems(undefined, pro))
  warmPro = pro
  warmBlurbs()
}
