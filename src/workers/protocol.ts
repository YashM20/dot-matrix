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
import type { CellBounds, DotStyle, GridConfig, JointGeom, ThemeTokens } from '../engine/types'
import type { Raster } from '../engine/raster'
import { narrowForm, withChrome } from '../widgets/chrome'
import { registeredPreset } from '../widgets/registry'
import type { StudioCard } from '../components/studio/doc'

/** Live camera frame transferred into the sampling worker (or `{ keep: true }` to reuse the session's last frame). */
export interface CameraRequest {
  session: number
  /** Capture raster dimensions (`preset.grid`), separate from the sample `grid` when `DotWidget` has a `size` override. */
  cols: number
  rows: number
  box: CellBounds
  mirror: boolean
  frame?: VideoFrame | ImageBitmap
  vw?: number
  vh?: number
  keep?: boolean
  waiting?: boolean
}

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
  /** Live camera frame for this request (transferred `VideoFrame` / `ImageBitmap`, or `keep` to reuse session state). */
  camera?: CameraRequest
  /** Active pointer inside the card in cell coordinates (live camera hover parallax in the worker). */
  pointer?: { x: number; y: number }
  /** Also return the drawn layers' text strings (`Field.text`) so `DotWidget`'s accessible label updates (`onDraw`). */
  wantText?: boolean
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
  /** How to sample it, as `editor/render.ts` `FrameDraw`; `now`: the page's wall clock for clock bindings. */
  o: { timeline?: boolean; t: number; state?: string; pointer?: { x: number; y: number; down: boolean }; now?: number }
  px: { w: number; h: number }
}
/** The card unmounted: free its worker-side canvas. */
export interface DropRequest { kind: 'drop'; card: number }
/** A camera capture stopped: free its worker-side luma, silhouette and halftone stream state. */
export interface DropCameraRequest { kind: 'dropCamera'; session: number }
export type SampleReply =
  | { kind: 'frame'; card: number; seq: number; t: number; n: number; capacity: number; bytes: ArrayBuffer; palette: readonly string[]; shape?: DotStyle['shape']; roundness?: number; pitch?: number; bitmap?: ImageBitmap; ext?: ArrayBuffer; joints?: JointGeom[]; text?: (string | undefined)[] }
  | { kind: 'bitmap'; card: number; seq: number; t: number; bitmap: ImageBitmap }
  | { kind: 'error'; card: number; seq: number; message: string }

/** Sample one frame of a registered preset; the reply's `bytes` must be transferred. */
export function handleSample(req: SampleRequest, media?: Record<string, Raster | undefined>): SampleReply {
  try {
    const p = registeredPreset(req.preset)
    if (!p) return { kind: 'error', card: req.card, seq: req.seq, message: `unknown preset ${req.preset}` }
    const { grid, theme } = req
    const src = p.narrow && grid.cols === p.narrow.grid.cols && grid.rows === p.narrow.grid.rows ? narrowForm(p) : p
    // a size curve is a function, so no request carries one (DotCanvas sends the style's plain fields): the card's own (#794)
    const style = req.style.sizeCurve || !src.style.sizeCurve ? req.style : { ...req.style, sizeCurve: src.style.sizeCurve }
    const buf = req.bytes && req.bytes.byteLength && req.capacity ? dotBufferOver(req.capacity, req.bytes, [], req.ext) : createDotBuffer(grid.cols * grid.rows)
    let text: (string | undefined)[] | undefined
    if (req.reveal && req.reveal.p <= 0 && !req.reveal.exit) {
      buf.n = 0; buf.palette = paletteOf(theme)
    } else {
      const pointers = req.pointer ? [{ id: 0, x: req.pointer.x, y: req.pointer.y, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 }] : undefined
      const layers = withChrome(src)({ t: req.t, frame: req.frame, data: req.data, grid, ...(media ? { media } : {}), ...(pointers ? { pointers } : {}) })
      if (req.wantText) text = layers.map(l => l.field.text)
      sampleLayersInto(layers, grid, style, theme, buf)
      if (req.reveal) revealBuffer(buf, { cols: grid.cols, rows: grid.rows, pitch: grid.pitch ?? theme.gridPx, p: req.reveal.p, mask: maskByName(req.reveal.mask), edge: req.reveal.edge, exit: req.reveal.exit })
    }
    return { kind: 'frame', card: req.card, seq: req.seq, t: req.t, n: buf.n, capacity: buf.capacity, bytes: buf.bytes, palette: buf.palette, shape: buf.shape, roundness: buf.roundness, pitch: buf.pitch, ext: buf.ext, joints: buf.joints, ...(text ? { text } : {}) }
  } catch (error) {
    return { kind: 'error', card: req.card, seq: req.seq, message: error instanceof Error ? error.message : String(error) }
  }
}
