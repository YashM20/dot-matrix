/**
 * What the sampling worker's build sees instead of `./index.ts` (vite.config.ts `mainThreadOnly`): only the pure
 * stateless waterfall loop (`pond-waterfall`), which carries no world and no `engine/life` imports. The live-world
 * pond cards stay absent so `engine/life` never ships in the worker chunk, and the maple cards stay main-thread to
 * keep their pixel art out of the worker bundle.
 */
import type { WidgetPreset } from '../../types'
import { numberBoard } from '../../numbered'
import { pondWaterfall } from './waterfall'

const slots = Array.from({ length: 9 }, () => ({ numbered: true }) as WidgetPreset)
export const pondBoard: WidgetPreset[] = numberBoard([...slots, pondWaterfall]).slice(9)
/** No sources in the worker either (the light hub is a main-thread `Source`). */
export const pondSources = []
