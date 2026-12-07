/**
 * What the sampling worker's build sees instead of `./light-sector.ts` (vite.config.ts `mainThreadOnly`): no sector
 * light card. It keeps the visitor's boat and flash pattern on the main thread, so its id there is an unknown preset,
 * the reply is an error and the card samples on the main thread (`src/workers/client.ts`), like OPTICS.
 */
import type { WidgetPreset } from '../types'

export const sectorCards: WidgetPreset[] = []
