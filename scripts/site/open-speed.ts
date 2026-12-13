/**
 * Opening things without waiting on board chunks (#683, #693), in headless Chrome over CDP (scripts/lib/cdp.ts):
 *  - the palette opens with every card listed and fetches no board chunk;
 *  - a card opened from a filtered, scrolled ALL (`/?tag=clock`) says ALL on its back pill, and both the pill and
 *    browser Back bring back ALL with its filter and scroll, on desktop (1440) and phone (390);
 *  - ALL, a card, NEXT, then the back pill: still back on ALL.
 * It also logs how long each top-bar panel and a card open take, from the click to the first frame after the panel is
 * in the page, cold and warm. Numbers only, no limits: they say what a real browser does.
 *
 *   pnpm exec tsx scripts/site/open-speed.ts [baseUrl]
 * Needs the built site behind <baseUrl> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'
import { boardIds } from '../../src/widgets/manifest'

const base = (process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const { assert, done } = checker('open-speed')

if (!findChrome()) { console.log('open-speed: no Chrome found (set $CHROME): skipped'); process.exit(0) }

/** The card page's back pill (the first link in its top bar) and its NEXT. */
const BACK = `document.querySelector('.wp-top a.pill-btn')`
const NEXT = `document.querySelector('.wp-step a.pill-btn[aria-label^="Next card"]')`
const ON_CARD = `!!${BACK} && !!document.querySelector('.wp-stage canvas, .wp-stage svg')`
const ON_ALL = `location.pathname === '/' && /tag=clock/.test(location.search) && !!document.querySelector('.browse-count')`
/** A board's chunk: vite names it after the board's module (`<board>-<hash>.js`); boards kept in a folder are missed. */
const BOARD_CHUNK = new RegExp(`/assets/(${boardIds.join('|')})-[\\w-]+\\.js`)

/** Browser Back via CDP navigation history (as scripts/site/nav.ts does). */
async function goBack(p: Page) {
  const h = await p.cdp('Page.getNavigationHistory')
  const prev = h.result.entries[(h.result.currentIndex as number) - 1]
  if (prev) await p.cdp('Page.navigateToHistoryEntry', { entryId: prev.id })
}

/** Filtered ALL, scrolled; returns the scroll it was left at. */
async function openAll(p: Page, label: string) {
  await p.cdp('Page.navigate', { url: `${base}?tag=clock` })
  assert(`${label}: /?tag=clock loads ALL`, await p.waitFor(`${ON_ALL} && document.querySelectorAll('.browse-item .dot-card-row-open').length >= 4`, 30000))
  await sleep(400)
  const y = await p.js<number>(`(() => {
    const max = Math.max(0, document.documentElement.scrollHeight - innerHeight)
    scrollTo({ top: Math.min(480, Math.round(max * 0.6)), behavior: 'instant' })
    return Math.round(scrollY)
  })()`)
  await sleep(250)
  return y
}
const openThird = (p: Page) => p.js(`document.querySelectorAll('.browse-item .dot-card-row-open')[2].click(), 1`)

/** Back on ALL with its filter, the ALL chip current (desktop) and the scroll it was left at. */
async function backOnAll(p: Page, what: string, wantY: number, phone: boolean) {
  const ok = await p.waitFor(ON_ALL, 10000)
  await sleep(300)
  const at = await p.js<{ search: string; chip: string | null; y: number }>(`({
    search: location.search, y: Math.round(scrollY),
    chip: document.querySelector('.board-group-tabs [data-board="all"]')?.getAttribute('aria-current') ?? null,
  })`)
  assert(what, ok && (phone || at.chip === 'page') && (wantY < 40 || Math.abs(at.y - wantY) <= 80), `wantY=${wantY} got=${JSON.stringify(at)}`)
}

async function checkBackToAll(p: Page, label: string, phone: boolean) {
  const wantY = await openAll(p, label)
  await openThird(p)
  const opened = await p.waitFor(ON_CARD, 15000)
  const pill = await p.js<string>(`${BACK}?.textContent?.trim() ?? ''`)
  assert(`${label}: a card opened from ALL says ALL on its back pill`, opened && /^ALL$/i.test(pill), `label="${pill}"`)
  await p.js(`${BACK}.click(), 1`)
  await backOnAll(p, `${label}: the back pill brings back ALL, its filter and scroll`, wantY, phone)

  await openThird(p)
  assert(`${label}: the card opens again`, await p.waitFor(ON_CARD, 10000))
  await sleep(200)
  await goBack(p)
  await backOnAll(p, `${label}: browser Back brings back ALL, its filter and scroll`, wantY, phone)
}

/**
 * Click → first frame with the panel in the page, in ms: the clock starts in a capture `click` listener, and stops at
 * the first rAF after `ready` turns true (a MutationObserver watches). A real press and release over CDP. -1: no panel.
 */
