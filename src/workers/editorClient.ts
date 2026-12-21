/**
 * Page side of the MAKE editor's worker frames (#19, E7): one channel per editor frame on the shared sample worker
 * (`client.ts` `workerCard`). Requests coalesce like the board cards' (at most one in flight, the newest pending one
 * wins); a reply is the frame as an `ImageBitmap`. Editor code only: board pages never load it.
 */
import { forgetCard, workerCard, workerGone } from './client'
import type { DropRequest, EditorFrameRequest } from './protocol'

export interface RemoteFrames {
  /** Ask for a frame; `spec` only when the card changed since the last request. */
  request(req: Omit<EditorFrameRequest, 'kind' | 'card' | 'seq'>, token: number): void
  /** The worker is gone: every frame samples on the main thread from now on. */
  readonly failed: boolean
  dispose(): void
}

/**
 * A worker channel for one editor frame, or null without a worker (flag off, no `Worker` or `OffscreenCanvas`, it
 * failed). `onFrame` gets the bitmap (the caller closes it) and the `token` its request carried; `onError` a refused
 * frame (a card the worker can't sample: the caller draws it itself and sends the spec again next time).
 */
export function remoteFrames(onFrame: (bitmap: ImageBitmap, token: number) => void, onError: (message: string) => void): RemoteFrames | null {
  if (typeof OffscreenCanvas === 'undefined') return null
  let seq = 0, inFlight: number | undefined, pending: { req: EditorFrameRequest; token: number } | null = null, disposed = false
  const at = workerCard(reply => {
    const token = inFlight ?? 0
    inFlight = undefined
    if (disposed) { forgetCard(card); if (reply.kind === 'bitmap' || reply.kind === 'frame') reply.bitmap?.close(); return }
    if (reply.kind === 'error') { pending = null; onError(reply.message); return }
    if (pending) { const next = pending; pending = null; send(next.req, next.token) }
    if (reply.kind === 'bitmap') onFrame(reply.bitmap, token)
    else if (reply.kind === 'frame') reply.bitmap?.close()
  })
  if (!at) return null
  const { w, card } = at
  const send = (req: EditorFrameRequest, token: number) => {
    inFlight = token
    try { w.postMessage(req) } catch (e) { inFlight = undefined; onError(String(e)) }
  }
  return {
    get failed() { return workerGone() },
    request(r, token) {
      if (disposed) return
      const req: EditorFrameRequest = { kind: 'editor', card, seq: ++seq, ...r }
      // a superseded request's spec rides on the one that replaces it (the worker has not seen it yet)
      if (pending?.req.spec && !req.spec) req.spec = pending.req.spec
      if (inFlight !== undefined) pending = { req, token }; else send(req, token)
    },
    dispose() {
      disposed = true; pending = null
      if (inFlight === undefined) forgetCard(card)
      if (!workerGone()) w.postMessage({ kind: 'drop', card } satisfies DropRequest)
    },
  }
}
