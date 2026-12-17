/**
 * The launch essay (P6-F, now the post `/blog/dot-matrix-essay/` of blog.html) in headless Chrome over CDP (Node's built-in WebSocket, no deps):
 * loads at 1280 and 375 px without console errors, figures mount only when scrolled near, every figure
 * draws and responds to its input, reduced motion shows stills, no horizontal overflow on phones, and the site bar's
 * section menu (#40) and THEME popover (#34, also on /privacy) work with a mouse and Escape at both widths. At 1440
 * (#405) the first Tab mounts every figure and Tab reaches each figure's controls, each with a name and a ring; under
 * reduced motion a focused control keeps its card still. The faster-ci post (#554, no flag) draws its CI figures in the
 * box they held while loading, narrow at 375. On the blog index (#692, `index`) the jump row links each group, and
 * each link lands its heading under the site bar at 1280 and 375. `ESSAY_ONLY=desktop|keys|phone|draft|index|reduced`
 * runs one part (`draft` is the faster-ci part; it kept the id it had while the post was a draft, the name probe-list.ts
 * runs it by).
 * Needs the dev server (`pnpm dev --port 5200`), then `npx tsx scripts/essay-browser.ts [baseUrl]`.
 * Screenshots go to `.snapshots/essay/`. Chrome path: $CHROME, else the usual install paths.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pageSocket, startChrome } from './lib/chrome'

const base = process.argv[2] ?? 'http://localhost:5200/'
const out = join('.snapshots', 'essay')
mkdirSync(out, { recursive: true })
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!chrome) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const { proc, port, profile } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=1280,900', 'about:blank'], 'dot-essay-')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const ws = new WebSocket(await pageSocket(port))
await new Promise(r => ws.addEventListener('open', r, { once: true }))
let seq = 0
const calls = new Map<number, (m: any) => void>(), logs: string[] = []
ws.addEventListener('message', e => {
  const m = JSON.parse(String(e.data))
  if (m.id && calls.has(m.id)) { calls.get(m.id)!(m); calls.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) logs.push(`console.${m.params.type}: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`)
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(`log: ${m.params.entry.text} ${m.params.entry.url ?? ''}`)
})
const cdp = (method: string, params: Record<string, unknown> = {}) => new Promise<any>(r => { const id = ++seq; calls.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expression: string) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
const shot = async (name: string) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64')) }
const waitFor = async (expr: string, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await js(expr).catch(() => false)) return true; await sleep(100) } return false }

/** Lit canvas pixels + SVG dots inside a figure, and a cheap signature (to tell frames apart). */
const SIG = `window.__sig = sel => { const f = document.querySelector(sel); if (!f) return { n: -1, sig: 0 }; let n = 0, sig = 0;
  for (const c of f.querySelectorAll('canvas')) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 8) if (d[i] + d[i+1] + d[i+2] > 60) { n++; sig = (sig * 31 + i + d[i] + d[i+2] * 7) % 1000003 } }
  for (const s of f.querySelectorAll('.dot-svg')) { const h = s.innerHTML; n += (h.match(/<path|<circle|<rect/g) || []).length; for (let i = 0; i < h.length; i += 5) sig = (sig * 31 + h.charCodeAt(i)) % 1000003 }
  return { n, sig } }`
