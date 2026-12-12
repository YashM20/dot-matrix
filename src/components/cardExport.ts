/**
 * What a card's own actions save (#502): the full scene at every viewport width. Under its breakpoint a card with a
 * phone form (`WidgetPreset.narrow`, #467) draws a crop of the scene so it fits the screen; that crop is display only.
 * PNG, SVG and the wallpaper maker take the wide preset, its layers and its grid (at the pitch the card draws now).
 * A card without a phone form, or one shown in its wide form, passes through as is.
 */
import { withChrome } from '../widgets/chrome'
import type { WidgetPreset } from '../widgets/types'
import type { CardActionArgs } from './xray/store'

/** `wide`: the card's preset before the screen picked a form. `sized`: a `size` override set the grid, so it stays. */
export function exportArgs(wide: WidgetPreset, a: CardActionArgs, sized = false): CardActionArgs {
  if (a.preset === wide) return a
  return { ...a, preset: wide, layers: withChrome(wide), grid: sized ? a.grid : { ...wide.grid, pitch: a.grid.pitch } }
}
