/**
 * Prerender on hover (#707), headless Chrome over CDP. Serves `dist/` the way Vercel does (./serve.ts: the
 * `Speculation-Rules` header, the CSP) behind two small proxies on their own ports, so both sides run the same build on
 * the same runner and differ only in the rules file:
 *  - `main`: the rules main had before #707, prefetch for the blog, ABOUT and the legal pages;
 *  - `branch`: this tree's `public/speculation-rules.json`, prerender for the blog and ABOUT.
 * Each proxy adds a same-origin `/__probe.js` to every HTML page. It reports the page's navigation entry, its
 * `activationStart` and its largest paint to `/__probe` once the page is shown, so nothing has to follow the tab through
 * the activation. Each run is a fresh Chrome: open the blog, rest the pointer on a link (a post, the bar's ABOUT) until
 * Chrome says the speculation is ready, then click. "Click to LCP" is the new page's LCP from the moment it was shown:
 * `lcp - activationStart` (at least 0) for a prerendered page, `lcp` for a page loaded on the click.
 * Chrome refuses a prerender while a DevTools session sits on the page target itself (`IsPrerenderAllowed` in Chromium's
 * devtools_instrumentation.cc: `HasSessionsWithoutTabTargetSupport`, final status `PrerenderingDisabledByDevTools`), and
 * scripts/lib/cdp.ts attaches that way. So this probe has its own small client that attaches through the tab target, as
 * Puppeteer does, and drives the page from the session the tab hands it.
 * Checks (branch side, then a report of both sides):
 *  - the blog post and ABOUT are prerendered on hover and opened from the prerender (`activationStart > 0`);
 *  - main's rules prerender nothing (the comparison is fair);
 *  - nothing a page does after it is shown runs in a prerender nobody opened: no TRENDING read (`/api/likes/trending`,
 *    with the likes flag on) before the click, and one after it (the gate held it, src/site/settle.ts);
 *  - a THEME change in the tab after the prerender started shows on the opened ABOUT: the attributes and the store.
 *
 *   npx tsx scripts/site/prerender-browser.ts [--runs 5] [--post living-matter]   (after vite build + postbuild)
 */
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http'
import { rmSync } from 'node:fs'
import { findChrome, seedFlags, sleep } from '../lib/cdp'
import { startChrome } from '../lib/chrome'
import { checker } from '../lib/check'
import { serveVercel } from './serve'

if (!findChrome()) { console.log('no Chrome found: skipped'); process.exit(0) }
const arg = (name: string, d: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : d }
const RUNS = Math.max(1, Number(arg('runs', '5'))), POST = arg('post', 'living-matter')
const PORT = Number(process.env.PORT) || 4391
const { assert, done } = checker('prerender browser')

/** The rules file on main before #707: prefetch only. */
const MAIN_RULES = JSON.stringify({ prefetch: [{ source: 'document', eagerness: 'moderate', where: { and: [
  { or: [{ href_matches: ['/blog', '/blog/*', '/privacy{/}?', '/privacy.html', '/terms{/}?', '/terms.html'] }, { and: [{ href_matches: '/about{/}?' }, { not: { selector_matches: '#root a' } }] }] },
  { not: { href_matches: ['/api/*', '/r/*', '/ingest/*', '/widget/*', '/lab/*'] } },
  { not: { selector_matches: 'a[href*="?"]' } },
] } }] })

/** Runs in every page: its navigation and largest paint, sent once the page is shown (plus 2.5 s for the paint). */
const PROBE_JS = `(() => {
  const nav = performance.getEntriesByType('navigation')[0] || {}, pre = !!document.prerendering
  let lcp = null, el = ''
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { lcp = e.startTime; el = e.element ? e.element.tagName.toLowerCase() + (e.element.className ? '.' + String(e.element.className).split(' ')[0] : '') : '' } }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch (e) {}
  const send = () => setTimeout(() => {
    const d = document.documentElement, t = window.dot480 && window.dot480.getTheme ? window.dot480.getTheme() : null
    navigator.sendBeacon('/__probe', JSON.stringify({ path: location.pathname, pre, activationStart: nav.activationStart || 0, lcp, el, scheme: d.dataset.scheme, accent: d.dataset.accent, store: t && t.accent }))
  }, 2500)
  if (document.prerendering) document.addEventListener('prerenderingchange', send, { once: true })
  else if (document.readyState === 'complete') send()
  else addEventListener('load', send, { once: true })
})()`

