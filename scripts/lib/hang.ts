/**
 * Why a probe's page stopped answering. A CDP evaluate that times out says only that the page took too long; this says
 * where it was. `launch` (./cdp.ts) enables the debugger on every page, because a page whose main thread is stuck
 * handles no new command except an interrupting one, and `Debugger.pause` is one of those. On a timeout it:
 *  - reads each renderer's CPU time twice, 2 s apart, from the browser target: a renderer that burns a core is busy
 *    (script or layout), one that burns nothing is blocked on a wait (the GPU process, a lock);
 *  - pauses the page: a stack means its main thread is running script, and the top frames (with the minified source
 *    around the paused column) name the code; no pause in 5 s means it is stuck outside script.
 * It prints once a page. `DOT_HANG_STACKS=0` leaves the debugger off.
 */
type Cdp = (method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<any>
interface Frame { functionName: string; url: string; location: { scriptId: string; lineNumber: number; columnNumber: number } }

export const hangStacks = process.env.DOT_HANG_STACKS !== '0'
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

/** The diagnosis to run when a call to `cdp` timed out; `onPaused` registers a `Debugger.paused` listener. */
export function hangDiagnosis(cdp: Cdp, port: string, onPaused: (fn: (p: { reason: string; callFrames: Frame[] }) => void) => void) {
  let last: { reason: string; callFrames: Frame[] } | null = null, done = false
  onPaused(p => { last = p })
  return async (what: string) => {
    if (!hangStacks || done) return
    done = true
    const lines: string[] = []
    lines.push(await rendererCpu(port).catch(e => `renderer CPU: ${(e as Error).message}`))
    last = null
    await cdp('Debugger.pause', {}, 5000).catch(() => {})
    for (let i = 0; i < 50 && !last; i++) await sleep(100)
    const hit = last as { reason: string; callFrames: Frame[] } | null
    if (!hit) lines.push('no pause in 5 s: the main thread is stuck outside script (style, layout, paint, a native wait or the GPU)')
    else {
      lines.push(`the main thread is running script; its stack when paused:`)
      for (const f of hit.callFrames.slice(0, 12)) lines.push(`  at ${f.functionName || '(anonymous)'} ${file(f.url)}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1}`)
      for (const f of hit.callFrames.slice(0, 3)) {
        const src = await cdp('Debugger.getScriptSource', { scriptId: f.location.scriptId }, 5000).catch(() => null)
        const line = String(src?.result?.scriptSource ?? '').split('\n')[f.location.lineNumber] ?? '', c = f.location.columnNumber
        if (line) lines.push(`  source at ${f.functionName || '(anonymous)'}: …${line.slice(Math.max(0, c - 160), c)}⟨here⟩${line.slice(c, c + 160)}…`)
      }
      await cdp('Debugger.resume', {}, 5000).catch(() => {})
    }
    console.log(`  hang: ${what}\n    ${lines.join('\n    ')}`)
  }
}
