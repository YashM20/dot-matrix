/**
 * Headless Chrome over CDP with Node's built-in WebSocket (no deps), for the browser probes: launch a
 * page, evaluate, wait, screenshot, mouse / touch / key input, and collect uncaught errors. `serveDist`
 * runs `vite preview` on `dist/` for the length of a probe, so no server outlives it. Every CDP call has a
 * timeout (`CDP_TIMEOUT_MS`, default 60 s) and fails when the socket closes, so a hung or dead Chrome makes
 * a probe fail instead of waiting forever. Every page sets `__DOT_PROBE__` before it loads, so a production build
 * (`serveDist`) exposes the test hooks the probes read (src/lib/testHooks.ts). Chrome comes from `$CHROME` or the
 * usual Windows, Linux and macOS paths; `$CHROME_FLAGS` (space-separated) adds switches, e.g.
 * `--enable-unsafe-swiftshader` for WebGL on a CI runner without a GPU (.github/workflows/probes.yml).
 *
 * Release flags (src/site/flags.ts) come from localStorage only; the URL never sets one. `launch(w, h, { flags })`
 * seeds `localStorage['dot480:flags']` before any page script runs, on every page: `make` and `lab` are on unless
 * `flags` says otherwise, e.g. `launch(1440, 900, { flags: { xray: true, likes: false } })`. A seed only fills a flag
 * the page hasn't saved yet, so a probe's own `setFlag`, or `page.setFlags`, wins. To change flags mid-probe, call
 * `await page.setFlags({ likes: true })` on a page of the site's origin, then navigate. `null` drops an override,
 * but a flag in the launch seed comes back on the next page: turn a seeded flag off with `false`.
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { armProbeDeadline, beginWait, onProbeCleanup, pageSocket, startChrome } from './chrome'
import { hangDiagnosis, hangStacks } from './hang'
import { guardLoad } from './production'
export { armProbeDeadline, beginWait }

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export const findChrome = () => [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))

const DIST_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.md': 'text/markdown; charset=utf-8',
}
const ASSET_EXT = /\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2|wasm|json|map|txt|xml|webmanifest)$/i

/** In-process static server for `dist/` matching `vite preview` (blogRoutes, noApi, SPA fallback). Uses port 0 when `port === 0` or `DOT_EPHEMERAL_PORT=1`.
 * `dir` serves another build folder the same way (the A/B modes serve two: perf-compare's, scripts/site/first-dots.ts). */
