/**
 * What the sampling worker's build sees instead of `./index.ts` (vite.config.ts `mainThreadOnly`): the pure
 * stateless pond cards (`pond-waterfall`, `pond-maple`, `pond-maple-mono`), which carry no world and no
 * `engine/life` imports. The live-world pond cards stay absent so `engine/life` never ships in the worker chunk.
 */
import type { WidgetPreset } from '../../types'
import { numberBoard } from '../../numbered'
import { pondWaterfall } from './waterfall'
import { pondMaple, pondMapleMono } from './maple'

const slots = Array.from({ length: 9 }, () => ({ numbered: true }) as WidgetPreset)
export const pondBoard: WidgetPreset[] = numberBoard([...slots, pondWaterfall, pondMaple, pondMapleMono]).slice(9)
/** No sources in the worker either (the light hub is a main-thread `Source`). */
export const pondSources = []
