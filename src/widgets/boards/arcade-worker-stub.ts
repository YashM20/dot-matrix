/**
 * What the sampling worker's build sees instead of `./arcade.ts` (vite.config.ts `mainThreadOnly`): no arcade cards.
 * The games keep their state where the input is, on the main thread, so an arcade id there is an unknown preset, the
 * reply is an error and the card samples on the main thread (`src/workers/client.ts`), like the tree board.
 */
import type { WidgetPreset } from '../types'

export const arcadeBoard: WidgetPreset[] = []
