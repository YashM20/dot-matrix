/**
 * What the sampling worker's build sees instead of `./light-sector.ts` (vite.config.ts `mainThreadOnly`): the same card,
 * which draws its attract loop here while nobody has touched the boat or the pattern (`localState`, #794). Its copy here
 * never reads input. Imported with its extension, so the stub's own mapping (which matches `/light-sector`) passes it by.
 * The card stays on the stub list: the desk printer still never samples it (`MAIN_THREAD_CARDS`, scripts/desk.ts).
 */
import type { WidgetPreset } from '../types'
import { lightSector } from './light-sector.ts'

export const sectorCards: WidgetPreset[] = [lightSector]
