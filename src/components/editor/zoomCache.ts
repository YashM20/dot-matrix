/**
 * Zoom rules and cached bitmaps for the editor canvas (#19, E7 task 2). A frame canvas is CSS-scaled by the camera, so
 * the pixels it holds stay usable while the zoom changes. Three rules keep a zoom from re-sampling every frame:
 *
 * - **Held while zooming.** While the camera's zoom moves (and for `SETTLE_MS` after), each frame keeps the resolution
 *   it last drew at and the browser scales it. Once the zoom settles, frames re-sample at the new resolution. A zoom
 *   sweep used to re-sample every visible frame each time it crossed a power-of-two resolution step.
 * - **One resolution when zoomed out.** A frame whose dots are under `OUT_PX` CSS px apart on screen is zoomed out; it
 *   draws at the resolution of that threshold and no lower, so zooming about in the overview never crosses a step.
 * - **Slower animation when zoomed out or zooming.** An animated frame refreshes every `OUT_MS` (8 a second) instead
 *   of every `LIVE_MS`. It keeps moving, at a quarter of the cost. Zoomed in and settled, it animates at full rate.
 *
 * A still frame's finished drawing goes into a small bitmap cache, by frame id and the frame's card (every edit makes a
 * new card, so an edit misses and drops that frame's older bitmaps), its theme, previewed state and resolution. A still
 * frame that becomes due again for a key it already drew (back to an earlier zoom step, a state toggled back, a remount)
 * blits the bitmap instead of sampling. Plain module: `scripts/editor/zoom.ts` checks it in Node.
 */
import { resolutionFor } from './render'

/** On-screen dot spacing (CSS px) at or under which a frame counts as zoomed out: its dots can't be told apart. */
export const OUT_PX = 2
/** How long after the zoom last changed it still counts as zooming (ms). */
export const SETTLE_MS = 150
/** Refresh interval of an animated frame: zoomed in and settled, and zoomed out or zooming (ms). */
export const LIVE_MS = 33, OUT_MS = 125
/** Bytes of bitmaps the cache keeps before it drops the least recently used. */
export const CACHE_BYTES = 32 << 20

/** The frame is zoomed out at zoom `z`: its dots sit `OUT_PX` CSS px apart or closer. */
export const zoomedOut = (z: number, pitch: number) => pitch * z <= OUT_PX
/** The resolution a frame wants at zoom `z`: `resolutionFor`, never below the zoomed-out threshold's. */
export const frameK = (z: number, dpr: number, w: number, h: number, pitch: number) => resolutionFor(Math.max(z, OUT_PX / pitch), dpr, w, h)
/** How often an animated frame refreshes (ms). */
export const refreshMs = (z: number, pitch: number, zooming: boolean) => (zooming || zoomedOut(z, pitch) ? OUT_MS : LIVE_MS)

/** Tracks whether the camera is zooming: `at(now, z)` once per tick, true while z changed in the last `SETTLE_MS`. */
export function zoomWatch() {
  let lastZ: number | undefined, movedAt = -Infinity
  return (now: number, z: number) => {
    if (lastZ !== undefined && z !== lastZ) movedAt = now
    lastZ = z
    return now - movedAt < SETTLE_MS
  }
}

/** What a cached drawing shows: the card (its version), theme, previewed state and resolution. */
export interface Shot { card: object; theme: string; state?: string; k: number }
/** The part of an ImageBitmap the cache needs (a Node check passes a stand-in). */
export interface Bits { width: number; height: number; close(): void }
interface Entry<B extends Bits> extends Shot { id: string; bitmap: B; bytes: number }

/** A least-recently-used cache of frame bitmaps under `budget` bytes. */
export function bitmapCache<B extends Bits = ImageBitmap>(budget = CACHE_BYTES) {
  const entries = new Map<string, Entry<B>>() // insertion order is recency: a hit moves to the end
  let bytes = 0
  const keyOf = (id: string, s: Shot) => `${id}|${s.theme}|${s.state ?? ''}|${s.k}`
  const drop = (key: string) => { const e = entries.get(key); if (e) { e.bitmap.close(); bytes -= e.bytes; entries.delete(key) } }
  /** Drop every bitmap of frame `id`, or only those of an older card than `card`. */
  const forget = (id: string, card?: object) => { for (const [key, e] of entries) if (e.id === id && e.card !== card) drop(key) }
  return {
    /** The bitmap frame `id` drew for `s`, if kept (it becomes the most recent). */
    get(id: string, s: Shot): B | undefined {
      const key = keyOf(id, s), e = entries.get(key)
      if (!e) return undefined
      if (e.card !== s.card) { forget(id, s.card); return undefined } // the frame was edited: its older bitmaps go
      entries.delete(key); entries.set(key, e)
      return e.bitmap
    },
    /** Keep `bitmap` as frame `id`'s drawing of `s`; the cache owns it from now on (it closes it when dropped). */
    put(id: string, s: Shot, bitmap: B) {
      forget(id, s.card)
      const key = keyOf(id, s), size = bitmap.width * bitmap.height * 4
      drop(key)
      if (size > budget) { bitmap.close(); return }
      entries.set(key, { ...s, id, bitmap, bytes: size }); bytes += size
      for (const k of entries.keys()) { if (bytes <= budget) break; drop(k) }
    },
    forget,
    get bytes() { return bytes },
    get size() { return entries.size },
  }
}

/** A copy of what `canvas` shows now, as a bitmap (none without OffscreenCanvas). Synchronous, unlike createImageBitmap. */
export function snapshot(canvas: HTMLCanvasElement): ImageBitmap | undefined {
  if (typeof OffscreenCanvas === 'undefined' || !canvas.width || !canvas.height) return undefined
  const oc = new OffscreenCanvas(canvas.width, canvas.height), ctx = oc.getContext('2d')
  if (!ctx) return undefined
  ctx.drawImage(canvas, 0, 0)
  return oc.transferToImageBitmap()
}

/** Put `bitmap` on `canvas` at its own size (the canvas's CSS size scales it to the frame). */
export function blit(canvas: HTMLCanvasElement, bitmap: CanvasImageSource & { width: number; height: number }) {
  if (canvas.width !== bitmap.width) canvas.width = bitmap.width
  if (canvas.height !== bitmap.height) canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0)
}
