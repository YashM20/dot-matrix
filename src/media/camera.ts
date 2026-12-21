/**
 * Webcam capture for live-media cards (app-level, browser only; MASTER-PLAN P4 "webcam mirror").
 * `getUserMedia` → a `<video>` → either:
 *  - worker path (`take()`): captures a transferable `VideoFrame` (sync, zero pixel copy) or
 *    `createImageBitmap(video)` (async fallback) for the sampling worker, which decodes luma and
 *    samples off the main thread;
 *  - main-thread fallback (`grab()`): draws the newest video frame into a small canvas at the card's
 *    cell resolution (cover-cropped, mirrored) and normalises luma into one `Raster` (`./luma.ts`).
 * The stream is only requested from `start()`, which callers run on a user action. Frames stay on this page.
 */
import type { CellBounds, GridConfig } from '../engine/types'
import type { Raster } from '../engine/raster'
import { createLumaExtractor, type LumaContext2D } from './luma'
import { acquireCamera, releaseCamera, streamEnded } from './stream'

export type CameraStatus = 'idle' | 'starting' | 'live' | 'denied' | 'error'

/** One camera frame payload transferred to the sampling worker (or `{ keep: true }` when unchanged). */
export interface CameraTransfer {
  /** Session id for this capture start (worker keeps exposure, silhouette and halftone stream per session). */
  session: number
  /** Capture raster dimensions (`preset.grid`), kept separate from any `DotWidget` `size` override sample grid. */
  cols: number
  rows: number
  box: CellBounds
  mirror: boolean
  /** Transferred frame handle (`VideoFrame` or `ImageBitmap`), closed by the worker after drawing. */
  frame?: VideoFrame | ImageBitmap
  vw?: number
  vh?: number
  /** Video has not advanced since the last transfer: reuse the worker's stored luma / silhouette. */
  keep?: boolean
  /** True while waiting for the video's first decoded frame (`readyState < 2`). */
  waiting?: boolean
}

export interface CameraCapture {
  /** Luma on `grid`, non-zero only inside `box`; the same object for the capture's lifetime. */
  readonly raster: Raster
  readonly status: CameraStatus
  /** Frames written so far on the main-thread path. */
  readonly frame: number
  /** True when this browser can transfer video frames to the worker (`VideoFrame` or `createImageBitmap`). */
  readonly canTransfer: boolean
  /** Ask for the camera (permission prompt). Resolves once live, denied or failed. */
  start(): Promise<void>
  /** Stop every track and release the device. */
  stop(): void
  /** Pull the newest video frame into `raster` on the main thread if there is one. True when the raster changed. */
  grab(): boolean
  /**
   * Capture the newest video frame for transfer to the sampling worker (`VideoFrame` sync, else
   * `createImageBitmap` async), `{ keep: true }` when unchanged, or null when not live / unsupported.
   */
  take(): CameraTransfer | Promise<CameraTransfer | null> | null
}

let nextSession = 1

