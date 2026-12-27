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
import { chromeHostRules } from './production'

const ATTEMPT_MS = [10_000, 20_000, 30_000]
const TAIL = 2000

/** Headless Linux/CI switches that stop Chrome from blocking on sandbox, /dev/shm, D-Bus keyring or background fetches. */
const LINUX_CI_FLAGS = [
  '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-extensions', '--disable-sync', '--metrics-recording-only',
  '--password-store=basic', '--use-mock-keychain',
]

export interface Chrome {
  proc: ChildProcess; port: string; profile: string
  /** The end of Chrome's stderr so far (GPU process and renderer crashes land there), for a hang's diagnosis. */
  stderr: () => string
}
export interface StartChromeOptions { /** Allow arming `$DOT_PROBE_DEADLINE_S` if set (default true; pass false from runners like probes.ts). */ deadline?: boolean }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Live Chrome processes and cleanup hooks (e.g. local static servers) torn down when the global deadline fires. */
const liveChromes = new Set<{ proc: ChildProcess; profile: string }>()
const cleanups = new Set<() => void>()
const activeWaits = new Map<number, string>()
let waitSeq = 0
let lastWait = ''
let deadlineTimer: ReturnType<typeof setTimeout> | undefined
let deadlineArmed = false

/** Mark an in-flight wait so a probe deadline names what it was stuck waiting for. Returns a release function. */
export function beginWait(label: string): () => void {
  const id = ++waitSeq
  activeWaits.set(id, label)
  lastWait = label
  return () => { activeWaits.delete(id) }
}

/** Register a synchronous cleanup callback (e.g. closing an HTTP server) to run before the deadline exits. */
export function onProbeCleanup(fn: () => void): () => void {
  cleanups.add(fn)
  return () => { cleanups.delete(fn) }
}

/**
 * Arm a process-wide probe deadline (#564): if the script hasn't finished in `seconds` (or `$DOT_PROBE_DEADLINE_S`
 * when set to a positive number), print what it was waiting for, stop registered servers, kill every tracked Chrome,
 * remove temp profiles and exit 124. Unref'd so a finished probe never waits for the timer. Does nothing when neither
 * `seconds` nor a positive `$DOT_PROBE_DEADLINE_S` is given (pass `0` or `DOT_PROBE_DEADLINE_S=0` to keep it off).
 */
