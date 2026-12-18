/**
 * What the sampling worker's build sees instead of `./arcade.ts` (vite.config.ts `mainThreadOnly`): all four cards,
 * numbered as on the board. Each draws its attract loop here while nobody plays and no best is stored (a card's
 * `localState`, `./arcade-kit.ts` and `./arcade-pinball.ts`, #707); a game in play stays on the main thread.
 */
import { numberBoard } from '../numbered'
import type { WidgetPreset } from '../types'
import { hoplineCard } from './arcade-hopline'
import { knockCard } from './arcade-knock'
import { pinballCard } from './arcade-pinball'
import { poiseCard } from './arcade-poise'

// the board's order, so the numbers match
export const arcadeBoard: WidgetPreset[] = numberBoard([knockCard, hoplineCard, poiseCard, pinballCard])