export async function serveDist(port: number, dir = 'dist'): Promise<{ url: string; stop: () => void }> {
  const root = resolve(dir), prefix = root + sep
  if (!existsSync(join(root, 'index.html'))) throw new Error(`no ${dir}/index.html: build the site first`)
  const isFile = (p: string) => { try { return p.startsWith(prefix) && statSync(p).isFile() } catch { return false } }
  const resolveDist = (raw: string): string | null => {
    let path = raw.split('?')[0]
    try { path = decodeURIComponent(path) } catch { /* keep raw */ }
    path = '/' + path.replace(/^\/+/, '')
    if (/^\/api(\/|$)/.test(path)) return null
    if (/^\/blog(\/[^.]*)?$/.test(path)) {
      const exact = resolve(root, path.slice(1), 'index.html')
      return isFile(exact) ? exact : join(root, 'blog.html')
    }
    if (/^\/essay(\/|\.html)?$/.test(path)) return join(root, 'blog.html')
    if (/^\/lab\/?$/.test(path)) return join(root, 'lab.html')
    if (/^\/(privacy|terms)\/$/.test(path)) return join(root, `${path.slice(1, -1)}.html`)
    const rel = path.slice(1).replace(/\/+$/, '')
    const direct = rel ? resolve(root, rel) : join(root, 'index.html')
    if (isFile(direct)) return direct
    if (rel && isFile(resolve(root, `${rel}.html`))) return resolve(root, `${rel}.html`)
    if (rel && isFile(resolve(root, rel, 'index.html'))) return resolve(root, rel, 'index.html')
    if (path.startsWith('/assets/') || ASSET_EXT.test(path)) return null
    return join(root, 'index.html')
  }
  const server = createServer((req, res) => {
    const file = resolveDist(req.url ?? '/')
    if (!file) { res.writeHead(404); res.end(); return }
    try {
      const body = readFileSync(file)
      res.writeHead(200, { 'Content-Type': DIST_TYPES[extname(file)] ?? 'application/octet-stream' })
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch { res.writeHead(404); res.end() }
  })
  const listenPort = process.env.DOT_EPHEMERAL_PORT === '1' ? 0 : port
  return new Promise((ok, rej) => {
    server.once('error', rej)
    server.listen(listenPort, '127.0.0.1', () => {
      const actual = (server.address() as { port: number }).port
      const stop = () => { dropCleanup(); server.closeAllConnections(); server.close() }
      const dropCleanup = onProbeCleanup(() => { server.closeAllConnections(); server.close() })
      ok({ url: `http://localhost:${actual}/`, stop })
    })
  })
}

/** Default ms a CDP call may take before it rejects (`$CDP_TIMEOUT_MS` overrides). */
export const CDP_TIMEOUT_MS = Number(process.env.CDP_TIMEOUT_MS) || 60_000

/** How long a mouse event may wait for the renderer's ack before `mouse` says why it hangs (#589): 30 s, or
 * `$CDP_TIMEOUT_MS` when that is set (a raised override raises this too). */
const MOUSE_ACK_MS = Number(process.env.CDP_TIMEOUT_MS) || 30_000

const brief = (s: string, max = 90) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }
const cdpLabel = (method: string, params: Record<string, unknown>) => {
  if (method === 'Page.navigate' && typeof params.url === 'string') return `Page.navigate(${params.url})`
  if (method === 'Runtime.evaluate' && typeof params.expression === 'string') return `js(${brief(params.expression)})`
  return `CDP ${method}`
}

export interface Page {
  /** One CDP call; rejects after `timeoutMs` (default `CDP_TIMEOUT_MS`) or when the socket closes. */
  cdp: (method: string, params?: Record<string, unknown>, timeoutMs?: number) => Promise<any>
  /** Evaluate (awaiting promises); rejects on an exception, after `timeoutMs`, or when the socket closes. */
  js: <T = unknown>(expression: string, timeoutMs?: number) => Promise<T>
  waitFor: (expr: string, ms?: number) => Promise<boolean>
  /** Uncaught exceptions and console.error lines since the last `logs.length = 0`. */
  logs: string[]
  /** Finished downloads (after `allowDownloads`): the name the page gave and the bytes written. */
  downloads: { name: string; bytes: number }[]
  /** Save downloads into `dir` (under generated names) and record them in `downloads`. */
  allowDownloads: (dir: string) => Promise<void>
  shot: (file: string) => Promise<void>
  mouse: (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number, buttons?: number) => Promise<void>
  drag: (x0: number, y0: number, x1: number, y1: number, steps?: number) => Promise<void>
  /** One or more fingers: `points` per step, each `[x, y]`; a touchStart, moves, then a touchEnd. */
  touch: (path: [number, number][][]) => Promise<void>
  tap: (x: number, y: number) => Promise<void>
  key: (key: string, code: string, vk: number, modifiers?: number) => Promise<void>
  /** Calls `fn` with the params of every CDP event named `method` (enable its domain first, e.g. `Fetch.enable`). */
  on: (method: string, fn: (params: any) => void) => void
  /** Saves flag overrides in this origin's localStorage (`null` drops one); they apply from the next page load. */
  setFlags: (flags: Flags) => Promise<void>
  close: () => Promise<void>
}

