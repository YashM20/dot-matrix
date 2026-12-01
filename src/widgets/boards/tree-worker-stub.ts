/**
 * What the sampling worker's build sees instead of `./tree.ts` (vite.config.ts `mainThreadOnly`): no tree cards.
 * The world tree keeps the visitor's splits on the main thread, so a tree id there is an unknown preset, the reply is
 * an error and the card samples on the main thread (`src/workers/client.ts`), like the pond and physics boards.
 */
import type { WidgetPreset } from '../types'

export const treeBoard: WidgetPreset[] = []