const sig = (id: string) => js(`window.__sig('#fig-${id}')`) as Promise<{ n: number; sig: number }>
// the figure's caption carries `data-fig` too (its FIG legend, essay.css): count the figures only
const mounted = () => js(`[...document.querySelectorAll('figure[data-fig]')].filter(f => f.dataset.mounted === '1').map(f => f.dataset.fig)`) as Promise<string[]>
const figIds = () => js(`[...document.querySelectorAll('figure[data-fig]')].map(f => f.dataset.fig)`) as Promise<string[]>
/** Scroll a figure to the middle of the viewport, wait for its chunk and its first frame. */
const reach = async (id: string) => {
  await js(`document.querySelector('#fig-${id}').scrollIntoView({ block: 'center' })`)
  const ok = await waitFor(`document.querySelector('#fig-${id}').dataset.mounted === '1' && !!document.querySelector('#fig-${id} canvas, #fig-${id} .dot-svg')`, 15000)
  await sleep(900)
  return ok
}
const centre = (sel: string) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height] })()`) as Promise<[number, number, number, number]>
const mouse = (type: string, x: number, y: number, buttons = 0) => cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 })
const click = async (sel: string) => { const [x, y] = await centre(sel); await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, 1); await mouse('mouseReleased', x, y) }
const key = async (key: string, code: number) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code }) }
const drag = async (sel: string, path: [number, number][]) => {
  const [cx, cy, w, h] = await centre(sel), at = ([u, v]: [number, number]): [number, number] => [cx + (u - .5) * w, cy + (v - .5) * h]
  const [x0, y0] = at(path[0])
  await mouse('mouseMoved', x0, y0); await mouse('mousePressed', x0, y0, 1)
  for (const p of path.slice(1)) { const [x, y] = at(p); await mouse('mouseMoved', x, y, 1); await sleep(40) }
  const [x1, y1] = at(path[path.length - 1]); await mouse('mouseReleased', x1, y1)
}
const setRange = (sel: string, v: number) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${v}); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
const clickText = (scope: string, label: string) => js(`[...document.querySelectorAll(${JSON.stringify(`${scope} button`)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`)
const changed = async (id: string, act: () => Promise<unknown>, wait = 700) => {
  const a = await sig(id); await act(); await sleep(wait); const b = await sig(id)
  return { ok: b.n > 0 && b.sig !== a.sig, detail: `${a.n}→${b.n} lit` }
}

async function open(width: number, height: number, mobile: boolean, reduced = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile })
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] })
  logs.length = 0
  await cdp('Page.navigate', { url: `${base}blog/dot-matrix-essay/${process.env.ESSAY_QUERY ?? ''}` })
  const ok = await waitFor(`!!document.querySelector('.hero .dot-title') && document.readyState === 'complete'`, 30000)
  await js(SIG)
  await sleep(1500)
  return ok
}

/**
 * The site bar's section menu (#40), with real input: a click on the indicator opens the contents (a popover; a sheet
 * on a phone), Escape closes it with focus back on the indicator, and a pick lands on its section under the bar, moves
 * focus to its heading and sets the address. Ends back at the top of the page.
 */
async function sectionMenu(): Promise<{ ok: boolean; detail: string }> {
  if (!await js(`!!document.querySelector('.site-bar .site-bar-sec')`)) return { ok: false, detail: 'no section indicator in the bar' }
  const isOpen = () => js(`document.querySelector('.bar-contents').matches(':popover-open')`) as Promise<boolean>
  await click('.site-bar-sec'); await sleep(400)
  const opened = await isOpen(), links = await js(`document.querySelectorAll('.bar-contents nav a').length`) as number
  await js(`document.querySelector('.bar-contents nav a').focus()`)
  await key('Escape', 27); await sleep(300)
  const closed = !await isOpen(), back = await js(`document.activeElement === document.querySelector('.site-bar-sec')`) as boolean
  await click('.site-bar-sec'); await sleep(400)
  await click('.bar-contents nav li:nth-child(3) a'); await sleep(1500)
  const [hash, top, bar, focus, label] = await js(`[location.hash, Math.round(document.getElementById('quantize').getBoundingClientRect().top), Math.round(document.querySelector('.site-bar').getBoundingClientRect().bottom), document.activeElement?.id, document.querySelector('.site-bar-sec-text').textContent]`) as [string, number, number, string, string]
  await js(`window.scrollTo({ top: 0, behavior: 'instant' })`); await sleep(400)
  const ok = opened && links === 14 && closed && back && !await isOpen() && hash === '#quantize' && top >= bar - 1 && top < 240 && focus === 'quantize-h' && label.startsWith('03 / 14')
  return { ok, detail: `open ${opened}, ${links} links, Escape closes ${closed}, focus back ${back}; pick: ${hash}, top ${top} under a bar ending at ${bar}, focus #${focus}, "${label}"` }
}

/**
 * THEME pressed while a post still shows its built top (#803): on a slow line React comes a second after the hero. The
 * popover must be open after the swap, with its controls in it and focus on the current scheme; on a phone it is a
 * sheet like any other, so Back closes it and stays on the page.
 */
async function earlyTheme(phone: boolean): Promise<{ ok: boolean; detail: string }> {
  const isOpen = () => js(`document.getElementById('bar-theme').matches(':popover-open')`) as Promise<boolean>
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 100_000, uploadThroughput: 100_000 })
  try {
    await cdp('Page.navigate', { url: `${base}blog/faster-ci/?early` })
    const built = await waitFor(`location.search === '?early' && !!document.querySelector('.post-top .site-bar-theme') && performance.getEntriesByType('paint').length > 0`, 20000)
    await click('.site-bar-theme')
    const early = await js(`!!document.querySelector('.post-top') && !!document.querySelector('.post-top .bar-theme:popover-open')`) as boolean
    const loaded = await waitFor(`!document.querySelector('.post-top') && !!document.querySelector('#bar-theme [role=radiogroup]')`, 20000)
    await sleep(400)
    const open = await isOpen(), focus = await js(`!!document.activeElement.closest('#bar-theme') && document.activeElement.getAttribute('aria-checked') === 'true'`) as boolean
    if (phone) await js(`history.back()`); else await key('Escape', 27)
    await sleep(500)
    const closed = !await isOpen(), here = await js(`location.pathname === '/blog/faster-ci/'`) as boolean
    return { ok: built && early && loaded && open && focus && closed && here, detail: `pressed on the built bar ${early}, controls in ${loaded}, open ${open}, focus on the scheme ${focus}, closed after ${closed}, same page ${here}` }
  } finally {
    await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await cdp('Network.setCacheDisabled', { cacheDisabled: false })
  }
}

