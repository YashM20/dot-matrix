/**
 * The header stays put (#576, #577), in a Chrome with real scrollbars (the desktop case: a scrollbar that comes and
 * goes moves a centred page by its width).
 *  - `layers` (1280 × 800, a mouse, on a board): each menu, sheet and dialog opens and closes (DISPLAY, THEME, the ⌘K
 *    palette, the help sheet, the dot shell, a card's MORE menu and the wallpaper maker). Open and closed again, the
 *    page's width, the brand, every header link, the bar's end and the first card keep their x. The help sheet holds
 *    the shared scroll lock (src/site/scroll-lock.ts, the one the phone editor and the HIVE game take) while open.
 *  - `pages` (1100, where the shared three-column bar starts, 1280 and 1440; the brand and the page's width alone at
 *    1024, where each bar keeps its own row, and the brand alone at 390, the phone layout): `/`, a board, a live
 *    board (LIVE DATA joins the bar's start), `/about/`, `/blog/`, a blog post and a card's page put the brand, each
 *    header link and the bar's end at the same x as on `/` (and the brand at the same height on desktop), so opening a
 *    card moves nothing in the bar. A card's page on a phone has its own pinned row in place of the bar; its close button
 *    ends where the bar's end does on a desktop.
 * Flags are a visitor's defaults (MAKE and LAB off), as the header shows them.
 *
 *   pnpm exec tsx scripts/site/header-steady.ts <base URL> [--only layers,pages]
 * Needs the built site behind <base URL> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { inflateSync } from 'node:zlib'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'

const args = process.argv.slice(2)
const base = (args.find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : ['layers', 'pages']
const { assert, done } = checker('header-steady')

/** A visitor's flags: the launch defaults turn MAKE and LAB on, which adds header links a visitor doesn't see. */
const VISITOR = { make: null, lab: null }
/** How far a thing may move, in CSS px: none (a rounding step). */
const EPS = 0.5
const BOARD = 'henry/'
const READY = {
  app: `!!document.querySelector('.topbar .brand') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`,
  board: `!!document.querySelector('.board-grid canvas, .board-grid svg, .browse-grid canvas, .browse-grid svg')`,
  bar: `!!document.querySelector('.site-bar .brand')`,
  widget: `!!document.querySelector('.wp-stage canvas, .wp-stage svg')`,
}

/** What must not move: the page's width, the brand, each header link by its text, the bar's end, the first card. */
interface Spot { cw: number; brand: number | null; brandY: number | null; end: number | null; links: Record<string, number>; card: number | null; close: number | null; lock: boolean }
const SPOT = `(async () => {
  await document.fonts.ready
  const vis = el => { if (!el) return false; const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0 }
  const x = el => vis(el) ? Math.round(el.getBoundingClientRect().left * 10) / 10 : null
  const bar = [...document.querySelectorAll('.topbar, .site-bar')].find(vis) || null
  const brand = bar && bar.querySelector('.brand'), end = bar && bar.querySelector('.bar-end')
  const links = {}
  if (bar) for (const a of bar.querySelectorAll('.topbar-nav a, .topbar-nav button, .site-bar-nav a')) if (vis(a)) links[a.textContent.trim()] = x(a)
  const b = vis(brand) ? brand.getBoundingClientRect() : null
  return {
    // the page's width: the root's clientWidth leaves a scrollbar gutter out by definition, so the body's box says it
    cw: Math.round(document.body.getBoundingClientRect().width * 10) / 10,
    brand: x(brand), brandY: b ? Math.round((b.top + b.bottom) / 2 * 10) / 10 : null,
    end: vis(end) ? Math.round(end.getBoundingClientRect().right * 10) / 10 : null,
    links,
    card: x([...document.querySelectorAll('.dot-card')].find(vis)),
    close: vis(document.querySelector('.wp-close')) ? Math.round(document.querySelector('.wp-close').getBoundingClientRect().right * 10) / 10 : null,
    lock: document.documentElement.hasAttribute('data-scroll-lock'),
  }
})()`
const spot = (p: Page) => p.js<Spot>(SPOT)