export function armProbeDeadline(seconds?: number): void {
  const envRaw = process.env.DOT_PROBE_DEADLINE_S
  const raw = seconds ?? (envRaw !== undefined && envRaw !== '' ? Number(envRaw) : 0)
  if (!Number.isFinite(raw) || raw <= 0) return
  if (deadlineTimer) clearTimeout(deadlineTimer)
  deadlineArmed = true
  const t0 = performance.now()
  deadlineTimer = setTimeout(() => {
    const elapsed = ((performance.now() - t0) / 1000).toFixed(1)
    const active = [...new Set(activeWaits.values())]
    const waiting = active.length ? active.join('; ') : (lastWait ? `after ${lastWait}` : 'script body')
    console.error(`✗ probe deadline exceeded (${raw} s limit, elapsed ${elapsed} s) while waiting for: ${waiting}`)
    for (const fn of [...cleanups]) { try { fn() } catch { /* best-effort */ } }
    for (const c of [...liveChromes]) {
      try { c.proc.kill('SIGKILL') } catch { /* already dead */ }
      try { rmSync(c.profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
    }
    liveChromes.clear()
    process.exit(124)
  }, raw * 1000)
  deadlineTimer.unref()
}

// Child probes spawned by scripts/ci/probes.ts carry DOT_PROBE_CHILD=1 so they arm immediately on import (catching
// pre-Chrome hangs) without ever arming inside the probes.ts runner process itself.
if (process.env.DOT_PROBE_CHILD === '1' && process.env.DOT_PROBE_DEADLINE_S) armProbeDeadline()

/** One start: resolves with the port, or rejects when Chrome exits or `limitMs` passes without a port. */
async function attempt(chrome: string, args: string[], prefix: string, limitMs: number): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), prefix))
  const extra = process.platform === 'linux' ? LINUX_CI_FLAGS.filter(f => !args.includes(f)) : []
  // the Vercel team's hosts don't resolve, so no page a probe opens spends the CDN budget (scripts/lib/production.ts)
  const base = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', `--host-resolver-rules=${chromeHostRules()}`, ...extra]
  const dedup = [...base, ...args.filter(a => !base.includes(a))]
  const proc = spawn(chrome, dedup, { stdio: ['ignore', 'ignore', 'pipe'] })
  const handle = { proc, profile }
  liveChromes.add(handle)
  let tail = '', exited: string | null = null
  // keep reading stderr for Chrome's whole life (a full pipe would block it); keep only the end, without the D-Bus
  // errors a runner (no session bus) logs all along, which pushed every other line out of a failed start's message
  proc.stderr!.on('data', (b: Buffer) => { tail = (tail + b.toString().replace(/^.*dbus\/bus\.cc.*(\n|$)/gm, '')).slice(-TAIL) })
  proc.on('exit', (code, signal) => { exited ??= `exit ${code ?? signal}`; liveChromes.delete(handle) })
  proc.on('error', e => { exited ??= e.message; liveChromes.delete(handle) })
  const t0 = performance.now()
  while (performance.now() - t0 < limitMs && !exited) {
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim()
      if (port) return { proc, port, profile, stderr: () => tail }
    } catch { /* not written yet */ }
    await sleep(50)
  }
  const quit = exited
  proc.kill('SIGKILL')
  liveChromes.delete(handle)
  await sleep(200)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
  const why = quit ? `Chrome quit before opening its DevTools port (${quit})` : `no DevTools port in ${limitMs / 1000} s`
  throw new Error(`${why}${tail.trim() ? `; Chrome's stderr ends:\n${tail.trim()}` : ''}`)
}

/**
 * Start Chrome with `--headless=new`, a DevTools port and a fresh profile (`prefix` names its temp folder), plus `args`
 * (window size, switches, the first URL). Retries on a slow or hung cold start; the caller owns `proc` and removes `profile` when done.
 */
export async function startChrome(chrome: string, args: string[], prefix = 'dot-probe-', opts: StartChromeOptions = {}): Promise<Chrome> {
  if (opts.deadline !== false && !deadlineArmed && process.env.DOT_PROBE_DEADLINE_S) armProbeDeadline()
  let last: unknown
  for (let i = 0; i < ATTEMPT_MS.length; i++) {
    const t0 = performance.now()
    const endWait = beginWait(`startChrome attempt ${i + 1}/${ATTEMPT_MS.length} (waiting for DevTools port)`)
    try {
      const c = await attempt(chrome, args, prefix, ATTEMPT_MS[i])
      if (i > 0 || performance.now() - t0 > 10_000) console.log(`  chrome: DevTools port open after ${((performance.now() - t0) / 1000).toFixed(1)} s (attempt ${i + 1})`)
      return c
    } catch (e) {
      last = e
      console.log(`  chrome: start ${i + 1} of ${ATTEMPT_MS.length} failed: ${(e as Error).message}`)
    } finally {
      endWait()
    }
  }
  throw new Error(`Chrome did not open a DevTools port in ${ATTEMPT_MS.length} starts: ${(last as Error).message}`)
}

/** The first page target's WebSocket URL; waits up to 10 s for Chrome to list it. */
export async function pageSocket(port: string): Promise<string> {
  const endWait = beginWait(`pageSocket (waiting for Chrome page target on port ${port})`)
  try {
    for (let i = 0; ; i++) {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json() as { type: string; webSocketDebuggerUrl: string }[]
        const page = targets.find(t => t.type === 'page')
        if (page) return page.webSocketDebuggerUrl
      } catch (e) { if (i >= 100) throw e }
      if (i >= 100) throw new Error(`Chrome on port ${port} lists no page target`)
      await sleep(100)
    }
  } finally {
    endWait()
  }
}
