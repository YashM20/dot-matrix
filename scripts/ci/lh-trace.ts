/**
 * What held the main thread in a Lighthouse trace (#643). Lighthouse reports TBT and a few long tasks by script URL; this
 * opens a saved trace (a focused run keeps them: `-f lighthouse_routes=... -f lighthouse_runs=5`, see docs/HARNESS.md)
 * and prints each long main-thread task with what is inside it:
 *   - traced ms, and the ms Lighthouse counts on mobile (it simulates a 4x slower CPU, so a 430 ms task counts as ~1.7 s)
 *   - wait: the longest stretch with no main-thread event, while the page waits on another process (a WebGL call
 *     blocking on the GPU process, `readPixels`, a sync IPC); gpu: GPU-process busy ms inside the task
 *   - gc: minor GCs (many means the task allocates a lot, e.g. sampling a whole card into dot objects)
 *   - the page's own frames that left a stack in the trace (style, layout, canvas, rAF, postMessage), with the minified
 *     source around them, read from the trace's own script sources
 * It ends with an estimate of the TBT those tasks add up to (each task counted past 50 ms). An estimate: Lighthouse's
 * simulation does not scale every task by exactly the same factor.
 *
 *   tsx scripts/ci/lh-trace.ts widget-gpu-starfield-mobile-2-0.trace.json [--slowdown 4] [--min 12] [--frames 6]
 *
 * `--slowdown` defaults to 4 for a `-mobile-` trace and 1 otherwise; `--min` is the shortest traced task shown (ms).
 */
import { readFileSync } from 'node:fs'

interface Ev { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number; cat?: string; args?: { name?: string; data?: Record<string, unknown> } }
interface Frame { functionName?: string; url?: string; lineNumber: number; columnNumber: number; scriptId?: string | number }

const argv = process.argv.slice(2), file = argv.find(a => !a.startsWith('--') && !/^\d+(\.\d+)?$/.test(a))
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? Number(argv[i + 1]) : NaN }
if (!file) { console.error('usage: lh-trace.ts <trace.json> [--slowdown 4] [--min 12] [--frames 6]'); process.exit(2) }
const slowdown = opt('--slowdown') || (/-mobile-/.test(file) ? 4 : 1), minMs = opt('--min') || 12, maxFrames = opt('--frames') || 6

const raw = JSON.parse(readFileSync(file, 'utf8')) as { traceEvents?: Ev[] } | Ev[]
const events = Array.isArray(raw) ? raw : raw.traceEvents ?? []

// threads by name; the page's main thread is the CrRendererMain with the most tasks (iframes and extensions have their own)
const threadName = new Map<string, string>(), processName = new Map<number, string>(), tasks = new Map<string, number>()
const key = (e: Ev) => `${e.pid}:${e.tid}`
for (const e of events) {
  if (e.ph === 'M' && e.name === 'thread_name') threadName.set(key(e), String(e.args?.name))
  if (e.ph === 'M' && e.name === 'process_name') processName.set(e.pid, String(e.args?.name))
}
for (const e of events) if (e.ph === 'X' && e.name === 'RunTask' && threadName.get(key(e)) === 'CrRendererMain') tasks.set(key(e), (tasks.get(key(e)) ?? 0) + 1)
const main = [...tasks].sort((a, b) => b[1] - a[1])[0]?.[0]
if (!main) { console.error('no CrRendererMain thread in this trace'); process.exit(1) }
const nav = events.find(e => e.name === 'navigationStart' && `${e.pid}` === main.split(':')[0]) ?? events.find(e => e.name === 'navigationStart')
const t0 = nav?.ts ?? 0, at = (ts: number) => ((ts - t0) / 1000).toFixed(0)

const onMain = events.filter(e => key(e) === main && typeof e.ts === 'number').sort((a, b) => a.ts - b.ts)
const gpu = events.filter(e => e.ph === 'X' && e.name === 'GPUTask' && processName.get(e.pid) === 'GPU Process')
// the trace carries the page's scripts (v8-source-rundown-sources): frames map to the code around them
const sources = new Map<string, string[]>()
for (const e of events) {
  const d = e.args?.data
  if (e.name === 'ScriptCatchup' && d && typeof d.sourceText === 'string') sources.set(String(d.scriptId), d.sourceText.split('\n'))
}
const snippet = (f: Frame) => {
  const lines = f.scriptId === undefined ? undefined : sources.get(String(f.scriptId))
  const line = lines?.[f.lineNumber - 1] ?? '' // trace frames count lines from 1
  return line.slice(Math.max(0, f.columnNumber - 50), f.columnNumber + 70).replace(/\s+/g, ' ')
}
/** Events that only wrap others: they never show what the thread did. */
const CONTAINER = /^(RunTask|RunMicrotasks|FunctionCall|v8\.callFunction|v8\.run|v8\.execute|ThreadControllerImpl::RunTask)$/

let blocking = 0, shown = 0
console.log(`${file.split(/[\\/]/).pop()}: main thread ${main}, counted at ${slowdown}x\n`)
for (const task of onMain) {
  if (task.ph !== 'X' || task.name !== 'RunTask' || !task.dur || task.dur < minMs * 1000) continue
  const end = task.ts + task.dur, ms = task.dur / 1000, counted = ms * slowdown
  blocking += Math.max(0, counted - 50)
  let lo = 0, hi = onMain.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (onMain[mid].ts < task.ts) lo = mid + 1; else hi = mid }
  const inside: Ev[] = []
  for (let i = lo; i < onMain.length && onMain[i].ts <= end; i++) if (onMain[i] !== task) inside.push(onMain[i])
  // the longest stretch the thread shows no work: merge the busy spans of the non-container events
  let wait = 0, cursor = task.ts, gcs = 0
  for (const e of inside) {
    if (e.name === 'MinorGC') gcs++
    if (CONTAINER.test(e.name) || /^V8\.|GC_/.test(e.name)) continue
    if (e.ts > cursor) wait = Math.max(wait, e.ts - cursor)
    cursor = Math.max(cursor, e.ts + (e.dur ?? 0))
  }
  wait = Math.max(wait, end - cursor)
  const gpuMs = gpu.reduce((n, g) => n + Math.max(0, Math.min(end, g.ts + (g.dur ?? 0)) - Math.max(task.ts, g.ts)), 0) / 1000
  console.log(`task at ${at(task.ts)} ms: ${ms.toFixed(1)} ms traced, ~${Math.round(counted)} ms counted; wait ${(wait / 1000).toFixed(0)} ms, gpu ${gpuMs.toFixed(0)} ms, gc ${gcs}`)
  const seen = new Set<string>()
  for (const e of inside) {
    const stack = e.args?.data?.stackTrace as Frame[] | undefined
    // the first frame that is not React or the scheduler (one shared vendor chunk) names the page's own code
    const f = stack?.find(s => s.url && !/useTheme|preload-helper|_lighthouse/.test(s.url)) ?? stack?.[0]
    if (!f) continue
    const id = `${f.url}:${f.lineNumber}:${f.columnNumber}`
    if (seen.has(id) || seen.size >= maxFrames) continue
    seen.add(id)
    console.log(`  ${at(e.ts)} ms ${e.name}: ${f.functionName || '(anonymous)'} ${String(f.url).split('/').pop()}:${f.lineNumber}:${f.columnNumber}\n      ${snippet(f)}`)
  }
  shown++
}
console.log(`\n${shown} task(s) of ${minMs} ms or more; estimated TBT from them ~${Math.round(blocking)} ms (each counted task past 50 ms)`)
