/// <reference lib="webworker" />
/**
 * Module worker: samples animated preset cards off the main thread (see `protocol.ts`, `client.ts`) and,
 * when asked (`px`), rasterizes the frame on an `OffscreenCanvas` with the same buffer renderer, so the
 * main thread only blits one `ImageBitmap` per card and frame.
 *
 * Boards load lazily, one chunk per board (`widgets/manifest.ts` `loadBoard`, docs/living-matter/F0-foundation.md
 * §7 R13): this chunk carries the sampler and the renderer, not the cards. A card's first request waits for its
 * board's chunk once (the main thread drew that first frame itself; later frames keep the last one on screen until
 * the reply lands); a card whose board is unknown or fails to load gets an error reply and samples on the main thread.
 */
import { handleSample, type DropCameraRequest, type DropRequest, type EditorFrameRequest, type FactsReply, type FactsRequest, type SampleReply, type SampleRequest, type StableFrameCache, type StaticRevealCache, type WarmReply, type WarmRequest } from './protocol'
import { renderCanvasBuffer } from '../engine/renderer/canvasBuffer'
import { splitFrom } from '../site/split'
import { dotBufferOver } from '../engine/buffer/dotBuffer'
import type { Raster } from '../engine/raster'
import { loadBoard } from '../widgets/manifest'
import { registeredPreset } from '../widgets/registry'
import { catalog } from '../widgets/catalog'
import { sameTheme } from './sameTheme'
import { factsFor } from '../widgets/drawnFacts'
import { primeCard } from './prime'

/** Card id → board (the generated catalog: every card, about 2.7 kB gz, so the first request needs one chunk fetch only). */
let boardOf: Map<string, string> | undefined
/** Load the board chunk behind `preset`; never throws, `handleSample` reports a miss (unknown card, failed fetch). */
async function loadPresetBoard(preset: string): Promise<void> {
  const board = (boardOf ??= new Map(catalog.map(([slug, , board]) => [slug, board]))).get(preset)
  try { if (board) await loadBoard(board) } catch { /* the error reply sends the card to the main thread; the next card retries */ }
}

// cast: this file runs as a dedicated worker, but with the DOM lib loaded too the checker types `self` as Window
const scope = self as unknown as DedicatedWorkerGlobalScope
/** Single shared OffscreenCanvas for synchronous preset rasterization (transferToImageBitmap detaches cleanly). */
let presetCanvas: OffscreenCanvas | undefined
const canvases = new Map<number, OffscreenCanvas>()
/** Cached un-revealed static frames for cards currently running their entrance reveal (#794). */
const staticCache: StaticRevealCache = new Map()
/** Last rendered stable frame per card so unchanged live frames skip sampling and rasterization (#794). */
const stableCache: StableFrameCache = new Map()
/** Cards whose request waits for a board chunk; a drop meanwhile removes the card, so no canvas is made for it. */
const waiting = new Set<number>()
/** MAKE editor frames (#19): their module (the studio compile and playback) loads on the first editor request only. */
let editor: Promise<typeof import('./editorFrames')> | undefined
/** Live camera luma / silhouette state (#794): loaded on the first camera request only so other boards never fetch it. */
let camMod: typeof import('./cameraFrames') | undefined
let camLoading: Promise<typeof import('./cameraFrames') | undefined> | undefined

scope.addEventListener('message', (e: MessageEvent<SampleRequest | EditorFrameRequest | DropRequest | DropCameraRequest | WarmRequest | FactsRequest>) => {
  const req = e.data
  if (req.kind === 'warm') {
    const reply = () => { if (req.prime) primeCard(req.preset); scope.postMessage({ kind: 'warm', preset: req.preset } satisfies WarmReply) }
    if (registeredPreset(req.preset)) { reply(); return }
    void loadPresetBoard(req.preset).then(reply)
    return
  }
  if (req.kind === 'dropCamera') { camMod?.dropCameraSession(req.session); void camLoading?.then(m => m?.dropCameraSession(req.session)); return }
  if (req.kind === 'drop') { canvases.delete(req.card); waiting.delete(req.card); staticCache.delete(req.card); stableCache.delete(req.card); void editor?.then(m => m.dropSpec(req.card)); return }
  if (req.kind === 'editor') { void editorFrame(req); return }
  if (req.kind === 'facts') { void facts(req); return }
  req.theme = sameTheme(req.theme)
  if (registeredPreset(req.preset) && (!req.camera || camMod)) { answer(req, true); return }
  waiting.add(req.card)
  const loads: Promise<unknown>[] = []
  if (!registeredPreset(req.preset)) loads.push(loadPresetBoard(req.preset))
  if (req.camera && !camMod) loads.push((camLoading ??= import('./cameraFrames').then(m => (camMod = m), () => { camLoading = undefined; return undefined })))
  void Promise.all(loads).then(() => answer(req, waiting.delete(req.card)))
})

