/**
 * Worker sampling protocol + the worker-side handler (MASTER-PLAN §3.11). The preset module runs in the
 * worker: a request names a preset by id, the worker builds its layers with `withChrome`, samples them into
 * a `DotBuffer` over the `ArrayBuffer` the main thread handed over (transferred), and transfers it back.
 * Presets come from the registry (`widgets/registry.ts`): the worker fills it one board chunk at a time
 * (`sampleWorker.ts`), headless checks by importing the eager registry (`src/widgets`).
 * Plain module so headless checks can call `handleSample` without a Worker.
 */
import { sampleLayersInto } from '../engine/sampler/gridSampler'
import { isStable } from '../engine/sampler/repeat'
import { createDotBuffer, dotBufferOver, paletteOf, reserve, type DotBuffer } from '../engine/buffer/dotBuffer'
import { samplerExt } from '../engine/sampler/ext'
import { maskByName, type MaskName } from '../engine/motion/masks'
import { revealBuffer } from '../engine/motion/reveal'
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import type { CellBounds, DotStyle, GridConfig, JointGeom, Layer, ThemeTokens } from '../engine/types'
import type { Raster } from '../engine/raster'
import { narrowForm, withChrome } from '../widgets/chrome'
import { registeredPreset } from '../widgets/registry'
import type { StudioCard } from '../components/studio/doc'
import type { DrawnFacts } from '../widgets/drawnFacts'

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
  /** Ignore any worker-side cached identical frame (e.g. after a local main-thread draw). */
  fresh?: boolean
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
/**
 * Pre-load the board chunk behind `preset` in the worker so its first frame doesn't wait on module fetch (#794).
 * `prime`: then sample one pure frame of it (`./prime.ts`), so the card's first real request runs warm code.
 */
export interface WarmRequest { kind: 'warm'; preset: string; prime?: boolean }
/** Reply to a `WarmRequest` once the board chunk is loaded (not routed to per-card handlers). */
export interface WarmReply { kind: 'warm'; preset: string }
/**
 * A card's facts (`widgets/drawnFacts.ts`): its default frame drawn and sampled here, so the card page's time-of-day
 * facts cost the main thread nothing (#794). The reply goes to `card`'s handler (`client.ts` `workerCard`).
 */
export interface FactsRequest { kind: 'facts'; card: number; preset: string; theme: ThemeTokens }
export type FactsReply = { kind: 'facts'; card: number; facts: DrawnFacts } | { kind: 'error'; card: number; seq: number; message: string }
/** The card unmounted: free its worker-side canvas. */
export interface DropRequest { kind: 'drop'; card: number }
/** A camera capture stopped: free its worker-side luma, silhouette and halftone stream state. */
export interface DropCameraRequest { kind: 'dropCamera'; session: number }
export type SampleReply =
  | { kind: 'frame'; card: number; seq: number; t: number; n: number; capacity: number; bytes: ArrayBuffer; palette: readonly string[]; shape?: DotStyle['shape']; roundness?: number; pitch?: number; bitmap?: ImageBitmap; ext?: ArrayBuffer; joints?: JointGeom[]; text?: (string | undefined)[]; gpu?: boolean }
  | { kind: 'same'; card: number; seq: number; t: number; bytes?: ArrayBuffer; capacity?: number; ext?: ArrayBuffer; text?: (string | undefined)[]; gpu?: boolean }
  | { kind: 'bitmap'; card: number; seq: number; t: number; bitmap: ImageBitmap }
  | { kind: 'error'; card: number; seq: number; message: string }

/** Per-card cached base buffer for a static card's entrance reveal, so 30 fps reveal frames sample once (#794). */
export interface StaticRevealEntry {
  key: string
  theme: ThemeTokens
  buf: DotBuffer
  text?: (string | undefined)[]
  gpu?: boolean
}
export type StaticRevealCache = Map<number, StaticRevealEntry>

/** Per-card last rendered stable frame (`stableLayers`), so unchanged live frames skip sampling and rasterization (#794). */
export interface StableFrameEntry {
  layers: Layer[]
  key: string
  theme: ThemeTokens
  text?: (string | undefined)[]
  gpu?: boolean
}
export type StableFrameCache = Map<number, StableFrameEntry>

function copyDotBuffer(src: DotBuffer, dst: DotBuffer): void {
  const n = src.n
  if (n > dst.capacity) reserve(dst, n)
  dst.x.set(src.x.subarray(0, n)); dst.y.set(src.y.subarray(0, n)); dst.r.set(src.r.subarray(0, n))
  dst.opacity.set(src.opacity.subarray(0, n)); dst.tone.set(src.tone.subarray(0, n))
  dst.n = n; dst.palette = src.palette; dst.shape = src.shape; dst.roundness = src.roundness; dst.pitch = src.pitch; dst.joints = src.joints
  if (src.ext) {
    if (!dst.ext) samplerExt.attach?.(dst, new ArrayBuffer(7 * dst.capacity))
    dst.aspect!.set(src.aspect!.subarray(0, n)); dst.join!.set(src.join!.subarray(0, n)); dst.form!.set(src.form!.subarray(0, n))
  } else {
    dst.ext = dst.aspect = dst.join = dst.form = undefined
  }
}

function cloneDotBuffer(src: DotBuffer): DotBuffer {
  const out = createDotBuffer(Math.max(16, src.n))
  copyDotBuffer(src, out)
  return out
}