interface Report { path: string; pre: boolean; activationStart: number; lcp: number | null; el: string; scheme?: string; accent?: string; store?: string | null }
interface Hit { at: number; path: string; purpose: string }
type Side = 'main' | 'branch'

const up = await serveVercel(PORT)
/** A proxy to the Vercel-like server on `port`: `rules` replaces the rules file (null: this tree's). */
function proxy(port: number, rules: string | null): { url: string; hits: Hit[]; reports: Report[]; server: Server } {
  const hits: Hit[] = [], reports: Report[] = []
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    hits.push({ at: performance.now(), path, purpose: String(req.headers['sec-purpose'] ?? '') })
    if (path === '/__probe.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(PROBE_JS); return }
    if (path === '/__probe') {
      let body = ''
      req.on('data', c => { body += c }); req.on('end', () => { try { reports.push(JSON.parse(body)) } catch { /* not ours */ } res.writeHead(204); res.end() })
      return
    }
    if (rules && path === '/speculation-rules.json') { res.writeHead(200, { 'Content-Type': 'application/speculationrules+json' }); res.end(rules); return }
    // both sides uncompressed, so the HTML can take the probe script and neither side pays for it differently
    const headers: IncomingHttpHeaders = { ...req.headers }
    delete headers['accept-encoding']
    const out = request({ host: '127.0.0.1', port: PORT, path: req.url, method: req.method, headers }, r => {
      const h = { ...r.headers }
      if (!String(h['content-type'] ?? '').startsWith('text/html')) { res.writeHead(r.statusCode ?? 502, h); r.pipe(res); return }
      const chunks: Buffer[] = []
      r.on('data', c => chunks.push(c)); r.on('end', () => {
        delete h['content-length']
        res.writeHead(r.statusCode ?? 502, h)
        res.end(Buffer.concat(chunks).toString('utf8').replace('</body>', '<script src="/__probe.js" defer></script></body>'))
      })
    })
    out.on('error', () => { res.writeHead(502); res.end() })
    req.pipe(out)
  })
  server.listen(port)
  return { url: `http://localhost:${port}`, hits, reports, server }
}
const sides: Record<Side, ReturnType<typeof proxy>> = { main: proxy(PORT + 1, MAIN_RULES), branch: proxy(PORT + 2, null) }

