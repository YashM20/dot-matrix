/**
 * A camera card's layers function (#794). Its frames read the card's media feed only while something comes through it:
 * the camera live, or the mic on. Until then the card draws from its plain layers (`withChrome`), so the media hooks
 * arriving after mount (a lazy chunk, then the capture code) never swap the function DotCanvas draws from. A swap
 * re-subscribes the card's live frames, which drops the frame they diff against, so the next frame redrew the whole card
 * (11,849 dots on mirror-camera, about 15 ms of canvas work on a CI runner).
 *
 * When the camera is live on a card that opts in (`workerCamera`: mirror-camera, mirror-shadow) and the browser can
 * transfer video frames (`feed.take`), `workerCameraFeeds` maps its fed layers to the worker transfer hook so the
 * sampling worker decodes luma, runs halftone / silhouette and rasterizes off the main thread. Frames stay on this
 * page; if the worker or transfer path is unavailable, calling the same layers function runs the main-thread fallback.
 */
import type { Layer } from '../engine/types'
import type { MediaState } from '../media/MediaBridge'
import { withChrome } from '../widgets/chrome'
import type { WidgetContext, WidgetPreset } from '../widgets/types'

type Read = NonNullable<MediaState['read']>
type Layers = (ctx: WidgetContext) => Layer[]

/** Worker-side live camera routing for a fed layers function (mirror-camera, mirror-shadow; never mirror-pond). */
export interface WorkerCameraFeed {
  preset: string
  mode: NonNullable<WidgetPreset['workerCamera']>
  take: NonNullable<Read['take']>
}
/** Live camera layers the sampling worker can sample by transferring video frames. */
export const workerCameraFeeds = new WeakMap<object, WorkerCameraFeed>()

/** The feed a card's frames read, or undefined while nothing would come through it (camera not live, mic off). */
export const usedFeed = (media: Pick<MediaState, 'status' | 'read'> | null | undefined, micOn: boolean): Read | undefined =>
  media?.read && (media.status === 'live' || micOn) ? media.read : undefined

const fed = new WeakMap<WidgetPreset, WeakMap<Read, Layers>>()
/** The card's layers: plain, or with the feed's media merged into every frame's context. One function per preset and feed. */
export function cardLayers(p: WidgetPreset, feed: Read | undefined): Layers {
  const plain = withChrome(p)
  if (!p.media || !feed) return plain
  let byFeed = fed.get(p)
  if (!byFeed) fed.set(p, (byFeed = new WeakMap()))
  let f = byFeed.get(feed)
  if (!f) {
    f = (ctx: WidgetContext) => { const media = feed(); return plain(media ? { ...ctx, media } : ctx) }
    byFeed.set(feed, f)
    if (p.workerCamera && feed.take) workerCameraFeeds.set(f, { preset: p.id, mode: p.workerCamera, take: feed.take })
  }
  return f
}