/**
 * The site bar's THEME popover (#34), with real input: its controls load only once it is wanted, a click opens it with
 * focus on the current scheme, a scheme pick switches the page and is stored where the app reads it (`dot480:theme`)
 * with the popover still open, and Escape (on a phone: the sheet's close button) closes it with focus back on the
 * button. On a phone it is a bottom sheet. The stored pick is cleared after, so the next page load is back on the system.
 */
async function themeMenu(phone = false): Promise<{ ok: boolean; detail: string }> {
  if (!await js(`!!document.querySelector('.site-bar .site-bar-theme')`)) return { ok: false, detail: 'no THEME button in the bar' }
  const isOpen = () => js(`document.getElementById('bar-theme').matches(':popover-open')`) as Promise<boolean>
  const lazy = !await js(`!!document.querySelector('#bar-theme [role=radiogroup]')`)
  await click('.site-bar-theme')
  const loaded = await waitFor(`!!document.querySelector('#bar-theme [role=radiogroup]')`)
  await sleep(300)
  const opened = await isOpen(), focusIn = await js(`document.activeElement?.getAttribute('aria-checked') === 'true' && !!document.activeElement.closest('#bar-theme')`) as boolean
  const [l, t, r, b] = await js(`(() => { const r = document.getElementById('bar-theme').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round) })()`) as number[]
  const [w, h] = await js(`[innerWidth, innerHeight]`) as number[]
  const placed = phone ? l <= 0 && r >= w && Math.abs(b - h) <= 2 : t > 0 && r <= w && l >= 0
  const want = await js(`document.documentElement.dataset.scheme`) === 'light' ? 'dark' : 'light'
  await click(`#bar-theme [role=radio]:nth-child(${want === 'light' ? 2 : 3})`); await sleep(1200)
  const [scheme, stored, still] = await js(`[document.documentElement.dataset.scheme, JSON.parse(localStorage.getItem('dot480:theme') || '{}').scheme, document.getElementById('bar-theme').matches(':popover-open')]`) as [string, string, boolean]
  if (phone) await click('#bar-theme .bar-contents-close'); else await key('Escape', 27)
  await sleep(300)
  const closed = !await isOpen(), back = await js(`document.activeElement === document.querySelector('.site-bar-theme')`) as boolean
  await js(`localStorage.removeItem('dot480:theme')`)
  const ok = lazy && loaded && opened && focusIn && placed && scheme === want && stored === want && still && closed && back
  return { ok, detail: `lazy ${lazy}, loaded ${loaded}, open ${opened}, focus on the scheme ${focusIn}, box ${l},${t}–${r},${b} in ${w}×${h}; pick ${want}: page ${scheme}, stored ${stored}, still open ${still}; closes ${closed}, focus back ${back}` }
}

/** The focused element's role and name in Chrome's accessibility tree (as in scripts/site/a11y-keys.ts). */
async function axName(): Promise<string> {
  const r = await cdp('Runtime.evaluate', { expression: 'document.activeElement' })
  const t = await cdp('Accessibility.getPartialAXTree', { objectId: r.result?.result?.objectId, fetchRelatives: false })
  const n = t.result?.nodes?.find((x: { ignored?: boolean }) => !x.ignored) ?? t.result?.nodes?.[0]
  return String(n?.name?.value ?? '').trim()
}
/**
 * #405, keyboard reach: the first Tab mounts every figure, then Tab walks the page. Every figure with a control gets
 * a stop, and each stop in a figure has a name, sits on screen and shows a ring (a card's own controls draw theirs
 * in dots, so only their name is judged).
 */
