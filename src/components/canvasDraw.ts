/**
 * DotCanvas's canvas draws: a dot list (on the CPU or through WebGL2), a struct-of-arrays buffer (or the worker's
 * rasterized bitmap of one) and the fill of a banded first frame (./firstFrame.ts). `useCanvasDraw` binds them to a card.
 */
import { renderCanvas } from '../engine/renderer/canvasRenderer'
import { renderCanvasBuffer, renderCanvasDirty } from '../engine/renderer/canvasBuffer'
import type { BandDrawer } from '../engine/renderer/canvasBands'
import type { DotBuffer } from '../engine/buffer/dotBuffer'
import type { GPUPass } from '../engine/renderer/webgl/passes'
import type { DotInstance, ThemeTokens } from '../engine'
import type { ControlInput } from '../hooks/useControlInput'
import { splitChunk } from '../site/split'
import { drawn as drawnStat } from '../site/stats'
import type { dotGL } from './glLoader'
import type { BandFrame } from './firstFrame'

/** The card's canvas surface as of its latest render. */
export interface Surface {
  /** Logical grid px, the backing scale, and the backing size (`width × scale` by `height × scale`, rounded). */
  width: number
  height: number
  scale: number
  bw: number
  bh: number
  theme: ThemeTokens
  /** Draw through WebGL2 (`gl`, the loaded renderer); `gpuCard`: picked for its GPU layers, not forced. */
  webgl: boolean
  gl: ReturnType<typeof dotGL>
  gpuCard: boolean
  gpuFade: { readonly current: number }
  /** The canvas this card last drew on (null: none yet). */
  painted: { current: HTMLCanvasElement | null }
  /** Cancel a banded first frame still running: any other draw on the card replaces it. */
  stopBand: () => void
  /** Re-render the card (a GPU timed too slow hands it to the CPU). */
  bump: () => void
  input: Pick<ControlInput, 'drawn'>
}

function prepareCanvas(s: Surface, canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) return null
  if (canvas.width !== s.bw || canvas.height !== s.bh) { canvas.width = s.bw; canvas.height = s.bh }
  context.setTransform(s.scale, 0, 0, s.scale, 0, 0)
  return context
}

/**
 * `drawn` = the data this frame shows (dev latency probe: answers the input events it reflects); `fallback` = the whole
 * frame on the CPU (or a function sampling it), drawn when WebGL2 fails or the GPU is timed too slow for the frame. A
 * function returning null draws nothing this frame (the next live frame comes from the CPU path).
 */
export function drawFrame(s: Surface, canvas: HTMLCanvasElement, frame: DotInstance[], drawn: Record<string, number>, passes: GPUPass[], fallback: DotInstance[] | (() => DotInstance[] | null)) {
  const context = prepareCanvas(s, canvas)
  if (!context) return
  const { gl } = s
  s.stopBand(); s.painted.current = canvas
  context.clearRect(0, 0, s.width, s.height)
  if (!s.webgl || !gl || !gl.renderWebGL(context, frame, passes, s.theme, s.gpuFade.current, gl.GPU_FRAME_MS)) {
    const cpu = typeof fallback === 'function' ? fallback() : fallback
    if (cpu) renderCanvas(context, cpu)
    if (s.gpuCard && gl && gl.gpuSlow()) s.bump()
  }
  drawnStat.dots += frame.length
  s.input.drawn(drawn)
}

/**
 * Draw a struct-of-arrays frame (live frames without a transient: sampled into a buffer here or in the worker).
 * A worker frame may come rasterized already: then it is one blit, if it still matches the backing size.
 */
export function drawBufferFrame(s: Surface, canvas: HTMLCanvasElement, buf: DotBuffer, drawn: Record<string, number>, bitmap?: ImageBitmap, prev?: DotBuffer) {
  const context = canvas.getContext('2d')
  if (!context) { bitmap?.close(); return }
  const { bw, bh, width, height, scale } = s
  s.stopBand(); s.painted.current = canvas
  const resized = canvas.width !== bw || canvas.height !== bh
  if (resized) { canvas.width = bw; canvas.height = bh }
  if (bitmap && bitmap.width === canvas.width && bitmap.height === canvas.height) {
    context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, bw, bh); context.drawImage(bitmap, 0, 0)
  } else if (prev && !resized) {
    renderCanvasDirty(context, buf, prev, width, height, scale, undefined, splitChunk())
  } else {
    context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, width, height)
    renderCanvasBuffer(context, buf, undefined, splitChunk())
  }
  drawnStat.dots += buf.n
  bitmap?.close()
  s.input.drawn(drawn)
}

function finishDraw(s: Surface, canvas: HTMLCanvasElement, dotsCount: number, drawn: Record<string, number>) {
  s.painted.current = canvas
  drawnStat.dots += dotsCount
  s.input.drawn(drawn)
}

/** Fill a finished banded first frame at the surface's backing size, as `drawBufferFrame` draws a full frame. */
export function fillBand(s: Surface, canvas: HTMLCanvasElement, f: BandFrame, drawn: Record<string, number>) {
  const context = prepareCanvas(s, canvas)
  if (!context) { f.dispose?.(); return }
  context.clearRect(0, 0, s.width, s.height)
  const samePx = !f.px || (f.px.bw === s.bw && f.px.bh === s.bh && f.px.scale === s.scale)
  if (f.fill && samePx) f.fill(context)
  else { f.dispose?.(); renderCanvasBuffer(context, f.buf, undefined, splitChunk()) }
  finishDraw(s, canvas, f.buf.n, drawn)
}

/** Draw a static still directly from its sampled `DotBuffer` on fast (1x-class) devices (#794). */
export function drawStaticBuffer(s: Surface, canvas: HTMLCanvasElement, buf: DotBuffer, dotsCount: number, drawn: Record<string, number>) {
  const context = prepareCanvas(s, canvas)
  if (!context) return
  s.stopBand()
  context.clearRect(0, 0, s.width, s.height)
  renderCanvasBuffer(context, buf, undefined, splitChunk())
  finishDraw(s, canvas, dotsCount, drawn)
}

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
