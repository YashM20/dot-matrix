/**
 * The wallpaper maker's downloads (#133), in the browser. The PNG is `stillPNG` at scale 1 with no pad: the wallpaper's
 * own size, drawn by the engine's canvas renderer. The video is `recordClip` (src/export/record.ts): WebM through
 * WebCodecs, or MediaRecorder where there is no `VideoEncoder`; then MP4 (WebCodecs H.264, Safari); then the GIF
 * encoder as the last fallback, at most 1080 px on the long side so the file stays usable.
 */
import { recordClip, type Clip, type ClipFormat, type ClipSource } from '../../export/record'
import { stillPNG } from '../../export/still'
import { gifSize } from './sizes'
import type { WallSize } from './wall'

export const wallPNG = (src: ClipSource, t: number): Promise<Blob> => stillPNG(src, t, 1, 0)

/** The video formats this browser can try, best first (GIF always works, so it is not listed). */
export function videoFormats(): ClipFormat[] {
  const out: ClipFormat[] = [], enc = typeof VideoEncoder !== 'undefined'
  if (enc || (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.('video/webm'))) out.push('webm')
  if (enc) out.push('mp4')
  return out
}

export interface VideoJob {
  /** The wallpaper at a size (the GIF fallback asks for a smaller one). */
  source: (size: WallSize) => ClipSource
  size: WallSize
  frames: number
  fps: number
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

/** A looping clip of `frames` frames from t = 0: the first format that works, else GIF. */
export async function wallVideo(job: VideoJob): Promise<Clip> {
  const opts = (format: ClipFormat) => ({ format, seconds: job.frames / job.fps, fps: job.fps, scale: 1, pad: 0, onProgress: job.onProgress, signal: job.signal })
  for (const format of videoFormats()) {
    try { return await recordClip(job.source(job.size), opts(format)) } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
    }
  }
  return recordClip(job.source(gifSize(job.size)), opts('gif'))
}

/** Saves a blob under `name` through a temporary link. */
export function save(blob: Blob, name: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob)
  a.href = url; a.download = name; a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