/** Where `now` differs from `was` by more than EPS (the names of what moved, with both values). */
function moved(was: Spot, now: Spot, keys: readonly ('cw' | 'brand' | 'brandY' | 'end' | 'card')[]): string[] {
  const out: string[] = []
  for (const k of keys) if (was[k] !== null && (now[k] === null || Math.abs(now[k]! - was[k]!) > EPS)) out.push(`${k} ${was[k]} → ${now[k]}`)
  for (const [t, v] of Object.entries(was.links)) if (now.links[t] === undefined || Math.abs(now.links[t] - v) > EPS) out.push(`${t} ${v} → ${now.links[t]}`)
  return out
}

async function open(p: Page, path: string, ready: string) {
  await p.cdp('Page.navigate', { url: base + path })
  await sleep(300)
  const ok = await p.waitFor(ready, 30000)
  await sleep(900)
  return ok
}
/** One screen pixel's RGB: a 1 × 1 PNG, where every PNG filter leaves the row's first pixel as it is. */
async function pixel(p: Page, x: number, y: number): Promise<number[]> {
  const r = await p.cdp('Page.captureScreenshot', { format: 'png', clip: { x, y, width: 1, height: 1, scale: 1 } })
  const b = Buffer.from(r.result.data, 'base64'), idat: Buffer[] = []
  for (let o = 8; o < b.length;) {
    const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8)
    if (type === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len))
    if (type === 'IEND') break
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  return [raw[1], raw[2], raw[3]]
}
const click = (p: Page, sel: string) => p.js<boolean>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true })()`)

/** A layer: the presses that open it, what shows it open, and what shows it closed after Escape. */
interface Layer { name: string; press: (p: Page) => Promise<unknown>; open: string; closed: string; lock?: boolean }
const LAYERS: Layer[] = [
  { name: 'DISPLAY', press: p => click(p, '.skin-switch .skin-menu-btn'), open: `!!document.querySelector('.skin-menu [role=menuitemradio]')`, closed: `!document.querySelector('.skin-menu')` },
  { name: 'THEME', press: p => click(p, '.theme-switch .theme-menu-btn'), open: `!!document.querySelector('.theme-pop .theme-seg [role=radio]')`, closed: `!document.querySelector('.theme-pop')` },
  { name: 'palette', press: p => click(p, '.topbar-search'), open: `!!document.querySelector('.pal-item')`, closed: `!document.querySelector('.pal-backdrop')` },
  { name: 'help sheet', press: p => click(p, '.pal-dock .dock-help'), open: `!!document.querySelector('dialog.help-sheet[open]')`, closed: `!document.querySelector('dialog.help-sheet')`, lock: true },
  { name: 'dot shell', press: p => p.key('`', 'Backquote', 192), open: `!!document.querySelector('.pal-shell')`, closed: `!document.querySelector('.pal-shell')` },
  { name: 'card MORE', press: p => click(p, '.dot-card-row-more'), open: `!!document.querySelector('.dot-card-menu')`, closed: `!document.querySelector('.dot-card-menu')` },
  {
    name: 'wallpaper maker',
    press: async p => { await click(p, '.dot-card-row-more'); await p.waitFor(`!!document.querySelector('.dot-card-menu [data-act="wallpaper"]') && ${menuShown('.dot-card-menu')}`, 10000); return click(p, '.dot-card-menu [data-act="wallpaper"]') },
    open: `!!document.querySelector('dialog.wall-scrim')`, closed: `!document.querySelector('dialog.wall-scrim')`,
  },
]

