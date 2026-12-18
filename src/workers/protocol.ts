/**
 * Worker sampling protocol + the worker-side handler (MASTER-PLAN §3.11). The preset module runs in the
 * worker: a request names a preset by id, the worker builds its layers with `withChrome`, samples them into
 * a `DotBuffer` over the `ArrayBuffer` the main thread handed over (transferred), and transfers it back.
 * Presets come from the registry (`widgets/registry.ts`): the worker fills it one board chunk at a time
 * (`sampleWorker.ts`), headless checks by importing the eager registry (`src/widgets`).
 * Plain module so headless checks can call `handleSample` without a Worker.
 */
import { sampleLayersInto } from '../engine/sampler/gridSampler'
import { createDotBuffer, dotBufferOver, paletteOf } from '../engine/buffer/dotBuffer'
import { maskByName, type MaskName } from '../engine/motion/masks'
import { revealBuffer } from '../engine/motion/reveal'
import type { DotStyle, GridConfig, JointGeom, ThemeTokens } from '../engine/types'
import { narrowForm, withChrome } from '../widgets/chrome'
import { registeredPreset, workerIds } from '../widgets/registry'
import { dot480 } from '../engine/theme/tokens'
import type { StudioCard } from '../components/studio/doc'

export interface SampleRequest {
  kind: 'sample'; card: number; seq: number; preset: string
  t: number; frame: number; data: Record<string, number>
  grid: GridConfig; style: DotStyle; theme: ThemeTokens
  /** A retired frame's backing store to sample into (transferred), with its dot capacity. */
  bytes?: ArrayBuffer; capacity?: number
  /** Its squares channels (`DotBuffer.ext`), transferred with `bytes` when the frame had them. */
  ext?: ArrayBuffer
  /**
   * Also rasterize the frame (worker `OffscreenCanvas`) at this backing size / scale, so the main thread only blits it;
   * `split`: dots a split fill holds (the `split` flag, src/site/split.ts; 0 or absent = one fill).
   */
  px?: { w: number; h: number; scale: number; split?: number }
  /** Optional buffer-level reveal applied in the worker (e.g. card entrance). */
  reveal?: { p: number; mask?: MaskName; edge?: number; exit?: boolean }
}
/**
 * One MAKE editor frame (#19, E7): the frame's card as its plain spec (sent only when it changed since the last
 * request for this `card`; the worker keeps the last one and its compile), how to sample it (`editor/render.ts`
 * `FrameDraw`), and the canvas backing size. The worker samples it with the studio playback and rasterizes it the
 * way `drawFrame` does, so the reply is an `ImageBitmap` the main thread only blits.
 */
export interface EditorFrameRequest {
  kind: 'editor'; card: number; seq: number
  spec?: StudioCard
  theme: ThemeTokens
  o: { timeline?: boolean; t: number; state?: string; pointer?: { x: number; y: number; down: boolean } }
  px: { w: number; h: number }
}
/** The card unmounted: free its worker-side canvas. */
export interface DropRequest { kind: 'drop'; card: number }
/**
 * A heavy card's page is loading (#794): load the card's board now and draw it once, so the card's first frame request
 * finds the board, the card's caches and warm code. No reply.
 */
export interface WarmRequest { kind: 'warm'; preset: string }
export type SampleReply =
  | { kind: 'frame'; card: number; seq: number; t: number; n: number; capacity: number; bytes: ArrayBuffer; palette: readonly string[]; shape?: DotStyle['shape']; roundness?: number; pitch?: number; bitmap?: ImageBitmap; ext?: ArrayBuffer; joints?: JointGeom[] }
  | { kind: 'bitmap'; card: number; seq: number; t: number; bitmap: ImageBitmap }
  | { kind: 'error'; card: number; seq: number; message: string }

/**
 * A throwaway frame of a registered worker card at t = 0 on its own grid, style and the default theme (`WarmRequest`):
 * it builds what the card's first frame builds (a baked still, a painted scene) and warms the sampler. Returns its dots,
 * or -1 when the worker doesn't draw this card (not loaded, live media only, main-thread state) or the frame throws.
 */
export function warmSample(preset: string): number {
  const p = registeredPreset(preset), layers = p && withChrome(p)
  if (!p || !layers || workerIds.get(layers) !== p.id) return -1
  try { return sampleLayersInto(layers({ t: 0, frame: 0, data: { ...p.defaults }, grid: p.grid }), p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows)).n }
  catch { return -1 }
}

/** Sample one frame of a registered preset; the reply's `bytes` must be transferred. */
export function handleSample(req: SampleRequest): SampleReply {
  try {
    const p = registeredPreset(req.preset)
    if (!p) return { kind: 'error', card: req.card, seq: req.seq, message: `unknown preset ${req.preset}` }
    const { grid, theme } = req
    const src = p.narrow && grid.cols === p.narrow.grid.cols && grid.rows === p.narrow.grid.rows ? narrowForm(p) : p
    // a size curve is a function, so no request carries one (DotCanvas sends the style's plain fields): the card's own (#794)
    const style = req.style.sizeCurve || !src.style.sizeCurve ? req.style : { ...req.style, sizeCurve: src.style.sizeCurve }
    const buf = req.bytes && req.bytes.byteLength && req.capacity ? dotBufferOver(req.capacity, req.bytes, [], req.ext) : createDotBuffer(grid.cols * grid.rows)
    if (req.reveal && req.reveal.p <= 0 && !req.reveal.exit) {
      buf.n = 0; buf.palette = paletteOf(theme)
    } else {
      sampleLayersInto(withChrome(src)({ t: req.t, frame: req.frame, data: req.data, grid }), grid, style, theme, buf)
      if (req.reveal) revealBuffer(buf, { cols: grid.cols, rows: grid.rows, pitch: grid.pitch ?? theme.gridPx, p: req.reveal.p, mask: maskByName(req.reveal.mask), edge: req.reveal.edge, exit: req.reveal.exit })
    }
    return { kind: 'frame', card: req.card, seq: req.seq, t: req.t, n: buf.n, capacity: buf.capacity, bytes: buf.bytes, palette: buf.palette, shape: buf.shape, roundness: buf.roundness, pitch: buf.pitch, ext: buf.ext, joints: buf.joints }
  } catch (error) {
    return { kind: 'error', card: req.card, seq: req.seq, message: error instanceof Error ? error.message : String(error) }
  }
}
