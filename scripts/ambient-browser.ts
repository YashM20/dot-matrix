/**
 * Ambient mode (#667) in headless Chrome, entering and leaving on a desktop and on a phone:
 *  - flag off, `?ambient` does nothing; flag on, it shows today's card (src/site/daily.ts) and nothing else of the page;
 *  - the card sits on the grid: a whole-pixel pitch, its dots exactly `cols × pitch` wide, inside the screen;
 *  - ABOUT's link opens it as a history entry: Back leaves, Esc leaves, a click or a tap leaves, each back on ABOUT;
 *  - a wake lock is taken on entry, let go when the tab hides, taken again when it shows, let go on leaving;
 *  - the cursor hides when still; `?ambient=<slug>` shows that card; reduced motion holds a still frame.
 * The pick, the size rule and the list are Node checks (scripts/verify/ambient.ts). PNGs in `.snapshots/ambient/`.
 *
 *   npx vite build && npx vite preview --port 4173 & npx tsx scripts/ambient-browser.ts http://localhost:4173/
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, sleep, type Page } from './lib/cdp'
import { checker } from './lib/check'
import { ambientCards } from '../src/widgets/ambient'
import { dailyCard } from '../src/site/daily'
import { boards } from '../src/widgets'

if (!findChrome()) { console.log('no Chrome found (set $CHROME)'); process.exit(0) }
const base = (process.argv[2] ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const OUT = join(import.meta.dirname, '../.snapshots/ambient')
mkdirSync(OUT, { recursive: true })
const { assert, done } = checker('ambient browser')
const today = dailyCard(ambientCards)!

const UP = `!!document.querySelector('.amb-card [data-card-id] canvas, .amb-card [data-card-id] .dot-svg')`
const GONE = `!document.querySelector('.amb') && getComputedStyle(document.getElementById('root')).display !== 'none'`
/** A fake wake lock that counts takes and releases (headless Chrome may refuse the real one). */
const FAKE_LOCK = `(() => { window.__wl = { take: 0, free: 0 }; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { __wl.take++; return { released: false, async release() { if (!this.released) { this.released = true; __wl.free++ } } } } } }); return 1 })()`
const lock = (p: Page) => p.js<{ take: number; free: number }>('({ ...window.__wl })')
const setVisible = (p: Page, v: boolean) => p.js(`(Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${v ? 'visible' : 'hidden'}' }), document.dispatchEvent(new Event('visibilitychange')), 1)`)
/** What the card shows now, as a hash of its canvas or its SVG. */
const frame = (p: Page) => p.js<number>(`(() => { const c = document.querySelector('.amb-card canvas'), s = document.querySelector('.amb-card .dot-svg'); const d = c ? c.toDataURL() : s ? s.innerHTML : ''; let h = 0; for (let i = 0; i < d.length; i += 3) h = (h * 31 + d.charCodeAt(i)) | 0; return h })()`)
const center = (p: Page, sel: string) => p.js<[number, number] | null>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
async function click(p: Page, x: number, y: number) { await p.mouse('mouseMoved', x, y, 0); await p.mouse('mousePressed', x, y); await sleep(60); await p.mouse('mouseReleased', x, y) }

/** The card sits on the grid: a whole pitch, its body `cols × pitch` wide, inside the viewport. */
async function onGrid(p: Page, label: string) {
  const g = await p.js<{ pitch: number; w: number; h: number; vw: number; vh: number; slug: string }>(`(() => { const a = document.querySelector('.amb-card'), b = a.querySelector('.dot-card-body').getBoundingClientRect(); return { pitch: +a.dataset.pitch, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, slug: a.dataset.card } })()`)
  assert(`${label}: the pitch is whole and the card's dots fit the screen`, Number.isInteger(g.pitch) && g.pitch >= 1 && g.w <= g.vw + 0.5 && g.h <= g.vh + 0.5 && Math.abs(g.w - Math.round(g.w)) < 0.01, JSON.stringify(g))
  return g
}

