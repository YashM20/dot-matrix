/**
 * Site audit in headless Chrome over CDP (Node's built-in WebSocket, no deps):
 *  - every board (`/<board>/`) and every view at 375 px, touch emulation: horizontal overflow, the
 *    elements that cause it, tap targets under 24 px, console errors; full-page screenshots;
 *  - lazy loading: which JS chunks the first load fetched, that hovering a board tab prefetches its chunk;
 *  - deep links: `/<board>/` and `?board=` open the board, the title and og tags follow, the address bar
 *    moves to `/<board>/`.
 *  - phone chrome (docs/POLISH-PLAN.md §2 P0, ids `<check>:<page>`): `tap44`, every chrome target (nav, header and
 *    footer links and buttons) on the essay, privacy and terms is ≥ 44 × 44 px; `tabbar`, the widget page has the
 *    tab bar; `focus-clear`, after each Tab (real key events) on home, ABOUT, the widget page, the essay and privacy,
 *    the focused element is clear of the pinned top bar and the tab bar (scripts/lib/site-probe.ts `tabWalk`).
 * `KNOWN` lists today's failures: they print as known and don't fail the run (scripts/lib/check.ts `knownChecker`).
 * Needs a server for dist/: `pnpm build && npx vite preview --port 4317`, then
 * `npx tsx scripts/site/mobile.ts [baseUrl] [ids]`, where `ids` (comma-separated) runs only those boards, `tab:<view>`,
 * `fps`, `chrome` or `first-load` (the lazy-loading and deep-link checks). Screenshots → `.snapshots/w0/`. Chrome: $CHROME or the usual paths.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardIds } from '../../src/widgets/manifest'
import { pageMeta } from '../../src/site/meta'
import { launch } from '../lib/cdp'
import { knownChecker } from '../lib/check'
import { menuShown } from '../lib/menu'
import { tabWalk } from '../lib/site-probe'
import { pageSocket, startChrome } from '../lib/chrome'
import { guardedFetch } from '../lib/production'

/**
 * Today's failures (docs/POLISH-PLAN.md §2). Each P1–P3 task deletes its ids when its fix lands, which makes the
 * check a gate. Seeded from a run against `pnpm dev`.
 */
const KNOWN: readonly string[] = []