async function figureKeys(): Promise<{ ok: boolean; detail: string }> {
  await js(`(() => { document.activeElement?.blur?.(); window.scrollTo({ top: 0, behavior: 'instant' }); window.__seen = new WeakSet(); return 1 })()`)
  await key('Tab', 9)
  const all = await waitFor(`[...document.querySelectorAll('figure[data-fig]')].every(f => f.dataset.mounted === '1') && !document.querySelector('.fig-wait')`, 20000)
  await sleep(1500)
  const want = await js(`[...document.querySelectorAll('figure[data-fig]')].filter(f => f.querySelector('a[href], button, input, textarea, select, [tabindex="0"]')).map(f => f.dataset.fig)`) as string[]
  const reached = new Set<string>(), bad: string[] = []
  let n = 0
  for (; n < 400; n++) {
    const s = await js(`(async () => {
      const a = document.activeElement
      if (!a || a === document.body) return null
      if (window.__seen.has(a)) return 'wrap'
      window.__seen.add(a)
      const fig = a.closest('figure[data-fig]')
      if (!fig) return { fig: '' }
      for (let i = 0, y = -1, still = 0; i < 60 && still < 3; i++) { await new Promise(r => requestAnimationFrame(r)); still = scrollY === y ? still + 1 : 0; y = scrollY }
      const r = a.getBoundingClientRect(), card = !!a.closest('.dot-card, .dot-a11y-group')
      const drawn = s => (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== '')
      return { fig: fig.dataset.fig, card, label: a.tagName.toLowerCase() + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : ''),
        ring: card || (a.matches(':focus-visible') && [null, '::before', '::after'].some(pe => drawn(getComputedStyle(a, pe)))),
        on: card || (r.width >= 4 && r.height >= 4 && r.bottom > 0 && r.top < innerHeight) }
    })()`) as null | 'wrap' | { fig: string; card?: boolean; label?: string; ring?: boolean; on?: boolean }
    if (s === 'wrap') break
    if (s?.fig) {
      reached.add(s.fig)
      const name = await axName()
      const why = [!s.ring && 'no ring', !s.on && 'off screen', !name && 'no name'].filter(Boolean).join(', ')
      if (why) bad.push(`${s.fig} ${s.label}: ${why}`)
    }
    await key('Tab', 9)
  }
  const missed = want.filter(f => !reached.has(f))
  return { ok: all && want.length > 5 && !missed.length && !bad.length, detail: `all mounted ${all}, ${n} stops, ${reached.size}/${want.length} figures reached${missed.length ? `, missed ${missed.join(' ')}` : ''}${bad.length ? `; ${bad.slice(0, 6).join(' | ')}` : ''}` }
}