/** One screen size: cold link, ABOUT's link with Back, Esc and a click or tap, the wake lock. */
async function run(phone: boolean) {
  const label = phone ? 'phone' : 'desktop'
  const p = await launch(phone ? 390 : 1280, phone ? 844 : 800, { flags: { ambient: true }, mouse: !phone })
  try {
    if (phone) {
      await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
      await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    }
    // a link: today's card over the page, the page hidden
    await p.cdp('Page.navigate', { url: `${base}?ambient` })
    const up = await p.waitFor(UP, 60000)
    assert(`${label}: ?ambient shows a card full screen`, up)
    if (!up) throw new Error('no ambient card')
    assert(`${label}: it is today's card`, await p.js<string>(`document.querySelector('.amb-card').dataset.card`) === today, today)
    assert(`${label}: the page under it is hidden`, await p.js<boolean>(`getComputedStyle(document.getElementById('root')).display === 'none'`))
    await onGrid(p, label)
    await p.shot(join(OUT, `${label}-today.png`))
    // a link has no entry of its own: leaving drops the param in place
    if (phone) { const c = await center(p, '.amb-leave'); await p.tap(c![0], c![1]) } else await p.key('Escape', 'Escape', 27)
    assert(`${label}: ${phone ? 'a tap' : 'Esc'} leaves a linked ambient mode, the page back and the param gone`, await p.waitFor(GONE, 5000) && !(await p.js<string>('location.search')).includes('ambient'), await p.js<string>('location.href'))

    // ABOUT's link: a history entry, with the wake lock
    await p.cdp('Page.navigate', { url: `${base}about/` })
    const link = `a[href="/?ambient"]`
    assert(`${label}: ABOUT links today's card`, await p.waitFor(`!!document.querySelector('${link}')`, 30000))
    await p.js(FAKE_LOCK)
    const open = async () => { await p.js(`document.querySelector('${link}').scrollIntoView({ block: 'center' }), 1`); await sleep(100); const c = await center(p, link); if (phone) await p.tap(c![0], c![1]); else await click(p, c![0], c![1]); return p.waitFor(UP, 30000) }
    assert(`${label}: ABOUT's link opens ambient mode`, await open())
    assert(`${label}: the address says ?ambient on its own entry`, await p.js<boolean>(`location.search === '?ambient' && !!history.state?.ambient`), await p.js<string>('location.href'))
    await sleep(300)
    assert(`${label}: a wake lock is taken`, (await lock(p)).take === 1, JSON.stringify(await lock(p)))
    await setVisible(p, false); await sleep(200)
    assert(`${label}: the lock is let go when the tab hides`, (await lock(p)).free === 1, JSON.stringify(await lock(p)))
    await setVisible(p, true); await sleep(300)
    assert(`${label}: and taken again when it shows`, (await lock(p)).take === 2, JSON.stringify(await lock(p)))
    if (!phone) {
      await sleep(3000)
      assert(`${label}: the cursor hides when still`, await p.js<boolean>(`document.querySelector('.amb').classList.contains('amb--still')`))
      await p.mouse('mouseMoved', 50, 50, 0); await sleep(100)
      assert(`${label}: and shows when it moves`, await p.js<boolean>(`!document.querySelector('.amb').classList.contains('amb--still')`))
    }
    await p.js('(history.back(), 1)')
    const back = await p.waitFor(GONE, 5000) && await p.waitFor(`location.pathname === '/about/' && !location.search.includes('ambient')`, 3000)
    assert(`${label}: Back leaves, on ABOUT`, back, await p.js<string>('location.href'))
    await sleep(200)
    assert(`${label}: the lock is let go on leaving`, (await lock(p)).free === 2, JSON.stringify(await lock(p)))
    assert(`${label}: leaving ends any full screen`, await p.js<boolean>('!document.fullscreenElement'))

    // Esc and a click or tap go Back off the entry
    assert(`${label}: it opens again`, await open())
    await p.key('Escape', 'Escape', 27)
    assert(`${label}: Esc leaves, on ABOUT`, await p.waitFor(GONE, 5000) && await p.waitFor(`location.pathname === '/about/' && !location.search`, 3000), await p.js<string>('location.href'))
    assert(`${label}: it opens a third time`, await open())
    if (phone) await p.tap(195, 422); else await click(p, 640, 400)
    assert(`${label}: a ${phone ? 'tap' : 'click'} leaves, on ABOUT`, await p.waitFor(GONE, 5000) && await p.waitFor(`location.pathname === '/about/' && !location.search`, 3000), await p.js<string>('location.href'))
    assert(`${label}: no console errors or exceptions`, p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } finally { await p.close() }
}

/** Flag off, a named card, reduced motion. */
async function rest() {
  const p = await launch(1280, 800, { flags: { ambient: false } })
  try {
    await p.cdp('Page.navigate', { url: `${base}?ambient` })
    await p.waitFor(`!!document.querySelector('main')`, 30000)
    await sleep(2500)
    assert('flag off: ?ambient does nothing', await p.js<boolean>(`!document.querySelector('.amb')`))
    assert('flag off: ABOUT has no ambient link', await (async () => { await p.cdp('Page.navigate', { url: `${base}about/` }); await p.waitFor(`!!document.querySelector('.about-links')`, 30000); return p.js<boolean>(`!document.querySelector('a[href="/?ambient"]')`) })())
    await p.setFlags({ ambient: true })
    await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    // a card that keeps no clock and has no phone form, so its still frame can't move on a minute tick
    const presets = new Map(boards.flatMap(b => b.items.map(q => [q.id, q] as const)))
    const named = ambientCards.find(s => s !== today && !presets.get(s)?.clock && !presets.get(s)?.narrow)!
    await p.cdp('Page.navigate', { url: `${base}?ambient=${named}` })
    assert('?ambient=<slug> shows that card', await p.waitFor(UP, 60000) && await p.js<string>(`document.querySelector('.amb-card').dataset.card`) === named, named)
    await onGrid(p, 'named')
    await sleep(1500)
    const a = await frame(p); await sleep(1500); const b = await frame(p)
    assert('reduced motion: the card holds a still frame', a === b && a !== 0)
    await p.shot(join(OUT, 'named-reduced.png'))
    assert('no console errors or exceptions (flag off, named, reduced)', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } finally { await p.close() }
}

await run(false)
await run(true)
await rest()
done('All ambient browser checks passed')
