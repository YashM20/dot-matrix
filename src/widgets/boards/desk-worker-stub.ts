/**
 * What the sampling worker's build sees instead of `./desk.ts` (vite.config.ts `mainThreadOnly`): no desk cards.
 * The printer reads this tab's visit and keeps its paper on the main thread, so a desk id there is an unknown preset,
 * the reply is an error and the card samples on the main thread (`src/workers/client.ts`), like the optics board.
 */
import type { WidgetPreset } from '../types'

export const deskBoard: WidgetPreset[] = []
