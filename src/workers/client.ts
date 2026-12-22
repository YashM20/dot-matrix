/**
 * Main-thread side of worker sampling. One shared module worker per page; each live card gets a
 * `RemoteSampler` that posts frame requests (coalesced: at most one in flight, the newest pending one
 * wins; live camera cards drop frames while busy instead of queueing video handles) and receives
 * transferable double buffers (plus, when asked, the frame rasterized in the worker as an `ImageBitmap`):
 * the frame on screen (`front`) stays here, the one before it is handed back to the worker for the next
 * frame, so steady state allocates nothing.
 * Off with the `worker` flag off (src/site/flags.ts), when `Worker` is missing, or after
 * the worker fails; callers then sample locally.
 */
import { dotBufferOver, type DotBuffer } from '../engine/buffer/dotBuffer'
import type { DotStyle, GridConfig, ThemeTokens } from '../engine/types'
import { workerCameraFeeds } from '../components/cardFeed'
import { workerIds } from '../widgets/registry'
import { flag } from '../site/flags'
// the Trusted Types policies, before the worker starts (its script URL goes through the default policy)
import '../lib/trusted'
import type { CameraRequest, DropCameraRequest, DropRequest, SampleReply, SampleRequest, WarmReply, WarmRequest } from './protocol'

let worker: Worker | null | undefined
let ready = false
const warmed = new Set<string>()
/** Presets whose board chunk the worker has loaded (and, for a primed warm-up, sampled once). */
const loaded = new Set<string>()
const cards = new Map<number, (reply: SampleReply) => void>()
let nextCard = 1

function fail() {
  worker?.terminate(); worker = null; ready = false; warmed.clear(); loaded.clear()
  for (const handle of cards.values()) handle({ kind: 'error', card: 0, seq: -1, message: 'worker failed' })
}
function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined' || !flag('worker')) return (worker = null)
  try {
    worker = new Worker(new URL('./sampleWorker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (e: MessageEvent<SampleReply | WarmReply>) => {
      ready = true
      if (e.data.kind === 'warm') { loaded.add(e.data.preset); return }
      cards.get(e.data.card)?.(e.data)
    })
    worker.addEventListener('error', e => { console.warn('sample worker failed, sampling on the main thread', e.message); fail() })
  } catch { worker = null }
  return worker
}

/** Preset id behind a layers function, if it is a registered preset's `withChrome(p)` the worker can rebuild (no live media). */
export function workerPresetId(layers: object): string | undefined {
  return workerIds.get(layers)
}

/** True when the sampling worker can be used on this page (does not spawn the worker on its own). */
export function workerAvailable(): boolean {
  return typeof Worker !== 'undefined' && flag('worker') && worker !== null
}

/** True once a sampling worker has been started on this page (so another card can reuse it with zero extra JS). */
export function workerRunning(): boolean {
  return worker !== undefined && worker !== null
}

/** True once the sampling worker has booted and answered at least one message. */
export function workerReady(): boolean {
  return ready && worker !== null
}

/** Start the worker and pre-load the board chunk behind `layers` before its first entrance frame asks for it (#794). */
export function warmWorker(layers: object): boolean {
  const preset = workerPresetId(layers), w = preset ? getWorker() : null
  if (!preset || !w) return false
  if (!warmed.has(preset)) { warmed.add(preset); w.postMessage({ kind: 'warm', preset } satisfies WarmRequest) }
  return true
}

/**
 * A card page's card, by its id, as the page opens (#794, the `workerfirst` flag): start the worker, load the card's
 * board there and sample it once, while this thread still loads the page. A page opened by uid, or a card the worker
 * doesn't know, only boots the worker. False with the flag off or without a worker.
 */
export function primeWorker(id: string): boolean {
  if (!flag('workerfirst')) return false
  const w = getWorker()
  if (!w) return false
  if (!warmed.has(id)) { warmed.add(id); w.postMessage({ kind: 'warm', preset: id, prime: true } satisfies WarmRequest) }
  return true
}

/** True once the worker has loaded (and primed) the board of the preset behind `layers`. */
export function workerHas(layers: object): boolean {
  const preset = workerPresetId(layers)
  return !!preset && worker !== null && worker !== undefined && loaded.has(preset)
}

/** Free a stopped camera capture's worker-side state (never spawns a worker on its own). */
export function dropWorkerCamera(session: number): void {
  if (worker) worker.postMessage({ kind: 'dropCamera', session } satisfies DropCameraRequest)
}

export interface RemoteSampler {
  /** Ask for the frame at `t`; returns the request's monotonic sequence number (0 if disposed or dropped while busy). */
  request(t: number, frame: number, data: Record<string, number>, grid: GridConfig, style: DotStyle, theme: ThemeTokens, px?: SampleRequest['px'], reveal?: SampleRequest['reveal'], pointer?: SampleRequest['pointer'], wantText?: boolean): number
  /** True when this sampler transfers live camera frames (stays off the main thread while hovered or focused). */
  readonly camera: boolean
  /** The worker is gone or refused this card: sample on the main thread from now on. */
  readonly failed: boolean
  /** Mark the canvas as changed locally so the next worker request cannot skip drawing as unchanged. */
  invalidate(): void
  dispose(): void
}

