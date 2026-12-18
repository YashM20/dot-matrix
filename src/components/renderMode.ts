/** Which renderer draws a DotCanvas card (DESIGN.md's renderer rules): SVG for a sparse still, Canvas or WebGL2 otherwise. */
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import type { DotInstance, Layer } from '../engine'
import type { WidgetContext } from '../widgets/types'

/** `webgl` (P5): the canvas surface drawn through the shared WebGL2 context; picked for cards with GPU layers when WebGL2 works. */
export type RenderMode = 'svg' | 'canvas' | 'webgl'

const CANVAS_THRESHOLD = 2000

/** The dots a frame shows (opacity and size above 0): what the SVG markup draws and the renderer choice counts. */
export function countVisible(view: DotInstance[]): number {
  let n = 0
  for (const d of view) if (d.opacity > 0 && d.r > 0) n++
  return n
}

/**
 * The surface a card draws on. A `renderer` other than `webgl` is used as it is; otherwise transients animate on canvas, a
 * sparse card hands back to SVG when they finish, and WebGL2 (forced, or a GPU card this browser can draw) draws on the canvas.
 */
export function pickMode(renderer: RenderMode | undefined, at: { webgl: boolean; animated?: boolean; live: boolean; transient: boolean; visible: number }): RenderMode {
  return renderer && renderer !== 'webgl' ? renderer : (at.webgl || at.animated || at.live || at.transient || at.visible > CANVAS_THRESHOLD ? 'canvas' : 'svg')
}

/** GPU passes in a card's first frame, per layers function (see `gpuLayers`). Live frames fill it on their first sample. */
export const gpuCache = new WeakMap<object, boolean>()
/** Does the card's first frame carry GPU passes? (A throwing frame: no.) Cached per layers function so opening a card from a board skips re-running `layers(t = 0)` (#765). */
export function gpuLayers(layers: (ctx: WidgetContext) => Layer[], data: Record<string, number>, grid: WidgetContext['grid']): boolean {
  let has = false
  try { has = hasGPULayers(layers({ t: 0, frame: 0, data, grid, pure: true })) } catch { /* throwing frame: no GPU passes */ }
  gpuCache.set(layers, has)
  return has
}