async function layers() {
  const p = await launch(1280, 800, { scrollbars: true, mouse: true, flags: VISITOR })
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
    assert('layers: the board is ready', await open(p, BOARD, `${READY.app} && ${READY.board}`))
    const was = await spot(p)
    assert('layers: the header, its links and a card are measured', was.brand !== null && Object.keys(was.links).length >= 3 && was.card !== null, JSON.stringify(was))
    for (const l of LAYERS) {
      await p.mouse('mouseMoved', 640, 700, 0)
      await l.press(p)
      const shown = await p.waitFor(l.open, 8000)
      await sleep(400)
      const during = await spot(p)
      // a locking layer's scrim (it fades in as the sheet scrolls up): the page just inside its edge, and the gutter
      let scrim: { page: number[]; gutter: number[] } | null = null
      if (l.lock) {
        await p.waitFor(`(() => { const d = document.querySelector('dialog.sheet[open]'); return !!d && d.scrollTop >= d.scrollHeight - d.clientHeight - 2 })()`, 4000)
        await sleep(400)
        scrim = { page: await pixel(p, Math.round(during.cw) - 12, 600), gutter: await pixel(p, 1276, 600) }
      }
      await p.key('Escape', 'Escape', 27)
      const gone = await p.waitFor(l.closed, 4000)
      await sleep(300)
      const after = await spot(p)
      assert(`layers: ${l.name} opens and Escape closes it`, shown && gone)
      const keys = ['cw', 'brand', 'end', 'card'] as const
      assert(`layers: nothing moves sideways while ${l.name} is open`, !moved(was, during, keys).length, moved(was, during, keys).join(', '))
      assert(`layers: nothing moves sideways after ${l.name} closes`, !moved(was, after, keys).length, moved(was, after, keys).join(', '))
      if (l.lock) {
        assert(`layers: ${l.name} holds the shared scroll lock while open, and lets go`, during.lock && !after.lock)
        assert(`layers: ${l.name}'s scrim covers the scrollbar's room too (no undimmed strip at the right edge)`, scrim !== null && scrim.gutter.every((c, i) => Math.abs(c - scrim.page[i]) <= 6), JSON.stringify(scrim))
      }
    }
    assert('layers: no page error', !p.logs.some(l => l.startsWith('exception')), p.logs.join(' | '))
  } finally {
    await p.close()
  }
}

/** The pages whose header must match `/`'s: the path, what shows it is ready. */
const PAGES: [name: string, path: string, ready: string][] = [
  ['home', '', `${READY.app} && ${READY.board}`],
  ['board', BOARD, `${READY.app} && ${READY.board}`],
  ['live board', 'live/', `${READY.app} && !!document.querySelector('.topbar .live')`],
  ['about', 'about/', `${READY.app} && !!document.querySelector('.log-view')`],
  ['blog', 'blog/', READY.bar],
  ['post', 'blog/dot-matrix-essay/', `${READY.bar} && !!document.querySelector('.hero .dot-title')`],
  ['card', 'widget/timer/', `${READY.app} && ${READY.widget}`],
]

async function pages() {
  const p = await launch(1280, 800, { scrollbars: true, mouse: true, flags: VISITOR })
  try {
    // `full`: the shared three-column bar (src/site/bar/bar-layout.css, from 1100 px); `edge`: each bar's own row, on
    // the same edge; `phone`: each bar's phone layout, the brand on the same edge
    for (const [W, H, mode] of [[1100, 800, 'full'], [1280, 800, 'full'], [1440, 900, 'full'], [1024, 768, 'edge'], [390, 844, 'phone']] as const) {
      const phone = mode === 'phone'
      await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: phone })
      await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: phone ? 5 : 0 })
      let ref: Spot | null = null
      for (const [name, path, ready] of PAGES) {
        if (phone && name === 'card') continue // the phone card page's own pinned row stands in for the bar
        const ok = await open(p, path, ready)
        const s = await spot(p)
        console.log(`  ${name}@${W}: brand ${s.brand} (y ${s.brandY}), end ${s.end}, links ${JSON.stringify(s.links)}, root ${s.cw}`)
        assert(`pages: ${name}@${W} is ready with a header`, ok && s.brand !== null)
        if (!ref) { ref = s; continue }
        const keys = mode === 'phone' ? (['brand'] as const) : mode === 'edge' ? (['cw', 'brand'] as const) : (['cw', 'brand', 'brandY', 'end'] as const)
        const off = moved(mode === 'full' ? ref : { ...ref, links: {} }, s, keys)
        assert(`pages: the header on ${name}@${W} sits where it does on /`, !off.length, off.join(', '))
      }
      if (mode === 'full' && ref) {
        // the card's own row ends where the bar does: close on the bar's end edge
        const s = await spot(p)
        assert(`pages: a card's close at ${W} ends where the bar's end does`, s.close !== null && Math.abs(s.close - ref.end!) <= EPS, `close ${s.close}, bar end ${ref.end}`)
      }
    }
  } finally {
    await p.close()
  }
}

if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
if (only.includes('layers')) await layers()
if (only.includes('pages')) await pages()
done('header-steady: the header and the page stay put')