/** A remote sampler for `layers`, or null when it must be sampled on the main thread. */
export function remoteSampler(layers: object, onFrame: (buf: DotBuffer, t: number, bitmap: ImageBitmap | undefined, seq: number, text?: (string | undefined)[], gpu?: boolean) => void, onSame?: (t: number, seq: number, text?: (string | undefined)[], gpu?: boolean) => void): RemoteSampler | null {
  const camFeed = workerCameraFeeds.get(layers)
  const preset = camFeed?.preset ?? workerPresetId(layers), w = preset ? getWorker() : null
  if (!preset || !w) return null
  const card = nextCard++
  let seq = 0, inFlight = false, pending: SampleRequest | null = null, front: DotBuffer | null = null, spare: DotBuffer | null = null, failed = false, disposed = false
  let sentLive = false, needFresh = true
  const send = (req: SampleRequest) => {
    if (needFresh) req.fresh = true
    if (spare) { req.bytes = spare.bytes; req.capacity = spare.capacity; req.ext = spare.ext; spare = null }
    const moved: Transferable[] = []
    if (req.bytes) moved.push(req.bytes)
    if (req.ext) moved.push(req.ext)
    if (req.camera?.frame) moved.push(req.camera.frame)
    inFlight = true
    try { w.postMessage(req, moved) } catch { req.camera?.frame?.close(); failed = true; inFlight = false }
  }
  cards.set(card, reply => {
    inFlight = false
    if (disposed) cards.delete(card)
    if (reply.kind === 'error') { failed = true; console.warn('sample worker:', reply.message); return }
    if (reply.kind === 'same') {
      if (reply.bytes && reply.capacity) spare = dotBufferOver(reply.capacity, reply.bytes, [], reply.ext)
      if (pending) { const next = pending; pending = null; send(next) }
      if (!disposed) onSame?.(reply.t, reply.seq, reply.text, reply.gpu)
      return
    }
    if (disposed || reply.kind !== 'frame') { reply.bitmap?.close(); return }
    const buf = dotBufferOver(reply.capacity, reply.bytes, reply.palette, reply.ext)
    buf.n = reply.n; buf.shape = reply.shape; buf.roundness = reply.roundness; buf.pitch = reply.pitch; buf.joints = reply.joints
    spare = front; front = buf; needFresh = false
    if (pending) { const next = pending; pending = null; send(next) }
    onFrame(buf, reply.t, reply.bitmap, reply.seq, reply.text, reply.gpu)
  })
  return {
    camera: !!camFeed,
    get failed() { return failed || worker === null },
    invalidate() { needFresh = true },
    request(t, frame, data, grid, style, theme, px, reveal, pointer, wantText) {
      if (disposed || (camFeed && inFlight)) return 0
      const req: SampleRequest = { kind: 'sample', card, seq: ++seq, preset, t, frame, data, grid, style, theme, px, reveal, ...(pointer ? { pointer } : {}) }
      if (camFeed) {
        // drop camera frames while the worker (or an async ImageBitmap capture) is busy: never queue video handles
        const taken = camFeed.take()
        if (!taken) { failed = true; return 0 }
        const go = (cam: CameraRequest | null) => {
          if (disposed || failed) { cam?.frame?.close(); inFlight = false; if (disposed) cards.delete(card); return 0 }
          if (!cam) { failed = true; inFlight = false; return 0 }
          if (cam.keep && !cam.waiting && camFeed.mode === 'frame' && sentLive) { inFlight = false; return 0 }
          if (cam.frame || (cam.keep && !cam.waiting)) sentLive = true
          if (wantText && !cam.waiting) req.wantText = true
          req.camera = cam; send(req); return req.seq
        }
        if ('then' in taken) { inFlight = true; void taken.then(go, () => { failed = true; inFlight = false; if (disposed) cards.delete(card) }); return req.seq }
        return go(taken)
      }
      if (wantText) req.wantText = true
      if (inFlight) pending = req; else send(req)
      return req.seq
    },
    dispose() {
      disposed = true; pending = null; front = spare = null
      // keep the handler until the in-flight reply lands (it closes the bitmap), then forget the card
      if (!inFlight) cards.delete(card)
      worker?.postMessage({ kind: 'drop', card } satisfies DropRequest)
    },
  }
}

/**
 * A new card on the shared worker with its reply handler, or null without a worker: the MAKE editor's frames
 * (`editorClient.ts`, #19) use it, so their code stays out of first load with the rest of the editor.
 */
export function workerCard(handle: (reply: SampleReply) => void): { w: Worker; card: number } | null {
  const w = getWorker()
  if (!w) return null
  const card = nextCard++
  cards.set(card, handle)
  return { w, card }
}
export const forgetCard = (card: number) => { cards.delete(card) }
/** The worker failed (or was never allowed): every card samples on the main thread. */
export const workerGone = () => worker === null