async function timeOpen(p: Page, btn: string, ready: string): Promise<number> {
  const at = await p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${JSON.stringify(btn)}); if (!el) return null
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!at) return -1
  await p.js(`(() => {
    const s = window.__open = { t0: 0, ms: -1 }, ready = () => Boolean(${ready})
    const mo = new MutationObserver(() => { if (s.t0 && ready()) { mo.disconnect(); requestAnimationFrame(() => { s.ms = +(performance.now() - s.t0).toFixed(1) }) } })
    addEventListener('click', () => { s.t0 = performance.now(); mo.observe(document.body, { childList: true, subtree: true, attributes: true }) }, { capture: true, once: true })
    return 1
  })()`)
  await p.mouse('mousePressed', at.x, at.y, 1)
  await p.mouse('mouseReleased', at.x, at.y, 0)
  await p.waitFor('window.__open.ms >= 0', 5000)
  const ms = await p.js<number>('window.__open.ms')
  await p.key('Escape', 'Escape', 27)
  await sleep(200)
  return ms
}

const p = await launch(1440, 900, { mouse: true })
try {
  // 1) the palette lists every card from the static catalog: no board chunk loads to open it (#683)
  await p.cdp('Network.enable')
  const urls: string[] = []
  p.on('Network.requestWillBeSent', e => { urls.push(String(e.request?.url ?? '')) })
  await p.cdp('Page.navigate', { url: `${base}components/` })
  assert('palette: /components/ loads with the command layer', await p.waitFor(`!!document.querySelector('.board-grid .dot-card') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000))
  await sleep(1500) // the layer's idle chunk warm-up
  const before = urls.length
  await p.js(`document.querySelector('.pal-dock button[aria-keyshortcuts^="Meta+K"]').click(), 1`)
  const listed = await p.waitFor(`document.querySelectorAll('.pal [role=option]').length > 10`, 10000)
  await sleep(500)
  const boards = urls.slice(before).filter(u => BOARD_CHUNK.test(u))
  assert('palette: opens with its list and fetches no board chunk', listed && boards.length === 0, boards.join(', '))
  await p.key('Escape', 'Escape', 27)

  // timings, logged only: each panel cold (its first open in the page) and warm, at 1× and 4× CPU
  const PANELS: [string, string, string][] = [
    ['palette', '.pal-dock button[aria-keyshortcuts^="Meta+K"]', `!!document.querySelector('.pal [role=option]')`],
    ['help', '.pal-dock .dock-help', `!!document.querySelector('dialog.help-sheet[open]')`],
    ['display', '.skin-switch > .skin-menu-btn', menuShown('.skin-menu')],
    ['theme', '.theme-menu-btn', `!!document.querySelector('.theme-pop [role=option]')`],
    ['card more', '.dot-card-row-more', menuShown('.dot-card-menu')],
  ]
  for (const rate of [1, 4]) {
    await p.cdp('Page.navigate', { url: `${base}components/` })
    await p.waitFor(`!!document.querySelector('.board-grid .dot-card-row-more') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000)
    await sleep(1500)
    await p.cdp('Emulation.setCPUThrottlingRate', { rate })
    for (const [name, btn, ready] of PANELS) console.log(`  time ${rate}× ${name}: cold ${await timeOpen(p, btn, ready)} ms, warm ${await timeOpen(p, btn, ready)} ms`)
    console.log(`  time ${rate}× card open from its board: ${await timeOpen(p, '.board-grid .dot-card-row-open', `!!document.querySelector('.shell--widget .wp-stage')`)} ms`)
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }

  // 2) Back to ALL (#693)
  await checkBackToAll(p, 'desktop 1440', false)

  // 3) ALL → card → NEXT → back pill: ALL, not the first card
  const wantY = await openAll(p, 'next')
  await openThird(p)
  assert('next: the card opens', await p.waitFor(ON_CARD, 15000))
  const first = await p.js<string>('location.pathname')
  await p.js(`${NEXT}.click(), 1`)
  const moved = await p.waitFor(`location.pathname !== ${JSON.stringify(first)} && ${ON_CARD}`, 10000)
  const pill = await p.js<string>(`${BACK}?.textContent?.trim() ?? ''`)
  assert('next: the next card still says ALL on its back pill', moved && /^ALL$/i.test(pill), `label="${pill}"`)
  await p.js(`${BACK}.click(), 1`)
  await backOnAll(p, 'next: the back pill after NEXT brings back ALL, its filter and scroll', wantY, false)

  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await checkBackToAll(p, 'phone 390', true)

  assert('open-speed: no uncaught page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
} finally {
  await p.close()
}

done('open-speed: all checks passed')
