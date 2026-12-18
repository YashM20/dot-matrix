/// <reference lib="webworker" />
/**
 * The IR sandbox worker: samples visitor programs off the main thread (`protocol.ts`, `remote.ts`). It reads only
 * batches `checkBatch` accepts. The page terminates it when a batch overruns its watchdog, so a program (or a bug in
 * the frame guard) that never returns stops here and never freezes the page.
 */
import { checkBatch, evaluateBatch, pointStore, type ItemResult, type WorkerReply } from './protocol'

// cast: this file runs as a dedicated worker, but with the DOM lib loaded too the checker types `self` as Window
const scope = self as unknown as DedicatedWorkerGlobalScope
const store = pointStore()
/** Steps each source has run in this worker: past `IR_WARM_STEPS` its closures are warm, and it gets the plain frame budget. */
const ran = new Map<string, number>()
const post = (m: WorkerReply, moved: Transferable[] = []) => scope.postMessage(m, moved)

scope.addEventListener('message', (e: MessageEvent<unknown>) => {
  const b = checkBatch(e.data)
  if (!b) return
  const results: ItemResult[] = evaluateBatch(b, store, index => post({ kind: 'start', id: b.id, index }), undefined, ran)
  post({ kind: 'done', id: b.id, results }, results.flatMap(r => (r.status === 'ok' ? [r.values.buffer] : [])))
})
post({ kind: 'ready' })