/** Release flag overrides by id (src/site/flags.ts): `true` on, `false` off, `null` drops a saved one. */
export type Flags = Record<string, boolean | null>
/** What `launch` seeds on every page: the probe defaults `{ make: true, lab: true }` with `flags` over them (`null`
 *  leaves a flag out of the seed, so the page gets the visitor's value). */
export const seedFlags = (flags?: Flags): Record<string, boolean> =>
  Object.fromEntries(Object.entries({ make: true, lab: true, ...flags }).filter((e): e is [string, boolean] => e[1] !== null))

export interface LaunchOptions {
  /** Show real scrollbars (Chrome runs with `--hide-scrollbars` otherwise), so a `100vw` width that ignores the
   * scrollbar's width overflows here as it does on Windows desktops. */
  scrollbars?: boolean
  /** Set `__DOT_PROBE__` on every page, so a production build exposes its test hooks (default on). Off: the page runs
   * as a visitor's would (scripts/site/csp-browser.ts checks no test global is left then). */
  testHooks?: boolean
  /** Flags to seed on every page, over the probe defaults `{ make: true, lab: true }` (see the header). */
  flags?: Flags
  /** A mouse: headless Chrome on the runner reports no hover and no fine pointer, so the site takes its touch rules;
   * these Blink settings match `(hover: hover) and (pointer: fine)` instead. */
  mouse?: boolean
}

