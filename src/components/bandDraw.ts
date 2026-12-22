/**
 * The strip drawer's lazy chunk (#794), loaded by `./bandsLoader.ts` on a device slow enough to band a dense card: the
 * engine's strip rasterizer and the card-side draw that only runs once it has made a drawer. Kept out of first load.
 */
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import type { BandDrawer } from '../engine/renderer/canvasBands'
import { renderCanvas } from '../engine/renderer/canvasRenderer'
import { renderCanvasBuffer } from '../engine/renderer/canvasBuffer'
import type { DotInstance } from '../engine'
import { splitChunk } from '../site/split'
import { finishDraw, prepareCanvas, type Surface } from './canvasDraw'

export { createBufferBandDrawer, createDotsBandDrawer } from '../engine/renderer/canvasBands'

/** Blit a finished strip-banded static still onto `canvas` at once (falls back to one-shot draw if size moved). */
export function blitBand(s: Surface, canvas: HTMLCanvasElement, drawer: BandDrawer, dotsCount: number, drawn: Record<string, number>, buf?: DotBuffer, dots?: DotInstance[]) {
  const context = prepareCanvas(s, canvas)
  if (!context) { drawer.dispose(); return }
  if (drawer.bw === s.bw && drawer.bh === s.bh && drawer.scale === s.scale) {
    drawer.blit(context)
  } else {
    drawer.dispose()
    context.clearRect(0, 0, s.width, s.height)
    if (buf) renderCanvasBuffer(context, buf, undefined, splitChunk()); else if (dots) renderCanvas(context, dots)
  }
  finishDraw(s, canvas, dotsCount, drawn)
}