function stableKey(req: SampleRequest, style: DotStyle): string {
  const { grid, px } = req
  return `${req.preset}|${grid.cols},${grid.rows},${grid.pitch ?? ''}|${style.shape},${style.sizeMin},${style.sizeMax},${style.cornerRoundness ?? ''},${style.opacityMode ?? ''},${style.jitter ?? ''},${style.quantizeSteps ?? ''},${style.gap ?? ''}|${px ? `${px.w},${px.h},${px.scale},${px.split ?? 0}` : ''}`
}

/** Sample one frame of a registered preset; the reply's `bytes` must be transferred. */
export function handleSample(req: SampleRequest, media?: Record<string, Raster | undefined>, staticCache?: StaticRevealCache, stableCache?: StableFrameCache): SampleReply {
  try {
    const p = registeredPreset(req.preset)
    if (!p) return { kind: 'error', card: req.card, seq: req.seq, message: `unknown preset ${req.preset}` }
    const { grid, theme } = req
    const src = p.narrow && grid.cols === p.narrow.grid.cols && grid.rows === p.narrow.grid.rows ? narrowForm(p) : p
    // a size curve is a function, so no request carries one (DotCanvas sends the style's plain fields): the card's own (#794)
    const style = req.style.sizeCurve || !src.style.sizeCurve ? req.style : { ...req.style, sizeCurve: src.style.sizeCurve }
    const revealing = !!(req.reveal && (req.reveal.p < 1 || req.reveal.exit))
    let text: (string | undefined)[] | undefined, gpu: boolean | undefined
    if (req.reveal && req.reveal.p <= 0 && !req.reveal.exit) {
      stableCache?.delete(req.card)
      const buf = req.bytes && req.bytes.byteLength && req.capacity ? dotBufferOver(req.capacity, req.bytes, [], req.ext) : createDotBuffer(grid.cols * grid.rows)
      buf.n = 0; buf.palette = paletteOf(theme)
      return { kind: 'frame', card: req.card, seq: req.seq, t: req.t, n: buf.n, capacity: buf.capacity, bytes: buf.bytes, palette: buf.palette, shape: buf.shape, roundness: buf.roundness, pitch: buf.pitch, ext: buf.ext, joints: buf.joints }
    }
    const cacheable = !!(staticCache && req.reveal && !p.animated && !req.camera && !req.pointer)
    const key = cacheable ? `${req.preset}|${req.t}|${JSON.stringify([grid, req.style, req.data])}` : ''
    const hit = cacheable ? staticCache!.get(req.card) : undefined
    let layers: Layer[] | undefined
    if (!hit || hit.key !== key || hit.theme !== theme) {
      const pointers = req.pointer ? [{ id: 0, x: req.pointer.x, y: req.pointer.y, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 }] : undefined
      layers = withChrome(src)({ t: req.t, frame: req.frame, data: req.data, grid, ...(media ? { media } : {}), ...(pointers ? { pointers } : {}) })
      // unchanged stable frame: skip sampling, path building and rasterization; hand the spare buffer straight back (#794)
      if (stableCache && !revealing && !req.camera && !req.fresh && isStable(layers)) {
        const sk = stableKey(req, style), prev = stableCache.get(req.card)
        if (prev && prev.layers === layers && prev.key === sk && prev.theme === theme) {
          return {
            kind: 'same', card: req.card, seq: req.seq, t: req.t,
            ...(req.bytes && req.capacity ? { bytes: req.bytes, capacity: req.capacity } : {}),
            ...(req.ext ? { ext: req.ext } : {}),
            ...(req.wantText && prev.text ? { text: prev.text } : {}),
            ...(prev.gpu ? { gpu: prev.gpu } : {}),
          }
        }
      }
    }
    const buf = req.bytes && req.bytes.byteLength && req.capacity ? dotBufferOver(req.capacity, req.bytes, [], req.ext) : createDotBuffer(grid.cols * grid.rows)
    if (hit && hit.key === key && hit.theme === theme) {
      copyDotBuffer(hit.buf, buf)
      if (req.wantText) text = hit.text
      gpu = hit.gpu
    } else {
      gpu = hasGPULayers(layers!) || undefined
      const wantStable = !!(stableCache && !revealing && !req.camera && isStable(layers!))
      if (req.wantText || cacheable || wantStable) text = layers!.map(l => l.field.text)
      sampleLayersInto(layers!, grid, style, theme, buf)
      if (cacheable && (req.reveal!.p < 1 || req.reveal!.exit)) {
        staticCache!.set(req.card, { key, theme, buf: cloneDotBuffer(buf), text, gpu })
      } else if (!cacheable) {
        staticCache?.delete(req.card)
      }
      if (wantStable) stableCache!.set(req.card, { layers: layers!, key: stableKey(req, style), theme, text, gpu })
      else stableCache?.delete(req.card)
      if (!req.wantText) text = undefined
    }
    if (req.reveal) {
      revealBuffer(buf, { cols: grid.cols, rows: grid.rows, pitch: grid.pitch ?? theme.gridPx, p: req.reveal.p, mask: maskByName(req.reveal.mask), edge: req.reveal.edge, exit: req.reveal.exit })
      if (cacheable && req.reveal.p >= 1 && !req.reveal.exit) staticCache!.delete(req.card)
    }
    return { kind: 'frame', card: req.card, seq: req.seq, t: req.t, n: buf.n, capacity: buf.capacity, bytes: buf.bytes, palette: buf.palette, shape: buf.shape, roundness: buf.roundness, pitch: buf.pitch, ext: buf.ext, joints: buf.joints, ...(text ? { text } : {}), ...(gpu ? { gpu } : {}) }
  } catch (error) {
    return { kind: 'error', card: req.card, seq: req.seq, message: error instanceof Error ? error.message : String(error) }
  }
}