const base = (process.argv[2] ?? 'http://localhost:4317/').replace(/\/?$/, '/')
const only = process.argv[3]?.split(',')
const out = join('.snapshots', 'w0')
mkdirSync(out, { recursive: true })
const W = 375, H = 812
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!chrome) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const { proc, port, profile } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], 'dot-w0-')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const ws = new WebSocket(await pageSocket(port))
await new Promise(r => ws.addEventListener('open', r, { once: true }))
let seq = 0
const calls = new Map<number, (m: any) => void>()
let logs: string[] = []
ws.addEventListener('message', e => {
  const m = JSON.parse(String(e.data))
  if (m.id && calls.has(m.id)) { calls.get(m.id)!(m); calls.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`)
})
const cdp = (method: string, params: Record<string, unknown> = {}) => new Promise<any>(r => { const id = ++seq; calls.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expression: string) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
const waitFor = async (expr: string, ms = 15000) => { for (let i = 0; i < ms / 100; i++) { if (await js(expr).catch(() => false)) return true; await sleep(100) } return false }
const { check, done } = knownChecker(KNOWN, 'mobile')
const shot = async (name: string) => {
  const h = Math.min(8000, Math.ceil(await js('document.documentElement.scrollHeight')))
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: 1, mobile: true })
  await sleep(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64'))
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: true })
}
const jsFiles = () => js(`performance.getEntriesByType('resource').map(e => e.name).filter(n => n.endsWith('.js')).map(n => n.split('/').pop())`) as Promise<string[]>

/** Overflow and tap-target audit of the current page at W px. */
const AUDIT = `(() => {
  const W = ${W}, doc = document.documentElement
  const wide = [], small = []
  const label = el => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + (el.textContent ? ' "' + el.textContent.trim().slice(0, 18) + '"' : '')
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    // only elements that stick out of the page, not ones clipped inside a scroller of their own
    let clipped = false
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowX !== 'visible' && s.overflowX !== 'clip' || s.overflow === 'hidden') { const pr = p.getBoundingClientRect(); if (pr.right <= W + 1) { clipped = true; break } } }
    if (!clipped && (r.right > W + 1 || r.left < -1)) wide.push(label(el) + ' ' + Math.round(r.left) + '..' + Math.round(r.right))
    if (el.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=slider], [role=button], [tabindex="0"]') && getComputedStyle(el).visibility !== 'hidden') {
      if (Math.min(r.width, r.height) < 24 && !el.closest('.sr-only')) small.push(label(el) + ' ' + Math.round(r.width) + '×' + Math.round(r.height))
    }
  }
  return { scrollW: Math.max(doc.scrollWidth, document.body.scrollWidth), wide: wide.slice(0, 6), wideN: wide.length, small: small.slice(0, 6), smallN: small.length }
})()`
type Audit = { scrollW: number; wide: string[]; wideN: number; small: string[]; smallN: number }

/**
 * The chunks `seeds` load with them: their static imports (`import … from "./x.js"`, `import "./x.js"`, `export … from`),
 * followed through dist/assets. A dynamic `import("./x.js")` is not followed. Empty without a dist/ (a dev server).
 */
function staticClosure(seeds: string[]): Set<string> {
  const dir = join('dist', 'assets'), out = new Set<string>()
  if (!existsSync(dir)) return out
  const files = new Set(readdirSync(dir)), todo = seeds.filter(f => files.has(f))
  const STATIC_IMPORT = /(?:^|[;\s}])(?:import|export)\s*(?:[^'"();]*?from\s*)?["']\.\/([^"']+\.js)["']/g
  while (todo.length) {
    const f = todo.pop()!
    if (out.has(f)) continue
    out.add(f)
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(STATIC_IMPORT)) if (files.has(m[1]) && !out.has(m[1])) todo.push(m[1])
  }
  return out
}
const audit = async (name: string) => {
  const a = await js(AUDIT) as Audit
  check(`${name}: no horizontal overflow at ${W}px`, a.scrollW <= W + 1 && a.wideN === 0, a.scrollW > W + 1 || a.wideN ? `scrollWidth ${a.scrollW}; ${a.wideN} wide: ${a.wide.join(' | ')}` : '')
  if (a.smallN) console.log(`  · ${name}: ${a.smallN} tap target(s) < 24px: ${a.small.join(' | ')}`)
  return a
}

/**
 * F0.10 per-card fps, end to end (DotWidget → the X-ray HUD's `<measured>/<subscribed> FPS`): no shipped card
 * sets `fps`, so one animated card gets `fps:30` patched into its JS chunk as it is served. Desktop (fine
 * pointer, 8 cores) must subscribe at 30, a coarse-pointer page at the phone tier's 15.
 */
async function fpsRow() {
  const { boards } = await import('../../src/widgets')
  const pick = boards.filter(b => b.id !== boardIds[0] && b.id !== 'physics').flatMap(b => b.items.map(p => ({ board: b.id, p })))
    .find(({ p }) => p.animated && !p.media && !p.clock && !p.burst && !p.controls?.length && p.fps === undefined)
  if (!pick) { check('fps: a card with fps 30 subscribes at 30 on desktop and 15 on a coarse-pointer page', false, 'no plain animated card to patch'); return }
  // the minifier may print the id as "…", '…' or `…`
  const id = pick.p.id, lit = new RegExp(`id:(["'\`])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`)
  let patched = 0
  const onPaused = async (e: MessageEvent) => {
    const m = JSON.parse(String(e.data))
    if (m.method !== 'Fetch.requestPaused') return
    const { requestId, responseStatusCode, responseHeaders } = m.params
    const r = await cdp('Fetch.getResponseBody', { requestId })
    const body = r.result ? (r.result.base64Encoded ? Buffer.from(r.result.body, 'base64').toString('utf8') : r.result.body) as string : ''
    if (!lit.test(body)) { await cdp('Fetch.continueRequest', { requestId }); return }
    patched++
    const headers = (responseHeaders as { name: string; value: string }[]).filter(h => !/^content-(length|encoding)$/i.test(h.name))
    await cdp('Fetch.fulfillRequest', { requestId, responseCode: responseStatusCode, responseHeaders: headers, body: Buffer.from(body.replace(lit, m => `${m},fps:30`)).toString('base64') })
  }
  ws.addEventListener('message', onPaused)
  // X-ray is behind its flag (off by default, set through localStorage only): the HUD needs it on
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{var k='dot480:flags',o=JSON.parse(localStorage.getItem(k)||'{}');o.xray=true;localStorage.setItem(k,JSON.stringify(o))}catch(e){}` })
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/assets/*.js', requestStage: 'Response' }] })
  const subscribed = async (phone: boolean) => {
    await cdp('Emulation.setDeviceMetricsOverride', phone ? { width: W, height: H, deviceScaleFactor: 1, mobile: true } : { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setTouchEmulationEnabled', phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
    await cdp('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: 8 }) // only the pointer decides here
    await cdp('Page.navigate', { url: `${base}${pick.board}/` })
    const card = `document.querySelector('[data-card-id="${id}"]')`
    if (!await waitFor(`!!${card}?.querySelector('canvas, svg')`, 20000)) return 'card did not render'
    // X-ray lives in the MORE menu of the row under the card
    await js(`${card}.parentElement.querySelector('.dot-card-row-more')?.click()`)
    const how = `[...${card}.parentElement.querySelectorAll('.dot-card-menu [role^="menuitem"]')].find(b => /X-ray/.test(b.textContent))`
    if (!await waitFor(`!!${how}`, 5000)) return 'no X-ray item in the MORE menu (xray flag off?)'
    // a held menu (not placed yet) drops the click (#605)
    if (!await waitFor(menuShown('.dot-card-menu', `${card}.parentElement`), 10000)) return 'the MORE menu never showed'
    await js(`${how}.click()`)
    const hud = `(${card}.textContent.match(/(\\d+)\\/(\\d+) FPS/) || [])[2]`
    return await waitFor(`!!${hud}`, 10000) ? Number(await js(hud)) : 'no X-ray fps HUD'
  }
  try {
    const desk = await subscribed(false), phone = await subscribed(true)
    check('fps: a card with fps 30 subscribes at 30 on desktop and 15 on a coarse-pointer page', desk === 30 && phone === 15 && patched >= 2,
      `${pick.board}/${id}: desktop ${desk}, phone ${phone} (chunk patched ${patched}×)`)
  } finally {
    ws.removeEventListener('message', onPaused)
    await cdp('Fetch.disable'); await cdp('Emulation.setHardwareConcurrencyOverride', { hardwareConcurrency: 0 }).catch(() => {})
  }
}

try {
  await cdp('Page.enable'); await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: true })
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const boardReady = `!!document.querySelector('.board-grid canvas, .board-grid svg')`
  // `/` is ALL (#315): every card in one windowed grid
  const allReady = `!!document.querySelector('.browse-grid canvas, .browse-grid svg')`

  if (!only || only.includes('first-load')) {
    // first load: entry + static imports, then ALL's lazy chunk and the boards of the cards on screen
    await cdp('Page.navigate', { url: base })
    check('home opens ALL', await waitFor(allReady))
    // everything fetched must be the entry or one of its modulepreloads (the static closure): no lazy chunk
    const html = await (await guardedFetch(base)).text()
    const preload = new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map(m => m[1]))
    // after first paint, by design: the board blurbs (UX U1), the command layer, mounted once the page is idle (C10),
    // and the phone sheets it warms (the board sheet, the sheet itself, the display list); the home's hero card and
    // live number band (T2: the `home` chunk and the halftone it draws with), mounted once the page is idle; and ALL
    // (#315: its `Browse` chunk and its card names) with the board chunks of the cards it mounts on screen, which load
    // like any board since T4b took the widget registry off first load; and the TRENDING list (#742: `trendingLoad`),
    // read once the page has settled and gone idle, which on a slow runner can land inside this window
    // A deferred chunk brings its own static imports (shared chunks named after a module: `text`, `ops`, `posts`, …),
    // so those count too when dist/ is here to read them from
    const deferred = new RegExp(`^(sampleWorker|blurbs|CommandLayer|Palette|HelpSheet|Shell|fuzzy|describe|BoardSheet|Sheet|SkinList|useSwipeDown|home|halftone|mask|Browse|Category|Slot|useRowLimit|names|catalog|trendingLoad|${boardIds.join('|')})-`)
    const extraOf = (files: string[]) => {
      const allowed = staticClosure([...preload, ...files.filter(f => deferred.test(f))])
      return files.filter(f => !preload.has(f) && !deferred.test(f) && !allowed.has(f))
    }
    // the list holds finished requests only, and a deferred chunk's imports load beside it, so a small one (`sprites`)
    // can finish before the board chunk that imports it (#28). A stray file gets 3 s for its importer to land; a chunk
    // nothing deferred imports never does, and still fails
    let first = await jsFiles(), extra = extraOf(first)
    for (let i = 0; i < 10 && extra.length; i++) { await sleep(300); first = await jsFiles(); extra = extraOf(first) }
    check('first load fetches only the entry and its static imports', extra.length === 0, `${first.length} JS files${extra.length ? `; lazy: ${extra.join(', ')}` : ''}`)
    // ALL shows the category row only (#724): hovering a category tab prefetches the category page's chunk
    await js(`document.querySelector('.board-group-tabs [data-category="dashboards"]').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))`)
    await js(`document.querySelector('.board-group-tabs [data-category="dashboards"]').dispatchEvent(new PointerEvent('pointerenter'))`)
    await sleep(1500)
    const after = await jsFiles()
    check('hovering the DASHBOARDS tab prefetches the category page\'s chunk', after.some(f => f.startsWith('Category-')), after.filter(f => !first.includes(f)).join(', '))
    // deep links
    await cdp('Page.navigate', { url: `${base}light/` })
    check('/light/ opens the light board', await waitFor(`document.querySelector('.board-tabs .selected')?.textContent === 'LIGHT' && ${boardReady}`))
    // titles are search titles (`searchTitle`, src/site/meta.ts: `Light · Matrix`), the same in og:title and twitter:title
    const title = (id: string) => JSON.stringify(pageMeta(id).title), metaIs = (key: string, attr = 'property') => `document.querySelector('meta[${attr}="${key}"]')?.content`
    check('/light/ sets the title, og:title, twitter:title and og:image', await js(`document.title === ${title('light')} && ${metaIs('og:title')} === ${title('light')} && ${metaIs('twitter:title', 'name')} === ${title('light')} && !!${metaIs('og:image')}?.endsWith('/og/light.png')`), await js(`document.title + ' | ' + ${metaIs('og:image')}`))
    await cdp('Page.navigate', { url: `${base}?board=mosaic&worker=1` })
    await waitFor(boardReady)
    check('?board=mosaic moves the address bar to /mosaic/ and keeps other params', await js(`location.pathname === '/mosaic/' && location.search === '?worker=1'`), await js('location.href'))
    // the chip row lists the open category's boards (#724): CINEMA is in ART, and CI renders only its OG image
    await js(`document.querySelector('.board-group-tabs [data-category="art"]').click()`)
    await waitFor(`!!document.querySelector('.board-tabs [data-board="cinema"]')`)
    await js(`[...document.querySelectorAll('.board-tabs a')].find(b => b.textContent === 'CINEMA').click()`)
    check('picking a board updates path, title and og:image', await waitFor(`location.pathname === '/cinema/' && document.title === ${title('cinema')} && !!${metaIs('og:image')}?.endsWith('/og/cinema.png')`), await js(`location.pathname + ' | ' + document.title`))
    const og = await guardedFetch(`${base}og/cinema.png`)
    check('dist/og/cinema.png is served', og.ok && (og.headers.get('content-type') ?? '').includes('png'))
    const crawl = await (await guardedFetch(`${base}cinema/`)).text()
    check('crawler HTML for /cinema/ carries its meta', crawl.includes(`<title>${pageMeta('cinema').title}</title>`) && /<meta property="og:image" content="[^"]*\/og\/cinema\.png"/.test(crawl), /<title>[^<]*<\/title>/.exec(crawl)?.[0])
  }

  // the views other than EXPLORE (docs/UX-PLAN.md §4.1): the four MAKE modes and ABOUT, by their canonical query
  const items = only ?? [...boardIds, ...['make=tune', 'make=compose', 'make=code', 'make=draw', 'about'].map(t => `tab:${t}`)]
  for (const id of items.filter(i => !i.startsWith('tab:') && !['fps', 'chrome', 'first-load'].includes(i))) {
    logs = []
    await cdp('Page.navigate', { url: `${base}${id}/` })
    const ok = await waitFor(boardReady, 20000)
    await sleep(2500) // entrances + first frames
    check(`${id}: renders`, ok)
    await audit(id)
    if (logs.length) check(`${id}: no console errors`, false, logs.slice(0, 3).join(' | '))
    await shot(`board-${id}`)
  }
  const tabs = items.filter(i => i.startsWith('tab:')).map(i => i.slice(4))
  // MAKE is behind a release flag, off by default (src/site/flags.ts): with it off a MAKE URL opens the home board
  if (tabs.length) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{var k='dot480:flags',o=JSON.parse(localStorage.getItem(k)||'{}');if(!('make' in o))o.make=true;localStorage.setItem(k,JSON.stringify(o))}catch(e){}` })
  for (const tab of tabs) {
    logs = []
    await cdp('Page.navigate', { url: `${base}?${tab}` })
    // the view's chunk has loaded once the Suspense placeholder is gone and the asked-for view has content (with MAKE
    // off, a MAKE URL opens the home board, which must not count)
    const view = tab.startsWith('make') ? '.make-view' : '.about-view'
    check(`tab ${tab}: loads`, await waitFor(`!document.querySelector('.view-loading') && document.querySelector('#main > ${view}')?.getBoundingClientRect().height > 100`, 30000))
    await sleep(2500)
    await audit(`tab ${tab}`)
    if (logs.length) check(`tab ${tab}: no console errors`, false, logs.slice(0, 3).join(' | '))
    await shot(`view-${tab.replace('=', '-')}`)
  }
  if (!only || only.includes('fps')) await fpsRow()
} finally {
  ws.close(); proc.kill()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
}
if (!only || only.includes('chrome')) await phoneChrome()
done()
process.exit(0)

