/**
 * WebGL frames in the editor (#19, E7). A frame picks its renderer by the board rule (DESIGN.md, renderer choice): the
 * WebGL2 renderer when a layer of its frame is tagged for the GPU (`gpuIR` / `gpuValues`, today the GPU board's cards
 * as preset frames) and WebGL2 works; every other frame keeps the Canvas path, on the main thread or in the sample
 * worker. A GPU frame draws its passes at their own density and its other layers as CPU dots, like the board card.
 *
 * No new context: every GPU frame draws through the page's one shared WebGL2 context (`sharedDotGL`) and is copied into
 * its own 2D canvas, so a document of many GPU frames holds one context, as a board of many GPU cards does. The renderer
 * chunk loads only once a GPU frame is on screen (`glLoader.ts`, the boards' loader). A context lost or refused, a
 * shader that fails or a GPU timed too slow for the frame budget (`GPU_FRAME_MS`, #626) makes `drawOnGPU` return
 * undefined, and the frame loop draws that frame on Canvas as before.
 *
 * Kept on Canvas even with GPU layers: a frame running a visitor program (it samples in the IR sandbox worker, and its
 * values land a frame later), the ANIMATE timeline preview (its enter / change / exit masks work on CPU dots), and a
 * frame in the middle of a prototype transition (E4, `firingOf`: the edge's mask works on CPU dots too).
 */
import { compileCard, type CompiledCard, type StudioCard } from '../studio/doc'
import { bindingsAt, stateData } from '../studio/playback'
import { sampleLayers } from '../../engine/sampler/gridSampler'
import { hasGPULayers } from '../../engine/renderer/webgl/tag'
import type { Layer } from '../../engine/types'
import { workerFrame } from '../../workers/editorFrames'
import { dotGL, loadDotGL, subscribeDotGL } from '../glLoader'
import { TEST_HOOKS } from '../../lib/testHooks'
import { firingOf } from './machine'
import { pitchOf, themeOf, type EditorFrame } from './doc'
import type { FrameDraw } from './render'

export type FrameRenderer = 'webgl' | 'canvas'

const memo = new WeakMap<StudioCard, CompiledCard>(), tagged = new WeakMap<StudioCard, boolean>()
/** One compile per card version. Only program-free cards get here, so no program guard (the worker compiles them the same way). */
const compiledOf = (card: StudioCard) => { let c = memo.get(card); if (!c) memo.set(card, (c = compileCard(card))); return c }

/**
 * Does this card's frame carry GPU passes? Asked once per card version at t = 0 as a still frame, the way DotCanvas asks
 * a board card (a throwing frame: no). A card running a visitor program answers no: it stays with the IR sandbox.
 */
export function gpuCard(card: StudioCard): boolean {
  let g = tagged.get(card)
  if (g === undefined) {
    g = false
    if (workerFrame(card)) try { g = hasGPULayers(compiledOf(card).layers({ t: 0, data: { ...card.data }, pure: true })) } catch { /* the Canvas path reports it */ }
    tagged.set(card, g)
  }
  return g
}

/**
 * The renderer for a frame drawn with `o`, given whether WebGL2 can draw right now (`usable`: the renderer loaded, its
 * context alive, the GPU not timed too slow). Content decides, never convenience: WebGL only for a GPU card's live or
 * still frame; the timeline preview, a frame (`id`) mid prototype transition and every untagged card draw on Canvas.
 */
export function frameRenderer(card: StudioCard, o: FrameDraw, usable: boolean, id?: string): FrameRenderer {
  return usable && !o.timeline && !(id !== undefined && firingOf(id)) && gpuCard(card) ? 'webgl' : 'canvas'
}

/** WebGL2 can draw a frame now. Not loaded yet: start the fetch (frames draw on Canvas until it lands). */
function usable(): boolean {
  const gl = dotGL()
  if (gl === null) { loadDotGL(); return false }
  return !!gl && gl.webglReady() && !gl.gpuSlow()
}

/** Frame ids that drew on Canvas while the renderer chunk loaded: they draw again once it lands (`whenGL`). */
const waiting = new Set<string>()
/** `fn(frame id)` runs for each GPU frame that should draw again: the renderer just loaded (or failed to). */
export function whenGL(fn: (id: string) => void) {
  subscribeDotGL(() => { for (const id of waiting) fn(id); waiting.clear() })
}

/** The frame loop asks before sending a frame to the sample worker: a frame WebGL2 draws stays on this thread. */
export function onGPU(f: EditorFrame, o: FrameDraw): boolean {
  if (frameRenderer(f.card, o, true, f.id) !== 'webgl') return false
  const ok = usable()
  if (!ok && dotGL() === null) waiting.add(f.id)
  return ok
}

/** The layers of a frame at `o`: the same context the Canvas path samples with (`sampleCard`, its bindings included; no pointer, as no program reads it). */
export const frameLayers = (card: StudioCard, o: FrameDraw): Layer[] =>
  compiledOf(card).layers({ t: o.t, data: { ...stateData(card, o.state ?? card.states[0]?.name ?? ''), ...bindingsAt(card, o.t, o.now ?? Date.now(), o.pointer) } })

/** Per frame canvas: the picture it last drew on WebGL2 and when the next one may start. */
const spaced = new WeakMap<HTMLCanvasElement, { card: StudioCard; state?: string; next: number }>()
/** Probe stats: frames drawn on WebGL2, and GPU frames handed back to Canvas (lost, refused, too slow). */
const stats = { drawn: 0, refused: 0 }
declare global { interface Window { __editorGL?: typeof stats } }
if (TEST_HOOKS && typeof window !== 'undefined') window.__editorGL = stats

/**
 * Draw a GPU frame through the shared WebGL2 context into `canvas` at `k` canvas px per world px: the theme's surface,
 * the CPU layers' dots and the GPU passes. Returns the frame time like `drawFrame`, or undefined when this frame is not
 * the GPU's or WebGL2 could not draw it (the caller then draws it on Canvas this tick).
 */
export function drawOnGPU(canvas: HTMLCanvasElement, f: EditorFrame, k: number, o: FrameDraw): { ms: number; error?: string; pending?: boolean; stale?: boolean } | undefined {
  if (!onGPU(f, o)) return undefined
  const gl = dotGL()
  if (!gl) return undefined
  const card = f.card, pitch = pitchOf(card), W = card.grid.cols * pitch, H = card.grid.rows * pitch
  const a = performance.now(), cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k)), last = spaced.get(canvas)
  // a GPU frame that ran long spaces out the next ones of the same picture (only time moved), as on boards (GPU_SHARE)
  if (last && a < last.next && last.card === card && last.state === o.state && canvas.width === cw && canvas.height === ch) return { ms: 0 }
  let layers: Layer[]
  try { layers = frameLayers(card, o) } catch { return undefined } // the Canvas path draws it empty and says why
  const grid = { ...card.grid, pitch }, theme = themeOf(f), { cpu, passes } = gl.splitGPULayers(layers, grid, card.style, pitch)
  if (!passes.length) return undefined
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  // like `paintFrame`: the surface over the backing store, then card px scaled to it (the renderer reads its scale here)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = theme.surface
  ctx.fillRect(0, 0, cw, ch)
  ctx.setTransform(cw / W, 0, 0, ch / H, 0, 0)
  if (!gl.renderWebGL(ctx, sampleLayers(cpu, grid, card.style, theme), passes, theme, 1, gl.GPU_FRAME_MS)) { stats.refused++; return undefined }
  stats.drawn++
  const ms = performance.now() - a
  spaced.set(canvas, { card, state: o.state, next: gl.nextFrameAt(a, ms) })
  return { ms }
}
