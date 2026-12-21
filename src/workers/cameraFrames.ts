/**
 * Worker-side live camera state (#794): draws transferred `VideoFrame` / `ImageBitmap` handles onto a
 * shared `OffscreenCanvas`, runs the same auto-exposure luma (`src/media/luma.ts`) and background
 * silhouette (`src/vision/silhouette.ts`) as the main thread, and keeps one `Raster` per capture session
 * so `mirror-camera`'s `halftoneStream` keeps temporal stability across frames.
 * Loaded lazily by `sampleWorker.ts` on the first live camera request so non-camera boards never fetch it.
 */
import type { CellBounds, GridConfig } from '../engine/types'
import type { Raster } from '../engine/raster'
import { createLumaExtractor, type LumaSource } from '../media/luma'
import { createSilhouette } from '../vision/silhouette'
import type { CameraRequest } from './protocol'

type Ctx2D = OffscreenCanvasRenderingContext2D

interface SessionState {
  cols: number
  rows: number
  boxKey: string
  luma: ReturnType<typeof createLumaExtractor>
  frame: number
  media: Record<string, Raster | undefined>
}

const MAX_SESSIONS = 8
const sessions = new Map<number, SessionState>()
let scratch: OffscreenCanvas | undefined

function scratchCtx(w: number, h: number): Ctx2D {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas in this worker')
  const c = (scratch ??= new OffscreenCanvas(w, h))
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('no 2d context on worker OffscreenCanvas')
  return g
}

function makeSession(grid: GridConfig, box: CellBounds, mirror: boolean): SessionState {
  const luma = createLumaExtractor(grid, box, mirror)
  const sil = createSilhouette(grid.cols * grid.rows)
  const silhouette: Raster = { grid: luma.raster.grid, space: 'card', data: sil.fg, bounds: luma.raster.bounds }
  const motion: Raster = { grid: luma.raster.grid, space: 'card', data: sil.motion, bounds: luma.raster.bounds }
  let fed = -1, first = 0
  // matches `visionOf` in src/media/cameraCore.ts: re-learn the room while auto-exposure settles (first 15 frames)
  const feed = () => {
    if (fed === state.frame) return
    if (fed < 0 || state.frame < fed) first = state.frame
    if (state.frame - first < 15) sil.reset()
    fed = state.frame
    sil.push(luma.raster.data)
  }
  const state: SessionState = {
    cols: grid.cols, rows: grid.rows, boxKey: box.join(','), luma, frame: 0,
    media: {
      camera: luma.raster,
      get silhouette() { feed(); return silhouette },
      get motion() { feed(); return motion },
    },
  }
  return state
}

/**
 * Update the session's luma raster (sized to `req.cols × req.rows`, the capture grid — kept separate from
 * any `DotWidget` `size` override sample grid) from `req.frame` (or raw `rgba` in headless Node checks) and
 * return `ctx.media`, or `undefined` until the first video frame has been decoded.
 */
export function cameraMedia(req: CameraRequest, rgba?: Uint8ClampedArray | Uint8Array): Record<string, Raster | undefined> | undefined {
  const boxKey = req.box.join(',')
  let s = sessions.get(req.session)
  if (!s || s.cols !== req.cols || s.rows !== req.rows || s.boxKey !== boxKey) {
    if (sessions.size >= MAX_SESSIONS) {
      const oldest = sessions.keys().next().value
      if (oldest !== undefined) sessions.delete(oldest)
    }
    s = makeSession({ cols: req.cols, rows: req.rows }, req.box, req.mirror)
    sessions.set(req.session, s)
  }
  if (rgba) {
    s.luma.pushRgba(rgba)
    s.frame++
  } else if (req.frame && !req.keep) {
    const vw = req.vw || ('displayWidth' in req.frame ? req.frame.displayWidth || req.frame.codedWidth : req.frame.width)
    const vh = req.vh || ('displayHeight' in req.frame ? req.frame.displayHeight || req.frame.codedHeight : req.frame.height)
    if (vw > 0 && vh > 0) {
      s.luma.push(req.frame as LumaSource, vw, vh, scratchCtx(s.luma.w, s.luma.h))
      s.frame++
    }
  }
  return s.frame ? s.media : undefined
}

/** Free a stopped camera capture's worker-side luma, silhouette and halftone stream state. */
export function dropCameraSession(session: number): void {
  sessions.delete(session)
}
