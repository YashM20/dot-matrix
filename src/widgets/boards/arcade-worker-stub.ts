/**
 * What the sampling worker's build sees instead of `./arcade.ts` (vite.config.ts `mainThreadOnly`): KNOCK, HOPLINE and
 * POISE, numbered as on the board, which draw their attract loop here while nobody plays (`./arcade-kit.ts`, #707).
 * PINBALL keeps its live table on the main thread, so its id is unknown here: the reply is an error and the card
 * samples on the main thread (`src/workers/client.ts`), like the tree board.
 */
import { numberBoard } from '../numbered'
import type { WidgetPreset } from '../types'
import { hoplineCard } from './arcade-hopline'
import { knockCard } from './arcade-knock'
import { poiseCard } from './arcade-poise'

// the board's order without PINBALL, its last card, so the numbers match
export const arcadeBoard: WidgetPreset[] = numberBoard([knockCard, hoplineCard, poiseCard])
