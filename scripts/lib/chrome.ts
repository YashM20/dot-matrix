/**
 * Start headless Chrome with a DevTools port, for the browser probes (scripts/lib/cdp.ts `launch` and the probes that
 * drive CDP themselves). Chrome writes `DevToolsActivePort` into its profile once the port is open; this waits for
 * that file, and fails an attempt early when Chrome exits first.
 *
 * A cold first launch on a fresh CI runner sometimes never opens the port in time (issue #224: `nav`, `mobile`,
 * `layout`, `editor` and the screenshots each failed this way as the first launch of their job). An attempt that has
 * no port after `ATTEMPT_MS` is killed and started once more with a fresh profile; the second start finds Chrome's
 * files in the disk cache. When both fail, the error carries the end of Chrome's own stderr, so the log says why.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ATTEMPT_MS = [10_000, 20_000, 30_000]
const TAIL = 2000

/** Headless Linux/CI switches that stop Chrome from blocking on sandbox, /dev/shm, D-Bus keyring or background fetches. */
const LINUX_CI_FLAGS = [
  '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-extensions', '--disable-sync', '--metrics-recording-only',
  '--password-store=basic', '--use-mock-keychain',
]

export interface Chrome { proc: ChildProcess; port: string; profile: string }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** One start: resolves with the port, or rejects when Chrome exits or `limitMs` passes without a port. */
async function attempt(chrome: string, args: string[], prefix: string, limitMs: number): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), prefix))
  const extra = process.platform === 'linux' ? LINUX_CI_FLAGS.filter(f => !args.includes(f)) : []
  const base = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', ...extra]
  const dedup = [...base, ...args.filter(a => !base.includes(a))]
  const env = process.platform === 'linux' && !process.env.DBUS_SESSION_BUS_ADDRESS ? { ...process.env, DBUS_SESSION_BUS_ADDRESS: '/dev/null' } : process.env
  const proc = spawn(chrome, dedup, { stdio: ['ignore', 'ignore', 'pipe'], env })
  let tail = '', exited: string | null = null
  // keep reading stderr for Chrome's whole life (a full pipe would block it); keep only the end
  proc.stderr!.on('data', (b: Buffer) => { tail = (tail + b.toString()).slice(-TAIL) })
  proc.on('exit', (code, signal) => { exited ??= `exit ${code ?? signal}` })
  proc.on('error', e => { exited ??= e.message })
  const t0 = performance.now()
  while (performance.now() - t0 < limitMs && !exited) {
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim()
      if (port) return { proc, port, profile }
    } catch { /* not written yet */ }
    await sleep(50)
  }
  proc.kill('SIGKILL')
  await sleep(200)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
  const why = exited ? `Chrome quit before opening its DevTools port (${exited})` : `no DevTools port in ${limitMs / 1000} s`
  throw new Error(`${why}${tail.trim() ? `; Chrome's stderr ends:\n${tail.trim()}` : ''}`)
}

/**
 * Start Chrome with `--headless=new`, a DevTools port and a fresh profile (`prefix` names its temp folder), plus `args`
 * (window size, switches, the first URL). Retries on a slow or hung cold start; the caller owns `proc` and removes `profile` when done.
 */
export async function startChrome(chrome: string, args: string[], prefix = 'dot-probe-'): Promise<Chrome> {
  let last: unknown
  for (let i = 0; i < ATTEMPT_MS.length; i++) {
    const t0 = performance.now()
    try {
      const c = await attempt(chrome, args, prefix, ATTEMPT_MS[i])
      if (i > 0 || performance.now() - t0 > 10_000) console.log(`  chrome: DevTools port open after ${((performance.now() - t0) / 1000).toFixed(1)} s (attempt ${i + 1})`)
      return c
    } catch (e) {
      last = e
      console.log(`  chrome: start ${i + 1} of ${ATTEMPT_MS.length} failed: ${(e as Error).message}`)
    }
  }
  throw new Error(`Chrome did not open a DevTools port in ${ATTEMPT_MS.length} starts: ${(last as Error).message}`)
}

/** The first page target's WebSocket URL; waits up to 10 s for Chrome to list it. */
export async function pageSocket(port: string): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[]
      const page = targets.find(t => t.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch (e) { if (i >= 100) throw e }
    if (i >= 100) throw new Error(`Chrome on port ${port} lists no page target`)
    await sleep(100)
  }
}
