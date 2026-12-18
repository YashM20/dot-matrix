/**
 * Editor frames sampled in the sample worker (#19, E7): one channel per mounted frame canvas. The frame loop asks the
 * channel first; the worker samples the frame's card spec and rasterizes it, and the bitmap is blitted here, so a
 * large document's animated frames and zoom steps cost the main thread one `drawImage` each.
 *
 * Only documents of `WORKER_MIN_FRAMES` frames or more use it (frameLoop.ts). The main thread still draws: a frame's first paint (a canvas is never blank while the worker starts), the selected
 * frames (edits show the same tick), a frame being painted (`PAINT_LIVE`), cards with visitor programs (those run in
 * the IR sandbox worker, `editorFrames.ts`), and every frame when the worker is off or gone. A main-thread draw makes
 * any worker frame asked before it stale, so an older bitmap never covers a newer frame.
 */
import { remoteFrames, type RemoteFrames } from '../../workers/editorClient'
import { workerFrame } from '../../workers/editorFrames'
import { PAINT_LIVE, type StudioCard } from '../studio/doc'
import { pitchOf, themeOf, type EditorFrame } from './doc'
import type { FrameDraw } from './render'

const safe = new WeakMap<StudioCard, boolean>()
const inWorker = (card: StudioCard) => { let ok = safe.get(card); if (ok === undefined) safe.set(card, (ok = workerFrame(card))); return ok }

export interface FrameChannel {
  /** Ask the worker for this frame at `k` canvas px per world px. False: draw it on the main thread now. */
  ask(f: EditorFrame, k: number, o: FrameDraw): boolean
  /** The frame just drew on the main thread: worker frames asked before now are stale. */
  local(): void
  dispose(): void
}

/**
 * A worker channel for the frame canvas `canvas`. `landed(bitmap)` runs when a worker frame is on the canvas, with its
 * bitmap when it is the newest frame asked; it returns true to keep that bitmap (it then owns it), else it is closed.
 * `refused()` runs when the worker turned the frame down (it then draws on the main thread until its card changes).
 */
export function frameChannel(canvas: HTMLCanvasElement, landed: (bitmap?: ImageBitmap) => boolean, refused: () => void): FrameChannel {
  let ch: RemoteFrames | null | undefined, sent: StudioCard | undefined, no: StudioCard | undefined, asked = 0, staleTo = 0
  const onFrame = (bitmap: ImageBitmap, token: number) => {
    if (token <= staleTo) { bitmap.close(); return }
    staleTo = token // an older reply can't land after this one, but keep the order explicit
    if (canvas.width !== bitmap.width) canvas.width = bitmap.width
    if (canvas.height !== bitmap.height) canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(bitmap, 0, 0) }
    // the newest frame asked may be kept (a still frame's cached bitmap, zoomCache.ts); any other is closed here
    if (!landed(token === asked ? bitmap : undefined)) bitmap.close()
  }
  const onError = (message: string) => {
    no = sent; sent = undefined
    if (ch?.failed) console.warn('editor frames: sample worker gone, drawing on the main thread', message)
    refused()
  }
  return {
    ask(f, k, o) {
      const card = f.card
      if (card === no || !inWorker(card) || card.layers.some(l => PAINT_LIVE.has(l.id))) return false
      if (ch === undefined) ch = remoteFrames(onFrame, onError)
      if (!ch || ch.failed) return false
      const pitch = pitchOf(card), w = Math.max(1, Math.round(card.grid.cols * pitch * k)), h = Math.max(1, Math.round(card.grid.rows * pitch * k))
      ch.request({ spec: sent === card ? undefined : card, theme: themeOf(f), o: { timeline: o.timeline, t: o.t, state: o.state, pointer: o.pointer, now: o.now }, px: { w, h } }, ++asked)
      sent = card
      return true
    },
    local() { staleTo = asked },
    dispose() { ch?.dispose(); ch = null },
  }
}
