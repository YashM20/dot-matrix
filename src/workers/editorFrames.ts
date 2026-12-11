/**
 * MAKE editor frames in the sample worker (#19, E7). The worker imports this lazily, on the first editor request, so
 * the worker's first chunk barely grows: the studio compile and the playback load only on the editor page. In the
 * worker's build the studio's preset lookup reads the registry (`src/widgets/worker-index.ts`), and the worker loads
 * the board chunk of each preset layer first, so it never ships every board.
 *
 * A frame is its card spec (plain JSON) plus how to sample it; the worker keeps each frame's last spec and its
 * compile, samples it like `editor/render.ts` `frameDots`, and rasterizes it the way `drawFrame` does (the surface,
 * then the dots through `renderCanvas`) on an `OffscreenCanvas`, so the page only blits the bitmap.
 *
 * Only cards with no visitor programs come here (`workerFrame`): those run in the IR sandbox worker under its
 * watchdog (`src/engine/ir/sandbox`), and that stays their one place. Plain module, so a Node check can call `drawSpec`.
 */
import { compileCard, type CompiledCard, type StudioCard } from '../components/studio/doc'
import { sampleCard, sampleCardInto, stateData, timelineFrame, type FrameInput } from '../components/studio/playback'
import { createDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import { renderCanvasBuffer } from '../engine/renderer/canvasBuffer'
import { renderCanvas } from '../engine/renderer/canvasRenderer'
import { widgetById } from '../widgets'
import type { DotInstance, ThemeTokens } from '../engine/types'
import type { EditorFrameRequest } from './protocol'

/** A layer that runs a visitor's program: an IR layer, a sites layer reading anything but `1`, a spec layer with a source. */
const runsProgram = (l: StudioCard['layers'][number]) =>
  l.kind === 'ir' || (l.kind === 'sites' && (l.src || '1').trim() !== '1') || (l.kind === 'spec' && 'src' in l.spec && typeof l.spec.src === 'string')

/** The worker may sample this card: no visitor program in it (hidden layers included: a toggle must not move it). */
export const workerFrame = (card: StudioCard): boolean => !card.layers.some(runsProgram)

/** Each editor frame's last spec and its compile, by the client's card id. */
const specs = new Map<number, { card: StudioCard; compiled: CompiledCard }>()
export const dropSpec = (card: number) => { specs.delete(card) }

/** The frame's dots for a request (throws when it can't: the page then samples that frame itself). */
export function specDots(req: EditorFrameRequest): { card: StudioCard; dots: DotInstance[] } {
  if (req.spec) {
    if (!workerFrame(req.spec)) throw new Error('a card with programs samples in the IR sandbox')
    const compiled = compileCard(req.spec)
    // a missing preset is one this build of the worker leaves out (main-thread boards): the page draws that frame
    const missing = req.spec.layers.find(l => l.kind === 'preset-layer' && (!widgetById(l.params.preset) || widgetById(l.params.preset)!.media))
    if (missing) throw new Error(`preset ${missing.kind === 'preset-layer' ? missing.params.preset : ''} is main-thread only`)
    specs.set(req.card, { card: req.spec, compiled })
  }
  const at = specs.get(req.card)
  if (!at) throw new Error('no spec for this frame')
  const { card, compiled } = at, o = req.o
  const inp: FrameInput = { card, compiled, theme: req.theme, pointer: o.pointer }
  const dots = o.timeline ? timelineFrame(inp, o.t) : sampleCard(inp, o.t, stateData(card, o.state ?? card.states[0]?.name ?? ''))
  return { card, dots }
}

/** Draw a frame's dots like `drawFrame`: the theme's surface, then the dots scaled from card px to the backing size. */
export function paintFrame(ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, card: StudioCard, dots: DotInstance[], theme: ThemeTokens, w: number, h: number) {
  const pitch = card.grid.pitch ?? 4, W = card.grid.cols * pitch, H = card.grid.rows * pitch
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, w, h)
  ctx.setTransform(w / W, 0, 0, h / H, 0, 0)
  renderCanvas(ctx as CanvasRenderingContext2D, dots)
}
/** Buffer-path counterpart of `paintFrame`: draws a `DotBuffer` directly without `DotInstance` allocations. */
export function paintFrameBuffer(ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, card: StudioCard, buf: DotBuffer, theme: ThemeTokens, w: number, h: number) {
  const pitch = card.grid.pitch ?? 4, W = card.grid.cols * pitch, H = card.grid.rows * pitch
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, w, h)
  ctx.setTransform(w / W, 0, 0, h / H, 0, 0)
  renderCanvasBuffer(ctx as CanvasRenderingContext2D, buf)
}

const specBuf = createDotBuffer(256)
/** Sample and rasterize one editor frame into `canvas`; returns its bitmap. */
export function drawSpec(req: EditorFrameRequest, canvas: OffscreenCanvas): ImageBitmap {
  const { w, h } = req.px
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2d context in the worker')
  if (req.o.timeline) {
    const { card, dots } = specDots(req)
    paintFrame(ctx, card, dots, req.theme, w, h)
    return canvas.transferToImageBitmap()
  }
  // non-timeline frames sample directly into the reusable DotBuffer (zero per-dot object allocs)
  if (req.spec) {
    if (!workerFrame(req.spec)) throw new Error('a card with programs samples in the IR sandbox')
    const compiled = compileCard(req.spec)
    const missing = req.spec.layers.find(l => l.kind === 'preset-layer' && (!widgetById(l.params.preset) || widgetById(l.params.preset)!.media))
    if (missing) throw new Error(`preset ${missing.kind === 'preset-layer' ? missing.params.preset : ''} is main-thread only`)
    specs.set(req.card, { card: req.spec, compiled })
  }
  const at = specs.get(req.card)
  if (!at) throw new Error('no spec for this frame')
  const { card, compiled } = at, o = req.o
  const inp: FrameInput = { card, compiled, theme: req.theme, pointer: o.pointer }
  sampleCardInto(inp, o.t, stateData(card, o.state ?? card.states[0]?.name ?? ''), specBuf)
  paintFrameBuffer(ctx, card, specBuf, req.theme, w, h)
  return canvas.transferToImageBitmap()
}
