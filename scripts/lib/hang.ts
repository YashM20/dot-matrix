/**
 * Why a probe's page stopped answering. A CDP evaluate that times out says only that it took too long; on that timeout
 * `launch` (./cdp.ts) runs this once a page and prints what it finds:
 *  - whether the page answers a plain evaluate (its main thread runs tasks) and draws a frame (rAF fires) within 5 s;
 *  - each renderer's CPU time over 2 s, from the browser target: a renderer that burns a core is busy in script or
 *    layout, one that burns nothing is blocked on a wait (the GPU process, a lock) or simply idle;
 *  - the end of Chrome's stderr, where a GPU process or renderer that crashed or hung says so;
 *  - with `DOT_HANG_STACKS=1`, the page's JS stack. A stuck main thread takes no new command but an interrupting one,
 *    and `Debugger.pause` is one, so `launch` enables the debugger up front then. It is off by default: it costs time
 *    on every page, so turn it on to hunt a hang (a probe's `env` in scripts/ci/probe-list.ts).
 */
type Cdp = (method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<any>
type Js = (expression: string, timeoutMs?: number) => Promise<unknown>
interface Frame { functionName: string; url: string; location: { scriptId: string; lineNumber: number; columnNumber: number } }
interface Paused { reason: string; callFrames: Frame[] }

export const hangStacks = process.env.DOT_HANG_STACKS === '1'
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const file = (url: string) => url.replace(/^https?:\/\/[^/]+/, '').slice(-60) || '(inline)'

/** CPU seconds each renderer used over `ms`, from the browser target's `SystemInfo.getProcessInfo`. */
async function rendererCpu(port: string, ms = 2000): Promise<string> {
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) })).json() as { webSocketDebuggerUrl: string }
  const ws = new WebSocket(v.webSocketDebuggerUrl)
  try {
    await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', no, { once: true }); setTimeout(no, 3000) })
    let id = 0
    const ask = () => new Promise<{ type: string; id: number; cpuTime: number }[]>((ok, no) => {
      const me = ++id, t = setTimeout(() => no(new Error('no answer')), 3000)
      ws.addEventListener('message', e => { const m = JSON.parse(String(e.data)); if (m.id === me) { clearTimeout(t); ok(m.result?.processInfo ?? []) } })
      ws.send(JSON.stringify({ id: me, method: 'SystemInfo.getProcessInfo' }))
    })
    const a = await ask(); await sleep(ms); const b = await ask()
    const used = b.filter(p => p.type === 'renderer').map(p => `pid ${p.id} ${(p.cpuTime - (a.find(q => q.id === p.id)?.cpuTime ?? 0)).toFixed(2)} s`)
    return `renderer CPU over ${ms / 1000} s: ${used.join(', ') || 'no renderer'}`
  } finally { ws.close() }
}

/** The page's JS stack, if its main thread is in script (the debugger must be on: `hangStacks`). */
async function jsStack(cdp: Cdp, paused: () => Paused | null, clear: () => void): Promise<string[]> {
  clear()
  await cdp('Debugger.pause', {}, 5000).catch(() => {})
  for (let i = 0; i < 50 && !paused(); i++) await sleep(100)
  const hit = paused()
  if (!hit) return ['no pause in 5 s: the main thread is outside script (style, layout, paint, a native wait or the GPU)']
  const lines = ['its JS stack when paused:']
  for (const f of hit.callFrames.slice(0, 12)) lines.push(`  at ${f.functionName || '(anonymous)'} ${file(f.url)}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1}`)
  for (const f of hit.callFrames.slice(0, 3)) {
    const src = await cdp('Debugger.getScriptSource', { scriptId: f.location.scriptId }, 5000).catch(() => null)
    const line = String(src?.result?.scriptSource ?? '').split('\n')[f.location.lineNumber] ?? '', c = f.location.columnNumber
    if (line) lines.push(`  source at ${f.functionName || '(anonymous)'}: …${line.slice(Math.max(0, c - 160), c)}⟨here⟩${line.slice(c, c + 160)}…`)
  }
  await cdp('Debugger.resume', {}, 5000).catch(() => {})
  return lines
}

/** The diagnosis to run when an evaluate timed out; `onPaused` registers a `Debugger.paused` listener. */
export function hangDiagnosis(cdp: Cdp, js: Js, port: string, stderr: () => string, onPaused: (fn: (p: Paused) => void) => void) {
  let last: Paused | null = null, done = false
  onPaused(p => { last = p })
  return async (what: string) => {
    if (done) return
    done = true
    const t0 = performance.now(), s = () => `${((performance.now() - t0) / 1000).toFixed(1)} s`
    const alive = await js('1', 5000).then(() => `answers script after ${s()}`, () => 'answers no script in 5 s (its main thread is blocked)')
    const t1 = performance.now()
    const frames = await js('new Promise(r => requestAnimationFrame(() => r(1)))', 5000)
      .then(() => `draws a frame after ${((performance.now() - t1) / 1000).toFixed(1)} s`, () => 'draws no frame in 5 s')
    const lines = [`the page ${alive} and ${frames}`]
    lines.push(await rendererCpu(port).catch(e => `renderer CPU: ${(e as Error).message}`))
    if (hangStacks) lines.push(...await jsStack(cdp, () => last, () => { last = null }))
    const err = stderr().trim().split('\n').filter(Boolean).slice(-12)
    lines.push(err.length ? `Chrome's stderr ends:\n      ${err.join('\n      ')}` : 'Chrome wrote nothing to stderr')
    console.log(`  hang: ${what}\n    ${lines.join('\n    ')}`)
  }
}
