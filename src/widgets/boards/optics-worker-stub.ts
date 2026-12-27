/**
 * What the sampling worker's build sees instead of `./optics.ts` (vite.config.ts `mainThreadOnly`). The viewfinder keeps
 * the visitor's focus and shutter on the main thread, so its id there is an unknown preset, the reply is an error and
 * it samples on the main thread (`src/workers/client.ts`), like the frames board. The darkroom draws its attract loop
 * here while nobody has touched it and the roll is empty (`localState`, #794, #917); its copy here never reads input.
 * Imported with its extension, like the sector light's stub.
 */
import type { WidgetPreset } from '../types'
import { darkroomCards } from './optics-darkroom.ts'

export const opticsBoard: WidgetPreset[] = darkroomCards