export function createCamera(grid: GridConfig, box: CellBounds = [0, 0, grid.cols - 1, grid.rows - 1], opts: { mirror?: boolean; onStatus?: (status: CameraStatus) => void; onStop?: (session: number) => void } = {}): CameraCapture {
  const mirror = opts.mirror ?? true
  const luma = createLumaExtractor(grid, box, mirror)
  const { raster, w, h } = luma
  let status: CameraStatus = 'idle', stream: MediaStream | null = null, video: HTMLVideoElement | null = null
  let ctx: LumaContext2D | null = null, frame = 0, lastTime = -1, token = 0
  // worker transfer state: tracked independently of `grab()` so falling back to the main thread sees a fresh frame
  let session = 0, workerLastTime = -1, workerSent = false, bitmapOnly = false
  const set = (s: CameraStatus) => { status = s; opts.onStatus?.(s) }
  const dropSession = () => { if (session) { const old = session; session = 0; opts.onStop?.(old) } }

  const surface = (): LumaContext2D | null => {
    if (ctx) return ctx
    const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h })
    ctx = canvas.getContext('2d', { willReadFrequently: true }) as LumaContext2D | null
    return ctx
  }

  /** Detect an unplugged camera or revoked permission and transition out of `live`. */
  const checkEnded = (): boolean => {
    if (status === 'live' && stream && streamEnded(stream)) {
      dropSession()
      stream = null; releaseCamera(); video?.pause(); if (video) video.srcObject = null
      status = 'error'; queueMicrotask(() => { if (status === 'error') opts.onStatus?.('error') })
      return true
    }
    return false
  }

  const cam: CameraCapture = {
    raster,
    get status() { return status },
    get frame() { return frame },
    get canTransfer() { return typeof VideoFrame === 'function' || typeof createImageBitmap === 'function' },
    async start() {
      if (status === 'live' || status === 'starting') return
      const mine = ++token
      set('starting')
      try {
        // the shared stream (one device for every card and HAND mode); a test may swap in a synthetic one
        const s = await acquireCamera()
        if (mine !== token) { releaseCamera(); return } // stopped while the prompt was open
        stream = s
        video ??= Object.assign(document.createElement('video'), { muted: true, playsInline: true })
        video.srcObject = s
        await video.play()
        luma.reset(); lastTime = -1; workerLastTime = -1; workerSent = false; bitmapOnly = false
        session = nextSession++
        set('live')
      } catch (error) {
        if (mine !== token) return
        if (stream) { stream = null; releaseCamera() }
        const name = (error as DOMException)?.name
        set(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error')
      }
    },
    stop() {
      token++
      dropSession()
      if (stream) { stream = null; releaseCamera() }
      if (video) { video.pause(); video.srcObject = null }
      if (status !== 'denied' && status !== 'error') set('idle')
    },
    grab() {
      // the device went away (unplugged, permission revoked): not live any more, so the card says so and a tap asks again.
      // Heard after this frame: a grab can run while React renders the card
      if (checkEnded()) return false
      if (status !== 'live' || !video || video.readyState < 2 || video.currentTime === lastTime) return false
      const g = surface(), vw = video.videoWidth, vh = video.videoHeight
      if (!g || !vw || !vh) return false
      lastTime = video.currentTime
      luma.push(video, vw, vh, g)
      frame++
      return true
    },
    take() {
      if (checkEnded()) return null
      if (status !== 'live' || !video || !session) return null
      const { cols, rows } = grid
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return { session, cols, rows, box, mirror, keep: true, waiting: true }
      if (workerSent && video.currentTime === workerLastTime) return { session, cols, rows, box, mirror, keep: true }
      const curTime = video.currentTime, vw = video.videoWidth, vh = video.videoHeight
      // Tier 1: VideoFrame (synchronous, zero pixel copy on the main thread, transferable)
      if (!bitmapOnly && typeof VideoFrame === 'function') {
        try {
          const vf = new VideoFrame(video)
          workerLastTime = curTime; workerSent = true
          return { session, cols, rows, box, mirror, frame: vf, vw: vf.displayWidth || vf.codedWidth || vw, vh: vf.displayHeight || vf.codedHeight || vh }
        } catch {
          bitmapOnly = true
        }
      }
      // Tier 2: createImageBitmap (async fallback for browsers without VideoFrame)
      if (typeof createImageBitmap === 'function') {
        const curSession = session
        return createImageBitmap(video).then(bmp => {
          if (status !== 'live' || session !== curSession) { bmp.close(); return null }
          workerLastTime = curTime; workerSent = true
          return { session: curSession, cols, rows, box, mirror, frame: bmp, vw: bmp.width || vw, vh: bmp.height || vh }
        })
      }
      // Tier 3: neither API is available → caller falls back to main-thread `grab()`
      return null
    },
  }
  return cam
}
