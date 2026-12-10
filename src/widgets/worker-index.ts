/**
 * What the sample worker's build sees instead of the eager registry (`./index.ts`, vite.config.ts `mainThreadOnly`):
 * the worker's MAKE editor frames (#19, `src/workers/editorFrames.ts`) compile cards with the studio, which looks
 * presets up through `./index.ts`. Here that lookup reads the page's registry, filled one board chunk at a time (the
 * worker loads the boards a frame's preset layers name before it samples), so the worker never ships every board.
 */
import { resolveCardId } from './manifest'
import { registeredPreset } from './registry'
import type { WidgetPreset } from './types'

export * from './types'
export { boardIds } from './manifest'
export const widgetById = (id: string): WidgetPreset | undefined => registeredPreset(id) ?? registeredPreset(resolveCardId(id))
