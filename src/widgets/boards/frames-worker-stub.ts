/**
 * What the sampling worker's build sees instead of `./frames.ts` (vite.config.ts `mainThreadOnly`): no frames cards.
 * The rain window keeps the visitor's wipes and knocks on the main thread, so a frames id there is an unknown preset,
 * the reply is an error and the card samples on the main thread (`src/workers/client.ts`), like the tree board.
 */
import type { WidgetPreset } from '../types'

export const framesBoard: WidgetPreset[] = []