/** Sample (and, when asked and the card is still mounted, rasterize) one frame and post it back. */
function answer(req: SampleRequest, raster: boolean) {
  let media: Record<string, Raster | undefined> | undefined
  if (req.camera) {
    try {
      if (!raster) { scope.postMessage({ kind: 'error', card: req.card, seq: req.seq, message: 'dropped' } satisfies SampleReply); return }
      if (!camMod) { scope.postMessage({ kind: 'error', card: req.card, seq: req.seq, message: 'camera module unavailable' } satisfies SampleReply); return }
      media = camMod.cameraMedia(req.camera)
    } catch (error) {
      scope.postMessage({ kind: 'error', card: req.card, seq: req.seq, message: error instanceof Error ? error.message : String(error) } satisfies SampleReply)
      return
    } finally {
      req.camera.frame?.close()
    }
  }
  const reply = handleSample(req, media, staticCache, stableCache)
  if (reply.kind === 'same') {
    const moved: Transferable[] = []
    if (reply.bytes) moved.push(reply.bytes)
    if (reply.ext) moved.push(reply.ext)
    scope.postMessage(reply, moved)
    return
  }
  if (reply.kind !== 'frame') { scope.postMessage(reply); return }
  if (raster && req.px && typeof OffscreenCanvas !== 'undefined') {
    const { w, h, scale } = req.px
    const canvas = (presetCanvas ??= new OffscreenCanvas(w, h))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const buf = dotBufferOver(reply.capacity, reply.bytes, reply.palette, reply.ext)
      buf.n = reply.n; buf.shape = reply.shape; buf.roundness = reply.roundness; buf.pitch = reply.pitch; buf.joints = reply.joints
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); ctx.setTransform(scale, 0, 0, scale, 0, 0)
      renderCanvasBuffer(ctx, buf, undefined, splitFrom(req.px.split))
      reply.bitmap = canvas.transferToImageBitmap()
    }
  }
  const moved: Transferable[] = reply.ext ? [reply.bytes, reply.ext] : [reply.bytes]
  if (reply.bitmap) moved.push(reply.bitmap)
  scope.postMessage(reply, moved)
}

/** A card's facts (the card page's time-of-day facts, #794): its board first if it is not here yet. */
async function facts(req: FactsRequest) {
  if (!registeredPreset(req.preset)) await loadPresetBoard(req.preset)
  const p = registeredPreset(req.preset)
  let reply: FactsReply
  try { reply = p ? { kind: 'facts', card: req.card, facts: factsFor(p, sameTheme(req.theme), true) } : { kind: 'error', card: req.card, seq: 0, message: `unknown preset ${req.preset}` } } catch (error) {
    reply = { kind: 'error', card: req.card, seq: 0, message: error instanceof Error ? error.message : String(error) }
  }
  scope.postMessage(reply)
}

/** One editor frame: sampled and rasterized here, or an error reply (the page then draws that frame itself). */
async function editorFrame(req: EditorFrameRequest) {
  let reply: SampleReply
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas in this worker')
    // the canvas first: a drop that lands while the module or a board loads deletes it, and the spec goes below
    let canvas = canvases.get(req.card)
    if (!canvas) canvases.set(req.card, (canvas = new OffscreenCanvas(req.px.w, req.px.h)))
    const m = await (editor ??= import('./editorFrames'))
    // the boards its preset layers name, before the compile looks them up (the worker's registry fills per board)
    for (const l of req.spec?.layers ?? []) if (l.kind === 'preset-layer' && !registeredPreset(l.params.preset)) await loadPresetBoard(l.params.preset)
    reply = { kind: 'bitmap', card: req.card, seq: req.seq, t: req.o.t, bitmap: m.drawSpec(req, canvas) }
    if (canvases.get(req.card) !== canvas) m.dropSpec(req.card) // dropped meanwhile: keep no spec for it
  } catch (error) {
    reply = { kind: 'error', card: req.card, seq: req.seq, message: error instanceof Error ? error.message : String(error) }
  }
  scope.postMessage(reply, reply.kind === 'bitmap' ? [reply.bitmap] : [])
}
