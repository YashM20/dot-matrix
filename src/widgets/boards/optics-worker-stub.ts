/**
 * What the sampling worker's build sees instead of `./optics.ts` (vite.config.ts `mainThreadOnly`): no optics cards.
 * The viewfinder keeps the visitor's focus and shutter on the main thread, so an optics id there is an unknown preset,
 * the reply is an error and the card samples on the main thread (`src/workers/client.ts`), like the frames board.
 */
import type { WidgetPreset } from '../types'

export const opticsBoard: WidgetPreset[] = []