export async function launch(width: number, height: number, opts: LaunchOptions = {}): Promise<Page> {
  const chrome = findChrome()
  if (!chrome) throw new Error('no Chrome found (set $CHROME)')
  // a cold Chrome on a shared CI runner can take well over 10 s to open its DevTools port: startChrome waits and retries
  const { proc, port, profile, stderr } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', ...(opts.scrollbars ? [] : ['--hide-scrollbars']), ...(opts.mouse ? ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] : []), `--window-size=${width},${height}`, ...(process.env.CHROME_FLAGS?.split(' ').filter(Boolean) ?? []), 'about:blank'])
  const ws = new WebSocket(await pageSocket(port))
  let openTimer: ReturnType<typeof setTimeout> | undefined
  const endOpen = beginWait('CDP WebSocket open')
  const opened = await new Promise<boolean>(r => { openTimer = setTimeout(() => r(false), 20000); ws.addEventListener('open', () => r(true), { once: true }) })
  clearTimeout(openTimer)
  endOpen()
  if (!opened) { ws.close(); proc.kill(); throw new Error('the CDP socket did not open in 20 s') }
  let seq = 0
  const calls = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>(), logs: string[] = []
  let closed: Error | null = null
  const drop = (why: string) => { closed ??= new Error(why); for (const c of calls.values()) c.fail(closed); calls.clear() }
  ws.addEventListener('close', () => drop('CDP socket closed (Chrome exited or crashed)'))
  ws.addEventListener('error', () => drop('CDP socket error'))
  proc.on('exit', () => drop('Chrome exited'))
  const downloads: { name: string; bytes: number }[] = [], names = new Map<string, string>()
  const listeners = new Map<string, ((params: any) => void)[]>()
  const on = (method: string, fn: (params: any) => void) => { listeners.set(method, [...listeners.get(method) ?? [], fn]) }
  ws.addEventListener('message', e => {
    const m = JSON.parse(String(e.data))
    if (m.method) for (const fn of listeners.get(m.method) ?? []) fn(m.params)
    if (m.id && calls.has(m.id)) { calls.get(m.id)!.done(m); calls.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`)
    if (/^(Browser|Page)\.downloadWillBegin$/.test(m.method)) names.set(m.params.guid, m.params.suggestedFilename)
    if (/^(Browser|Page)\.downloadProgress$/.test(m.method) && m.params.state === 'completed' && names.has(m.params.guid)) { downloads.push({ name: names.get(m.params.guid)!, bytes: m.params.receivedBytes }); names.delete(m.params.guid) }
  })
  const cdp = (method: string, params: Record<string, unknown> = {}, timeoutMs = CDP_TIMEOUT_MS) => new Promise<any>((resolve, reject) => {
    if (closed) { reject(closed); return }
    // a page load on the Vercel team's hosts needs an approved, counted load (scripts/lib/production.ts)
    if ((method === 'Page.navigate' || method === 'Target.createTarget') && typeof params.url === 'string') {
      try { guardLoad(params.url) } catch (e) { reject(e); return }
    }
    const id = ++seq
    const endWait = beginWait(cdpLabel(method, params))
    const timer = setTimeout(() => { calls.delete(id); endWait(); reject(new Error(`CDP ${method} timed out after ${timeoutMs} ms`)) }, timeoutMs)
    calls.set(id, {
      done: m => { clearTimeout(timer); endWait(); resolve(m) },
      fail: e => { clearTimeout(timer); endWait(); reject(e) },
    })
    ws.send(JSON.stringify({ id, method, params }))
  })
  // a timed-out evaluate says why the page hung (./hang.ts); `js` is defined just below
  const diagnose = hangDiagnosis(cdp, (e, ms) => js(e, ms), port, stderr, fn => on('Debugger.paused', fn))
  const js = async <T = unknown>(expression: string, timeoutMs = CDP_TIMEOUT_MS): Promise<T> => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs)
      .catch(async (e: Error) => { if (/timed out/.test(e.message)) await diagnose(`js(${brief(expression)}) timed out after ${timeoutMs} ms`); throw e })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
    return r.result?.result?.value as T
  }
  // wall-clock bound: each poll may take at most what is left (≥ 1 s), so a busy page can't stretch the wait. On
  // performance.now(): a probe that froze `Date` for its Node-side checks (freezeWallClock) would otherwise wait forever
  const waitFor = async (expr: string, ms = 8000) => {
    const endWait = beginWait(`waitFor(${brief(expr)})`)
    try {
      const end = performance.now() + ms
      for (;;) {
        if (await js(expr, Math.max(1000, end - performance.now())).catch(() => false)) return true
        if (closed || performance.now() >= end) return false
        await sleep(100)
      }
    } finally {
      endWait()
    }
  }
  // A mouse event resolves when the renderer acks it, and Blink hands a move to the page on its next frame. One that
  // gets no ack in MOUSE_ACK_MS says why, while the event stays pending: the ack came during the check (the page was
  // blocked that long), the page's main thread is blocked or recovered only during the check (a real hang), the page
  // runs script but draws no frames (compositor / GPU stall), or the page is quick now and Chrome lost the ack. Only
  // in that last case is a move sent once more (a move twice is harmless; a press or release twice would click
  // twice). #589
  const mouse = async (type: string, x: number, y: number, buttons = 1, retry = type === 'mouseMoved'): Promise<void> => {
    const t0 = performance.now(), at = `${type} at (${Math.round(x)}, ${Math.round(y)})`
    let acked = 0
    const sent = cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : buttons, clickCount: 1 }, MOUSE_ACK_MS + 15_000)
      .then(() => { acked = performance.now() })
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = await Promise.race([sent.then(() => false), new Promise<boolean>(r => { timer = setTimeout(() => r(true), MOUSE_ACK_MS) })]).finally(() => clearTimeout(timer))
    if (!late) return
    sent.catch(() => {}) // settles after the check, or rejects at its own limit: either way it is reported below
    const s = (t: number) => `${((t - t0) / 1000).toFixed(1)} s`
    const t1 = performance.now(), alive = await js('1', 5000).then(() => true, () => false), t2 = performance.now()
    const frames = alive && await js('new Promise(r => requestAnimationFrame(() => r(1)))', 5000).then(() => true, () => false), t3 = performance.now()
    if (closed) throw closed
    // a check that answers but takes over a second means the page was still busy while it waited: it recovered then
    const lost = !acked && alive && frames && t2 - t1 <= 1000 && t3 - t2 <= 1000
    const why = acked ? `the ack came after ${s(acked)}, so the page was blocked that long and then recovered`
      : !alive ? "the page's main thread is blocked (it answers no script in 5 s), so the page itself hangs"
      : t2 - t1 > 1000 ? `the page's main thread was blocked and recovered after ${s(t2)}, so the page itself hung that long`
      : !frames ? 'the page runs script but draws no frame in 5 s (compositor or GPU stall)'
      : t3 - t2 > 1000 ? `the page runs script but drew its next frame only after ${s(t3)} (compositor or GPU stall)`
      : 'the page answers script and draws frames at once, so Chrome lost the input ack'
    if (retry && lost) { console.log(`  cdp: ${at} got no ack in ${MOUSE_ACK_MS / 1000} s; ${why}: sending it once more`); await mouse(type, x, y, buttons, false); return }
    throw new Error(`mouse ${at} got no ack in ${MOUSE_ACK_MS / 1000} s: ${why}`)
  }
  const drag = async (x0: number, y0: number, x1: number, y1: number, steps = 12) => {
    await mouse('mouseMoved', x0, y0, 0); await mouse('mousePressed', x0, y0)
    for (let i = 1; i <= steps; i++) { await mouse('mouseMoved', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(16) }
    await mouse('mouseReleased', x1, y1)
  }
  const pts = (step: [number, number][]) => step.map(([x, y], id) => ({ x, y, id, radiusX: 2, radiusY: 2, force: 1 }))
  const touch = async (path: [number, number][][]) => {
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(path[0]) })
    for (const step of path.slice(1)) { await sleep(16); await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(step) }) }
    await sleep(16); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const tap = (x: number, y: number) => touch([[[x, y]]])
  const key = async (k: string, code: string, vk: number, modifiers = 0) => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, modifiers, windowsVirtualKeyCode: vk })
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers, windowsVirtualKeyCode: vk })
    await sleep(120)
  }
  const shot = async (file: string) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.result.data, 'base64')) }
  const close = async () => { drop('page closed'); ws.close(); proc.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ } }
  await cdp('Page.enable'); await cdp('Runtime.enable')
  // DOT_HANG_STACKS=1: a stuck page still answers Debugger.pause, so a timeout can name its JS stack (./hang.ts)
  if (hangStacks) await cdp('Debugger.enable')
  // the app's test-only globals (src/lib/testHooks.ts) exist in a production build only when a probe asks for them
  // MAKE and the lab are behind flags that are off by default (src/site/flags.ts); the probes test them, so each page
  // starts with both on. Seeds fill only flags the page hasn't saved, so the probe's own choice (`setFlag`) wins.
  const seed = JSON.stringify(seedFlags(opts.flags))
  const flagsOn = `try{var k='dot480:flags',o=JSON.parse(localStorage.getItem(k)||'{}'),s=${seed};for(var f in s)if(!(f in o))o[f]=s[f];localStorage.setItem(k,JSON.stringify(o))}catch(e){}`
  // `testHooks: false` opens the page as a visitor's: no probe flag (the seeded flags still apply)
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `${opts.testHooks !== false ? 'globalThis.__DOT_PROBE__ = true;' : ''}${flagsOn}` })
  const setFlags = async (flags: Flags) => {
    await js(`(() => { const k = 'dot480:flags', o = JSON.parse(localStorage.getItem(k) || '{}'), s = ${JSON.stringify(flags)}; for (const f in s) { if (s[f] === null) delete o[f]; else o[f] = s[f] } localStorage.setItem(k, JSON.stringify(o)); return 1 })()`)
  }
  const allowDownloads = async (dir: string) => {
    const r = await cdp('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: dir, eventsEnabled: true })
    if (r.error) await cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir })
  }
  return { cdp, js, waitFor, logs, downloads, allowDownloads, shot, mouse, drag, touch, tap, key, on, setFlags, close } as Page
}