/** The P0 phone chrome checks (docs/POLISH-PLAN.md §2), in a Chrome of their own (scripts/lib/cdp.ts). */
async function phoneChrome() {
  /** Chrome targets under 44 px on a phone: links and buttons in a nav, header or footer (prose links are exempt). */
  const SMALL_CHROME = `(() => {
    const out = []
    for (const el of document.querySelectorAll(':is(nav, header, footer) :is(a[href], button)')) {
      const s = getComputedStyle(el), r = el.getBoundingClientRect()
      if (s.display === 'none' || s.visibility === 'hidden' || !r.width || !r.height || el.closest('.sr-only')) continue
      if (Math.min(r.width, r.height) < 43.5) out.push('"' + el.textContent.trim().slice(0, 16) + '" ' + Math.round(r.width) + '×' + Math.round(r.height))
    }
    return out
  })()`
  const p = await launch(W, H)
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: true })
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    const STATIC = (sel: string) => `!!document.querySelector('${sel}')`
    const pages = [
      { name: 'home', path: '', ready: `!!document.querySelector('.browse-grid canvas, .browse-grid svg')`, focus: true },
      { name: 'about', path: 'about/', ready: STATIC('.log-view'), focus: true },
      { name: 'widget', path: 'widget/timer/', ready: `!!document.querySelector('.wp-stage canvas, .wp-stage svg')`, focus: true, tabbar: true },
      { name: 'essay', path: 'blog/dot-matrix-essay/', ready: STATIC('.hero .dot-title'), focus: true, tap: true },
      { name: 'privacy', path: 'privacy', ready: STATIC('.legal > main'), focus: true, tap: true },
      { name: 'terms', path: 'terms', ready: STATIC('.legal > main'), tap: true },
    ]
    for (const pg of pages) {
      console.log(`
phone chrome: ${pg.name}`)
      await p.cdp('Page.navigate', { url: base + pg.path })
      if (!await p.waitFor(pg.ready, 20000)) { check(`ready:${pg.name}`, false); continue }
      await p.js('document.fonts.ready.then(() => 1)'); await sleep(1500)
      if (pg.tap) { const small = await p.js(SMALL_CHROME) as string[]; check(`tap44:${pg.name}`, !small.length, small.length ? `${small.length} under 44 px: ${small.slice(0, 8).join(' | ')}` : '') }
      if (pg.tabbar) check(`tabbar:${pg.name}`, await p.js(`(() => { const t = document.querySelector('.tabbar'); return !!t && t.getBoundingClientRect().height > 0 })()`) as boolean)
      if (pg.focus) {
        await p.js('window.scrollTo(0, 0)')
        const stops = await tabWalk(p, 80), under = stops.filter(s => s.under)
        check(`focus-clear:${pg.name}`, stops.length > 0 && !under.length, `${stops.length} stops${under.length ? `; ${under.length} under a bar: ${under.slice(0, 5).map(s => `#${s.n} ${s.label} (${s.under}, y ${s.top})`).join(' | ')}` : ''}`)
      }
      // #315: the bar has no BROWSE, and EXPLORE from a card's page opens ALL on `/`
      if (pg.tabbar) {
        const tabs = await p.js(`[...document.querySelectorAll('.tabbar :is(a, button)')].map(b => b.textContent.trim())`) as string[]
        await p.js(`[...document.querySelectorAll('.tabbar :is(a, button)')].find(b => b.textContent.trim() === 'EXPLORE')?.click()`)
        check(`tabbar-explore:${pg.name}`, !tabs.includes('BROWSE') && await p.waitFor(`location.pathname === '/' && !!document.querySelector('.browse-grid')`, 15000), `${tabs.join(' ')} → ${await p.js('location.pathname')}`)
      }
    }
  } finally {
    await p.close()
  }
}
