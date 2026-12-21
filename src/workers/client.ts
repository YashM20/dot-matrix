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
import type { CameraRequest, DropCameraRequest, DropRequest, SampleReply, SampleRequest } from './protocol'

let worker: Worker | null | undefined
const cards = new Map<number, (reply: SampleReply) => void>()
let nextCard = 1

function fail() {
  worker?.terminate(); worker = null
  for (const handle of cards.values()) handle({ kind: 'error', card: 0, seq: -1, message: 'worker failed' })
}
function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined' || !flag('worker')) return (worker = null)
  try {
    worker = new Worker(new URL('./sampleWorker.ts', import.meta.url), { type: 'module' })
    worker.addEventListener('message', (e: MessageEvent<SampleReply>) => cards.get(e.data.card)?.(e.data))
    worker.addEventListener('error', e => { console.warn('sample worker failed, sampling on the main thread', e.message); fail() })
  } catch { worker = null }
  return worker
}

/** Preset id behind a layers function, if it is a registered preset's `withChrome(p)` the worker can rebuild (no live media). */
export function workerPresetId(layers: object): string | undefined {
  return workerIds.get(layers)
}

/** Free a stopped camera capture's worker-side state (never spawns a worker on its own). */
export function dropWorkerCamera(session: number): void {
  if (worker) worker.postMessage({ kind: 'dropCamera', session } satisfies DropCameraRequest)
}

export interface RemoteSampler {
  /** Ask for the frame at `t`; returns the request's monotonic sequence number (0 if disposed or dropped while busy). */
  request(t: number, frame: number, data: Record<string, number>, grid: GridConfig, style: DotStyle, theme: ThemeTokens, px?: SampleRequest['px'], reveal?: SampleRequest['reveal'], pointer?: SampleRequest['pointer']): number
  /** True when this sampler transfers live camera frames (stays off the main thread while hovered or focused). */
  readonly camera: boolean
  /** The worker is gone or refused this card: sample on the main thread from now on. */
  readonly failed: boolean
  dispose(): void
}

/** A remote sampler for `layers`, or null when it must be sampled on the main thread. */
export function remoteSampler(layers: object, onFrame: (buf: DotBuffer, t: number, bitmap: ImageBitmap | undefined, seq: number) => void): RemoteSampler | null {
  const camFeed = workerCameraFeeds.get(layers)
  const preset = camFeed?.preset ?? workerPresetId(layers), w = preset ? getWorker() : null
  if (!preset || !w) return null
  const card = nextCard++
  let seq = 0, inFlight = false, pending: SampleRequest | null = null, front: DotBuffer | null = null, spare: DotBuffer | null = null, failed = false, disposed = false
  let sentLive = false
  const send = (req: SampleRequest) => {
    if (spare) { req.bytes = spare.bytes; req.capacity = spare.capacity; req.ext = spare.ext; spare = null }
    const moved: Transferable[] = []
    if (req.bytes) moved.push(req.bytes)
    if (req.ext) moved.push(req.ext)
    if (req.camera?.frame) moved.push(req.camera.frame)
    inFlight = true
    try { w.postMessage(req, moved) } catch { req.camera?.frame?.close(); failed = true; inFlight = false }
  }
  const sendCam = (cam: CameraRequest | null, s: number, t: number, frame: number, data: Record<string, number>, grid: GridConfig, style: DotStyle, theme: ThemeTokens, px?: SampleRequest['px'], reveal?: SampleRequest['reveal'], pointer?: SampleRequest['pointer']): number => {
    if (disposed || failed) { cam?.frame?.close(); inFlight = false; if (disposed) cards.delete(card); return 0 }
    if (!cam) { failed = true; inFlight = false; return 0 }
    if (cam.keep && !cam.waiting && camFeed!.mode === 'frame' && sentLive) { inFlight = false; return 0 }
    if (cam.frame || (cam.keep && !cam.waiting)) sentLive = true
    send({ kind: 'sample', card, seq: s, preset, t, frame, data, grid, style, theme, px, reveal, camera: cam, ...(pointer ? { pointer } : {}) })
    return s
  }
  cards.set(card, reply => {
    inFlight = false
    if (disposed) cards.delete(card)
    if (reply.kind === 'error') { failed = true; console.warn('sample worker:', reply.message); return }
    if (disposed || reply.kind !== 'frame') { reply.bitmap?.close(); return }
    const buf = dotBufferOver(reply.capacity, reply.bytes, reply.palette, reply.ext)
    buf.n = reply.n; buf.shape = reply.shape; buf.roundness = reply.roundness; buf.pitch = reply.pitch; buf.joints = reply.joints
    spare = front; front = buf
    if (pending) { const next = pending; pending = null; send(next) }
    onFrame(buf, reply.t, reply.bitmap, reply.seq)
  })
  return {
    camera: !!camFeed,
    get failed() { return failed || worker === null },
    request(t, frame, data, grid, style, theme, px, reveal, pointer) {
      if (disposed) return 0
      if (camFeed) {
        // drop camera frames while the worker (or an async ImageBitmap capture) is busy: never queue video handles
        if (inFlight) return 0
        const taken = camFeed.take()
        if (!taken) { failed = true; return 0 }
        const s = ++seq
        if ('then' in taken) {
          inFlight = true
          void taken.then(cam => sendCam(cam, s, t, frame, data, grid, style, theme, px, reveal, pointer), () => { failed = true; inFlight = false; if (disposed) cards.delete(card) })
          return s
        }
        return sendCam(taken, s, t, frame, data, grid, style, theme, px, reveal, pointer)
      }
      const req: SampleRequest = { kind: 'sample', card, seq: ++seq, preset, t, frame, data, grid, style, theme, px, reveal }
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