/** A page driven through its tab target (see the header): what `run` needs of scripts/lib/cdp.ts's `Page`, and no more. */
interface Page {
  cdp: (method: string, params?: Record<string, unknown>) => Promise<any>
  js: <T = unknown>(expression: string) => Promise<T>
  waitFor: (expression: string, ms: number) => Promise<boolean>
  mouse: (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number) => Promise<void>
  on: (method: string, fn: (params: any) => void) => void
  close: () => Promise<void>
}
async function open(width: number, height: number): Promise<Page> {
  const { proc, port, profile } = await startChrome(findChrome()!, ['--hide-scrollbars', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
    `--window-size=${width},${height}`, ...(process.env.CHROME_FLAGS?.split(' ').filter(Boolean) ?? []), 'about:blank'])
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as { webSocketDebuggerUrl: string }
  const ws = new WebSocket(webSocketDebuggerUrl)
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', fail, { once: true }) })
  let seq = 0, pageSession = ''
  const calls = new Map<number, (m: any) => void>(), listeners = new Map<string, ((params: any) => void)[]>()
  ws.addEventListener('message', e => {
    const m = JSON.parse(String(e.data))
    if (m.id && calls.has(m.id)) { calls.get(m.id)!(m); calls.delete(m.id) }
    else if (m.method) for (const fn of listeners.get(`${m.sessionId ?? ''}|${m.method}`) ?? []) fn(m.params)
  })
  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) => new Promise<any>((ok, fail) => {
    const id = ++seq, timer = setTimeout(() => { calls.delete(id); fail(new Error(`CDP ${method} timed out`)) }, 30_000)
    calls.set(id, m => { clearTimeout(timer); if (m.error) fail(new Error(`CDP ${method}: ${m.error.message}`)); else ok(m.result) })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
  const on = (method: string, fn: (params: any) => void, session = pageSession) => { const k = `${session}|${method}`; listeners.set(k, [...listeners.get(k) ?? [], fn]) }
  const { targetInfos } = await send('Target.getTargets', { filter: [{ type: 'tab' }] }) as { targetInfos: { targetId: string; type: string }[] }
  const tab = targetInfos.find(t => t.type === 'tab')
  if (!tab) throw new Error('Chrome lists no tab target')
  const { sessionId: tabSession } = await send('Target.attachToTarget', { targetId: tab.targetId, flatten: true })
  const attached = new Promise<string>(ok => on('Target.attachedToTarget', (e: { sessionId: string; targetInfo: { type: string; subtype?: string } }) => { if (e.targetInfo.type === 'page' && !e.targetInfo.subtype) ok(e.sessionId) }, tabSession))
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, tabSession)
  pageSession = await attached
  const cdp = (method: string, params: Record<string, unknown> = {}) => send(method, params, pageSession)
  const js = async <T,>(expression: string) => {
    const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed')
    return r.result?.value as T
  }
  const waitFor = async (expression: string, ms: number) => {
    for (const end = performance.now() + ms; performance.now() < end; await sleep(100)) if (await js(expression).catch(() => false)) return true
    return false
  }
  const mouse = async (type: string, x: number, y: number) => { await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }) }
  await cdp('Page.enable'); await cdp('Runtime.enable')
  // the likes flag on (TRENDING reads with it), as scripts/lib/cdp.ts seeds flags: localStorage before any page script
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('dot480:flags',${JSON.stringify(JSON.stringify(seedFlags({ likes: true })))})}catch(e){}` })
  const close = async () => { ws.close(); proc.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ } }
  return { cdp, js, waitFor, mouse, on: (m, f) => on(m, f), close }
}

/** Speculation status updates from the Preload domain, by URL path. */
async function preloads(p: Page) {
  const status = new Map<string, string>()
  const note = (e: { key?: { url?: string; action?: string }; status?: string; prerenderStatus?: string; prefetchStatus?: string }) => {
    if (!e.key?.url) return
    status.set(`${e.key.action}:${new URL(e.key.url).pathname}`, `${e.status}${e.prerenderStatus ? ` (${e.prerenderStatus})` : e.prefetchStatus ? ` (${e.prefetchStatus})` : ''}`)
  }
  p.on('Preload.prerenderStatusUpdated', note); p.on('Preload.prefetchStatusUpdated', note)
  // why Chrome may hold back: a preference, a saver mode or a holdback (said once per run), and a rules file it refused
  p.on('Preload.preloadEnabledStateUpdated', e => { const off = Object.entries(e).filter(([, v]) => v === true).map(([k]) => k); if (off.length) status.set('enabled:', `off: ${off.join(', ')}`) })
  p.on('Preload.ruleSetUpdated', e => { if (e.ruleSet?.errorType) status.set('rules:', `${e.ruleSet.errorType} ${e.ruleSet.errorMessage ?? ''}`) })
  await p.cdp('Preload.enable').catch(() => {})
  return status
}

interface Run { side: Side; target: string; report?: Report; status: string; trendingBefore: number; trendingAfter: number }
/** One fresh Chrome: open the blog, hover `target`'s link until the speculation is ready, then click it. */
async function run(side: Side, target: string, beforeClick?: (p: Page) => Promise<void>): Promise<Run> {
  const s = sides[side], p = await open(1280, 800)
  try {
    await p.cdp('Page.navigate', { url: `${s.url}/blog/` })
    await p.waitFor(`document.readyState === 'complete' && !!document.querySelector('a[href="${target}"]')`, 15000)
    await sleep(1500)
    const status = await preloads(p)
    // the first link to it on screen (a page can hold a hidden copy), centred, then what the pointer will really touch
    const box = await p.js<{ x: number; y: number; hit: string }>(`(() => {
      const a = [...document.querySelectorAll('a[href="${target}"]')].find(x => x.checkVisibility() && x.getClientRects().length)
      a.scrollIntoView({ block: 'center', behavior: 'instant' })
      const r = a.getClientRects()[0], x = r.x + Math.min(r.width / 2, 20), y = r.y + r.height / 2
      return { x, y, hit: document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href') ?? String(document.elementFromPoint(x, y)?.tagName) }
    })()`)
    if (box.hit !== target) console.log(`  ${side} ${target}: the pointer lands on ${box.hit}`)
    await sleep(200)
    await p.mouse('mouseMoved', box.x, box.y)
    const ready = (k: string) => /^(Ready|Success)/.test(status.get(k) ?? '')
    for (let t = 0; t < 60 && !ready(`Prerender:${target}`) && !ready(`Prefetch:${target}`); t++) await sleep(100)
    await sleep(500)
    await beforeClick?.(p)
    const trending = () => s.hits.filter(h => h.path === '/api/likes/trending')
    const trendingBefore = trending().length
    await p.mouse('mousePressed', box.x, box.y).catch(() => {})
    await p.mouse('mouseReleased', box.x, box.y).catch(() => {})
    let report: Report | undefined
    for (let t = 0; t < 150 && !report; t++) { await sleep(100); report = s.reports.find(r => r.path === target) }
    await sleep(side === 'branch' && target.startsWith('/about') ? 6000 : 0) // TRENDING reads after the page settles and idles
    const served = s.hits.filter(h => h.path === target).map(h => h.purpose || 'navigation').join(' + ')
    const kept = `${[...status].filter(([k]) => k.endsWith(`:${target}`) || k.endsWith(':')).map(([k, v]) => `${k.split(':')[0]} ${v}`).join(', ') || 'no speculation'}; served as ${served || 'nothing'}`
    const trendingAfter = trending().length - trendingBefore
    s.reports.length = 0; s.hits.length = 0
    return { side, target, report, status: kept, trendingBefore, trendingAfter }
  } finally { await p.close() }
}

const toLcp = (r?: Report) => (!r || r.lcp === null ? NaN : r.activationStart > 0 ? Math.max(0, r.lcp - r.activationStart) : r.lcp)
const median = (xs: number[]) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : NaN }
const ms = (x: number) => (Number.isFinite(x) ? `${Math.round(x)} ms` : 'n/a')

try {
  const targets = [`/blog/${POST}/`, '/about/']
  const runs: Run[] = []
  for (let i = 0; i < RUNS; i++) for (const target of targets) for (const side of (i % 2 ? ['branch', 'main'] : ['main', 'branch']) as Side[]) {
    const r = await run(side, target)
    runs.push(r)
    console.log(`  ${side.padEnd(6)} ${target.padEnd(24)} ${r.report ? `${ms(toLcp(r.report)).padStart(7)} click to LCP, activationStart ${ms(r.report.activationStart)}, LCP ${r.report.el}` : 'no report'}  [${r.status}]`)
  }
  for (const target of targets) {
    const b = runs.filter(r => r.side === 'branch' && r.target === target), m = runs.filter(r => r.side === 'main' && r.target === target)
    assert(`prerender: ${target} opens from a prerender on hover (${b.filter(r => r.report?.activationStart).length} of ${b.length} runs)`, b.filter(r => r.report && r.report.activationStart > 0).length >= Math.ceil(b.length / 2), b.map(r => r.status).join('; '))
    assert(`prerender: main's rules prerender nothing on ${target}`, m.every(r => r.report && r.report.activationStart === 0), m.map(r => r.status).join('; '))
    console.log(`  ${target}: click to LCP, median of ${RUNS}: main ${ms(median(m.map(r => toLcp(r.report))))}, branch ${ms(median(b.map(r => toLcp(r.report))))}`)
  }
  const about = runs.filter(r => r.side === 'branch' && r.target === '/about/' && r.report?.activationStart)
  assert('prerender: a prerendered ABOUT reads TRENDING only once it is opened (none before the click, one after)', about.length > 0 && about.every(r => r.trendingBefore === 0 && r.trendingAfter >= 1), about.map(r => `${r.trendingBefore} before, ${r.trendingAfter} after`).join('; '))

  // THEME changed in this tab after the prerender started: ABOUT opens in it
  const themed = await run('branch', '/about/', async p => { await p.js(`localStorage.setItem('dot480:theme', JSON.stringify({ scheme: 'light', accent: 'vite' })), 1`) })
  const t = themed.report
  assert('prerender: a THEME picked after the prerender started shows on the opened ABOUT (attributes and store)', !!t && t.activationStart > 0 && t.scheme === 'light' && t.accent === 'vite' && t.store === 'vite', JSON.stringify(t ?? themed.status))
} finally {
  up.stop()
  for (const s of Object.values(sides)) { s.server.closeAllConnections(); s.server.close() }
}
done('prerender browser checks passed')