try {
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Accessibility.enable')
  // MAKE is behind a release flag that is off by default (src/site/flags.ts); the IR figure's MAKE link shows with it,
  // so seed it the way scripts/lib/cdp.ts `launch()` does
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{var k='dot480:flags',o=JSON.parse(localStorage.getItem(k)||'{}');if(!('make' in o))o.make=true;localStorage.setItem(k,JSON.stringify(o))}catch(e){}` })

  const only = process.env.ESSAY_ONLY ? new Set(process.env.ESSAY_ONLY.split(',').map(s => s.trim()).filter(Boolean)) : undefined
  const runs = (k: string) => !only || only.has(k)
  const ids = ['resolution', 'pipeline', 'quantize', 'lattice', 'accent', 'masks', 'departures', 'instrument', 'light', 'sim', 'flicker', 'mirror', 'ir', 'surfaces', 'agents']
  if (runs('desktop')) {
  // ── desktop, 1280 ─────────────────────────────────────────────────────────
  const opened = await open(1280, 900, false)
  check('1280: essay.html loads and the dot title draws', opened && await js(`!!document.querySelector('.hero canvas, .hero .dot-svg')`))
  await shot('1280-00-hero')
  const menu = await sectionMenu()
  check('1280: the site bar section menu opens, closes on Escape with focus back, and a pick lands on its section', menu.ok, menu.detail)
  const all = await figIds(), first = await mounted()
  check('1280: figures lazy-mount (only those near the first view are mounted at load)', first.length < all.length / 3 && all.join() === ids.join(), `${first.length}/${all.length} mounted at load: ${first.join(', ')}`)
  const transfer = await js(`performance.getEntriesByType('resource').filter(e => e.initiatorType === 'script' || e.name.endsWith('.js') || e.name.includes('.ts') || e.name.includes('.tsx')).length`)
  console.log(`  (dev server: ${transfer} module requests before scrolling)`)

  const act: Record<string, () => Promise<{ ok: boolean; detail: string }>> = {
    resolution: () => changed('resolution', () => setRange('#fig-resolution input[name=dots]', 12)),
    pipeline: () => changed('pipeline', () => drag('#fig-pipeline .stage--drag', [[.3, .3], [.5, .5], [.75, .7]])),
    quantize: () => changed('quantize', () => setRange('#fig-quantize input[name=steps]', 2)),
    lattice: () => changed('lattice', () => clickText('#fig-lattice', 'Lattice')),
    accent: async () => {
      // the slider card's dot colours (every fill in its SVG: the markers' outlines, or a portable SVG's groups): the
      // switch must bring in a hue the board had not got, and it must be blue (or the signal red on a blue accent: the
      // figure's caption says which)
      const sliderFills = () => js(`[...new Set([...document.querySelectorAll('#fig-accent .dot-card[data-card="ui-slider"] svg [fill]:not([fill="none"])')].map(e => e.getAttribute('fill').toLowerCase()))]`) as Promise<string[]>
      const before = await sliderFills()
      await clickText('#fig-accent', 'Add a second accent'); await sleep(700)
      const after = await sliderFills(), added = after.filter(f => !before.includes(f))
      const rgb = (h: string) => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16))
      const blueOf = (h: string) => /^#[0-9a-f]{6}$/.test(h) && (([r, , b]) => b > r + 60)(rgb(h)), redOf = (h: string) => /^#[0-9a-f]{6}$/.test(h) && (([r, , b]) => r > b + 60)(rgb(h))
      // FigAccent: the second hue is blue, or the signal red when the page's accent is blue already (cyan, cobalt, vite)
      const accent = await js('document.documentElement.dataset.accent') as string, blueAccent = ['cyan', 'cobalt', 'vite'].includes(accent)
      const second = blueAccent ? added.some(redOf) && before.some(blueOf) : added.some(blueOf)
      return { ok: second, detail: `accent ${accent}: ${before.join('/')} → ${after.join('/')}` }
    },
    masks: () => changed('masks', () => clickText('#fig-masks', 'radial'), 350),
    // animating = the figure keeps drawing (canvas draw calls, worker bitmaps included); pixel signatures can sit
    // still for a second here (the station clock rests at 12)
    departures: async () => {
      await js(`(() => { window.__paint = 0; const p = CanvasRenderingContext2D.prototype; if (!p.__painted) { for (const m of ['clearRect', 'drawImage']) { const o = p[m]; p[m] = function (...a) { if (this.canvas.closest('#fig-departures')) window.__paint++; return o.apply(this, a) } } p.__painted = 1 } })()`)
      const a = await sig('departures'); await sleep(2000); const paints = await js('window.__paint') as number
      return { ok: a.n > 500 && paints >= 6, detail: `${a.n} lit, ${paints} draws in 2 s` }
    },
    instrument: () => changed('instrument', () => drag('#fig-instrument .dot-card:first-child .dot-a11y-root', [[.5, .2], [.8, .3], [.85, .55], [.7, .8]])),
    light: () => changed('light', async () => { const [cx, cy, w] = await centre('#fig-light .dot-card:last-child .dot-a11y-root'); await mouse('mouseMoved', cx - w * .3, cy - w * .2); await sleep(200); await mouse('mouseMoved', cx + w * .25, cy + w * .1) }),
    sim: async () => { const a = await sig('sim'); await sleep(1200); const b = await sig('sim'); return { ok: a.n > 500 && a.sig !== b.sig, detail: `${a.n} lit, animating` } },
    flicker: async () => {
      const r = await changed('flicker', () => setRange('#fig-flicker input[name=noise]', .12), 1200)
      return r
    },
    mirror: () => changed('mirror', () => clickText('#fig-mirror', 'Scratch it'), 300),
    ir: async () => {
      const typed = await changed('ir', () => js(`(() => { const a = document.querySelector('#fig-ir textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(a, 'let d = length(u - .5, v - .5); smoothstep(.45, .1, d) * (.5 + .5 * sin(d * 40 - t * 4))'); a.dispatchEvent(new Event('input', { bubbles: true })) })()`), 900)
      await js(`(() => { const a = document.querySelector('#fig-ir textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(a, 'sin(u * '); a.dispatchEvent(new Event('input', { bubbles: true })) })()`)
      await sleep(300)
      const err = await js(`document.querySelector('#fig-ir .ir-status').textContent`) as string, still = await sig('ir')
      const href = await js(`document.querySelector('#fig-ir a.ctl-link').getAttribute('href')`) as string
      return { ok: typed.ok && /^ERROR/.test(err) && still.n > 0 && /make=code&p=/.test(href), detail: `${typed.detail}; "${err.slice(0, 40)}"; link ${href.slice(0, 40)}…` }
    },
    surfaces: async () => { const a = await sig('surfaces'); await sleep(1500); const b = await sig('surfaces'); return { ok: a.n > 500 && a.sig !== b.sig, detail: `${a.n} lit, animating` } },
    agents: () => changed('agents', () => clickText('#fig-agents', 'Awaiting'), 900),
  }
  for (const id of ids) {
    const ok = await reach(id)
    const first = await sig(id)
    check(`1280: ${id} mounts on scroll and draws`, ok && first.n > 0, `${first.n} lit`)
    if (act[id]) { const r = await act[id](); check(`1280: ${id} responds to input`, r.ok, r.detail) }
    await sleep(300)
    await shot(`1280-${String(ids.indexOf(id) + 1).padStart(2, '0')}-${id}`)
  }
  const theme = await themeMenu()
  check('1280: the site bar THEME popover loads on use, switches and stores the scheme, and closes on Escape with focus back', theme.ok, theme.detail)
  check('1280: no console errors or exceptions', logs.length === 0, logs.slice(0, 5).join(' | '))
  // the legal pages: a static bar whose THEME popover gets the same controls from a small loader (src/legal/bar-theme.ts)
  logs.length = 0
  await cdp('Page.navigate', { url: `${base}privacy` })
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('.site-bar-theme')`, 20000); await sleep(500)
  const legal = await themeMenu()
  check('1280: /privacy, the THEME popover loads on use, switches and stores the scheme, and closes on Escape with focus back', legal.ok, legal.detail)
  check('1280: /privacy, no console errors or exceptions', logs.length === 0, logs.slice(0, 5).join(' | '))
  }
  if (runs('keys')) {
  // ── keyboard, 1440: a fresh load, figures reached with Tab before any scroll (#405) ─────
  await open(1440, 900, false)
  const before = (await mounted()).length, keys = await figureKeys()
  check('1440: the first Tab mounts every figure, and Tab reaches each figure control with a name and a ring', before < (await figIds()).length / 3 && keys.ok, `${before} mounted before; ${keys.detail}`)
  // a figure control with its ring, for the PR: the lattice figure's second choice, after a key press (focus-visible)
  await js(`(() => { const b = document.querySelector('#fig-lattice .ctl-buttons button:last-child'); b.closest('figure').scrollIntoView({ block: 'center', behavior: 'instant' }); b.focus({ preventScroll: true, focusVisible: true }); return 1 })()`)
  await key('Shift', 16); await sleep(600)
  await shot('1440-keys-lattice')
  check('1440 keys: no console errors or exceptions', logs.length === 0, logs.slice(0, 5).join(' | '))
  }
  if (runs('phone')) {

  // ── phone, 375 ────────────────────────────────────────────────────────────
  await open(375, 812, true)
  await shot('375-00-hero')
  const sheet = await sectionMenu()
  check('375: the section sheet opens, closes on Escape with focus back, and a pick lands on its section', sheet.ok, sheet.detail)
  const themeSheet = await themeMenu(true)
  check('375: the THEME sheet loads on use, sits at the bottom edge to edge, switches the scheme, and its close button closes it with focus back', themeSheet.ok, themeSheet.detail)
  for (const id of ids) {
    const ok = await reach(id), s = await sig(id)
    if (!ok || s.n <= 0) check(`375: ${id} mounts and draws`, false, `${s.n} lit`)
    if (['pipeline', 'accent', 'surfaces', 'ir', 'agents', 'flicker'].includes(id)) await shot(`375-${id}`)
  }
  check('375: every figure mounts and draws', true)
  const overflow = await js(`document.documentElement.scrollWidth - window.innerWidth`)
  check('375: no horizontal overflow', overflow <= 0, `${overflow}px`)
  check('375: no console errors or exceptions', logs.length === 0, logs.slice(0, 5).join(' | '))
  }
  if (runs('draft')) {
  // ── the faster-ci post (#554), published with no flag: each CI figure holds its final box while it loads (nothing
  // moves when it draws), and on a phone it draws the narrow layout (126 cells, src/blog/ci-shapes.ts) ──────
  const rows: Record<string, number> = { 'ci-before-after': 141, 'probe-shards': 68, 'ci-timeline': 178 }
  for (const [w, mobile, cols] of [[375, true, 126], [1280, false, 224]] as const) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 812, deviceScaleFactor: mobile ? 2 : 1, mobile })
    logs.length = 0
    await cdp('Page.navigate', { url: `${base}blog/faster-ci/` })
    const opened = await waitFor(`document.readyState === 'complete' && !!document.querySelector('#fig-ci-timeline .ci-stage')`, 30000)
    await js(`document.fonts.ready.then(() => 1)`); await js(SIG)
    const bad: string[] = []
    for (const id of Object.keys(rows)) {
      const body = `document.querySelector('#fig-${id} .fig-body').getBoundingClientRect().height`
      const early = await js(`document.querySelector('#fig-${id}').dataset.mounted === '1' ? null : ${body}`) as number | null
      const ok = await reach(id), late = await js(body) as number, s = await sig(id)
      const [cw, ch] = await js(`(() => { const r = document.querySelector('#fig-${id} canvas, #fig-${id} .dot-svg').getBoundingClientRect(); return [r.width, r.height] })()`) as [number, number]
      const drawnCols = Math.round(rows[id] * cw / ch)
      if (!ok || s.n <= 0) bad.push(`${id} did not draw`)
      if (early !== null && Math.abs(early - late) > 1) bad.push(`${id} moved ${early.toFixed(1)} → ${late.toFixed(1)} px`)
      if (Math.abs(drawnCols - cols) > 2) bad.push(`${id} drew ${drawnCols} cells across, want ${cols}`)
    }
    check(`${w}: the faster-ci post opens with no flag set, and its CI figures draw ${cols} cells across in the box they held while loading`, opened && !bad.length, bad.join('; '))
    if (mobile) await shot('375-faster-ci')
    const press = await earlyTheme(mobile)
    check(`${w}: THEME pressed on the built bar, before React is in, stays open with its controls once React takes over${mobile ? ', and Back closes the sheet' : ''} (#803)`, press.ok, press.detail)
    check(`${w}: faster-ci, no console errors or exceptions`, logs.length === 0, logs.slice(0, 5).join(' | '))
  }
  }
  if (runs('index')) {
  // ── the blog index (#692): the jump row under the lede links each group, and a click on each lands its heading in
  // view just under the site bar, at 1280 and on a phone; ABOUT's /blog/#guides opens on the guides ──────
  for (const [w, h, mobile] of [[1280, 900, false], [375, 812, true]] as const) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile })
    logs.length = 0
    await cdp('Page.navigate', { url: `${base}blog/` })
    const opened = await waitFor(`document.readyState === 'complete' && !!document.querySelector('.post-jump a') && !!document.querySelector('.post-group .post-tile')`, 30000)
    await js(`document.fonts.ready.then(() => 1)`); await sleep(500)
    const row = await js(`[...document.querySelectorAll('.post-jump a')].map(a => a.getAttribute('href') + ':' + a.textContent)`) as string[]
    const want = ['#essay:ESSAY', '#tutorials:TUTORIALS', '#notes:NOTES', '#guides:GUIDES']
    await shot(`${w}-blog-index`)
    const overflow = await js(`document.documentElement.scrollWidth - window.innerWidth`) as number
    const rowLines = await js(`(() => { const t = [...document.querySelectorAll('.post-jump li')].map(li => Math.round(li.getBoundingClientRect().top)); return new Set(t).size })()`) as number
    check(`${w}: the blog index has the jump row ${want.join(' ')} under the lede, on ${rowLines} line${rowLines === 1 ? '' : 's'}, with no sideways scroll`,
      opened && row.join() === want.join() && overflow <= 0 && rowLines <= 2, `${row.join(' ')}; overflow ${overflow}px`)
    const bad: string[] = []
    for (const id of ['essay', 'tutorials', 'notes', 'guides']) {
      // from the top of the page, with the row in view (on a phone the hero can push it under the fold)
      await js(`window.scrollTo({ top: 0, behavior: 'instant' }); document.querySelector('.post-jump').scrollIntoView({ block: 'nearest', behavior: 'instant' }); 1`); await sleep(300)
      await click(`.post-jump a[href="#${id}"]`)
      // smooth scroll (essay.css): let it settle
      let last = -1
      for (let i = 0; i < 30; i++) { await sleep(100); const y = await js('Math.round(scrollY)') as number; if (y === last) break; last = y }
      await sleep(200)
      const [hash, top, bar, vh] = await js(`[location.hash, Math.round(document.getElementById('${id}-h').getBoundingClientRect().top), Math.round(Math.max(0, document.querySelector('.site-bar').getBoundingClientRect().bottom)), innerHeight]`) as [string, number, number, number]
      if (hash !== `#${id}` || top < bar - 1 || top > Math.min(vh / 2, bar + 120)) bad.push(`${id}: hash ${hash}, heading top ${top}, bar ends ${bar}`)
      if (mobile && id === 'guides') await shot('375-blog-guides')
    }
    check(`${w}: each jump link scrolls its group heading into view just under the site bar`, !bad.length, bad.join('; '))
    // a fresh load (the same URL with a new hash would only scroll the page already open)
    await cdp('Page.navigate', { url: 'about:blank' }); await sleep(300)
    await cdp('Page.navigate', { url: `${base}blog/#guides` })
    await waitFor(`document.readyState === 'complete' && !!document.querySelector('#guides .post-tile')`, 30000); await sleep(1500)
    const [gTop, gBar] = await js(`[Math.round(document.getElementById('guides-h').getBoundingClientRect().top), Math.round(Math.max(0, document.querySelector('.site-bar').getBoundingClientRect().bottom))]`) as [number, number]
    check(`${w}: /blog/#guides (ABOUT's link) opens with the GUIDES heading in view under the site bar`, gTop >= gBar - 1 && gTop < h / 2, `top ${gTop}, bar ends ${gBar}`)
    check(`${w}: blog index, no console errors or exceptions`, logs.length === 0, logs.slice(0, 5).join(' | '))
  }
  }
  if (runs('reduced')) {

  // ── reduced motion: figures show stills ───────────────────────────────────
  await open(1280, 900, false, true)
  const stills: string[] = []
  check('reduced motion: the page sees prefers-reduced-motion', await js(`matchMedia('(prefers-reduced-motion: reduce)').matches`))
  // surfaces is left out on purpose: its clock source re-samples it once a second (a ticking still)
  for (const id of ['departures', 'sim', 'flicker', 'light']) {
    await reach(id)
    // a focused control must not wake a card either (#405)
    await js(`document.querySelector('#fig-${id} :is(.dot-a11y-ctl, input, button, textarea, [tabindex="0"])')?.focus(); 1`)
    // let every card settle its first frame, then count draws for 3 s: a live 12 fps card would draw ~36 times,
    // a still at most a re-draw or two (backing-store re-measure). Pixel signatures are not used here: headless
    // canvas readback of an unchanged card is not always bit-stable.
    await sleep(2000)
    await js(`(() => { window.__draws = 0; const p = CanvasRenderingContext2D.prototype; if (!p.__counted) { const o = p.clearRect; p.clearRect = function (...a) { window.__draws++; return o.apply(this, a) }; p.__counted = 1 } })()`)
    const a = await sig(id); await sleep(3000)
    const draws = await js('window.__draws') as number, cards = await js(`document.querySelectorAll('#fig-${id} canvas').length`) as number
    if (!(a.n > 0 && draws <= cards * 3)) stills.push(`${id}: ${a.n} lit, ${draws} draws over ${cards} canvases in 3 s`)
  }
  check('reduced motion: animated figures draw a still frame, with a control focused', stills.length === 0, stills.join('; '))
  await shot('1280-reduced-sim')
  check('reduced motion: no console errors', logs.length === 0, logs.slice(0, 5).join(' | '))
  }
} catch (e) {
  check('run', false, String(e))
} finally {
  ws.close(); proc.kill()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* locked */ }
}
console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
