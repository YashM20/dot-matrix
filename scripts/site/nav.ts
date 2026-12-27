/**
 * Navigation probe (docs/POLISH-PLAN.md §2 P0) in headless Chrome over CDP (scripts/lib/cdp.ts), with real input:
 * Chrome skips history entries pushed without a user gesture, so views are changed with real key presses and taps,
 * and Back / Forward are the browser's own (`Page.navigateToHistoryEntry`). Checks, each with an id:
 *  - `route:<url>` / `reload:<url>`: each URL of the route table opens the expected view at the canonical URL, and a
 *    reload of that URL gives the same view at the same URL;
 *  - `history:<step>` and `scroll:<step>` (1440): `/lock/` → ABOUT → MAKE by keyboard, then Back, Back, Forward:
 *    each step shows the right view and puts the scroll back where it was left (±40 px);
 *  - `sheet-back:<sheet>` / `sheet-url:<sheet>` (390, touch): Back with the boards sheet, the TOOLS sheet or the
 *    palette open closes it and keeps the view's URL;
 *  - `tab-order:<page>@<width>` (1440 and 390): before the footer, no Tab stop lands more than one viewport above
 *    the one before it (stops in pinned bars are skipped);
 *  - `hero-order:home@<width>` (1440 and 390, #43): the hero's Tab neighbours match where it stands. At 1440 it sits
 *    beside the intro and the picker, so Shift+Tab from it lands in the picker and Tab past it in ALL's filters; at
 *    390 it follows the cards, so Shift+Tab from it lands in the card grid and Tab past it in the tab bar or the footer.
 *  - `back-all:<how>@<width>` (1280 and 390, #693): ALL with a tag and a search, a second page
 *    shown by SHOW MORE (#691), scrolled far down; a card opens from there (at the top: `card-top:<how>@<width>`), then
 *    the card's close button (`pill`), the browser's Back (`back`) or, on a desktop, Escape (`esc`) returns to ALL with
 *    the same URL, filters, open tab, ALL chip and cards listed, and the same scroll (±40 px). Before that Escape, the
 *    palette is opened on the card page and Escape closes only the palette (`esc-held`). Every card page opened far
 *    down checks its card is on screen too (#767).
 *  - `cat-*@<width>` (1280 and 390, #724): from ALL, ArrowRight moves focus to the first category without opening it
 *    (`cat-arrow`) and Enter opens its page (`cat-open`); the page shows that category's boards as chips and as headed
 *    sections (`cat-chips`); Enter on a chip opens that board with its category still the open tab (`cat-sub`), Back
 *    returns to the category (`cat-sub-back`); a card opened far down (`cat-card`) comes back by the pill or Back to
 *    the category at the same scroll (`cat-back:<how>`).
 *  - `top-*@390` (#707, touch): an in-app move to a new place starts at the top. A card tapped open from far down ALL
 *    (`top-card`), the same with a second touch before the card page's first frame (`top-card-again`, #804), a board opened from a row's board link far down ALL (`top-board`), a card tapped open far down the
 *    longest board (`top-board-card`, #767) and Back to that board's scroll (`back-board-card`), and from a card page scrolled to
 *    its links, its MATRIX link (`top-home`, a new ALL entry) and its category link (`top-category`).
 *  - `back-time:<width>` (1280 and 390, #707): the time from the close button's press to ALL on screen with no
 *    transition over it, at 1x and 4x CPU, the median of three (a report), and `back-swap:<width>`: Back to ALL swaps
 *    at once, with no view transition (there is no card on ALL to land on, as its cards mount on frames).
 * `KNOWN` lists today's failures: they print as known and don't fail the run (scripts/lib/check.ts `knownChecker`).
 *
 * Needs a server: `npx vite build && npx vite preview --port 4319` (or `pnpm dev`), then
 * `npx tsx scripts/site/nav.ts [baseUrl] [--only routes,history,sheets,tabs,back-all,categories,top,back-time]`. Chrome: $CHROME or the usual paths.
 */
import { readFileSync } from 'node:fs'
import { boardIds, liveBoards } from '../../src/widgets/manifest'
import { categories } from '../../src/widgets/categories'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { knownChecker } from '../lib/check'
import { tabWalk } from '../lib/site-probe'
import { ORDERED, TAG_OPTIONS, matches } from '../../src/components/browse/data'

/**
 * Today's failures (docs/POLISH-PLAN.md §2). Each P1–P3 task deletes its ids when its fix lands, which makes the
 * check a gate. Seeded from a run against `pnpm dev`.
 */
const KNOWN: readonly string[] = []

const args = process.argv.slice(2)
const base = (args.find(a => /^https?:/.test(a)) ?? 'http://localhost:4319/').replace(/\/?$/, '/')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : undefined
const runs = (part: string) => !only || only.includes(part)
const sliceRaw = args.includes('--slice') ? args[args.indexOf('--slice') + 1] : undefined
const SLICE = sliceRaw ? (() => { const m = /^(\d+)\/(\d+)$/.exec(sliceRaw); const i = Number(m?.[1]), n = Number(m?.[2]); if (!m || i < 1 || i > n) { console.error(`bad --slice ${sliceRaw}`); process.exit(2) } return { i, n } })() : undefined
const HOME = boardIds[0], ESSAY = '/blog/dot-matrix-essay/'
const uid = (JSON.parse(readFileSync('src/widgets/ids.json', 'utf8')) as Record<string, string>).timer

/**
 * What the page shows, or '' while it loads: `EXPLORE:<board>` (`EXPLORE:all` for ALL, #315; `EXPLORE:@<category>` for a category page, #724), `MAKE`, `ABOUT`, `widget:<slug>`, `widget-missing`,
 * `post` (a blog post: the URL says which), `privacy`, `terms`, `lab`, `crashed` (the root error boundary).
 */
const VIEW = `(() => {
  const shell = document.querySelector('.shell')
  if (shell) {
    if (document.querySelector('.view-loading')) return ''
    if (shell.classList.contains('shell--widget')) return document.querySelector('.wp-missing') ? 'widget-missing' : document.querySelector('.wp-ids code')?.textContent.trim().replace(/^/, 'widget:') ?? ''
    const v = shell.dataset.view
    const cat = document.querySelector('.board-group-tabs [data-category][aria-current="page"]')
    if (v === 'EXPLORE' && cat) return document.querySelector('.category-sub .dot-card') ? 'EXPLORE:@' + cat.dataset.category : ''
    if (v === 'EXPLORE') { const b = document.querySelector('.board-picker [data-board].selected'); return b && document.querySelector(b.dataset.board === 'all' ? '.browse-grid .dot-card' : '.board-grid .dot-card') ? 'EXPLORE:' + b.dataset.board : '' }
    if (v === 'MAKE') return document.querySelector('.ed-top, .ed-root') ? 'MAKE' : ''
    if (v === 'ABOUT') return document.querySelector('.log-view') ? 'ABOUT' : ''
    return ''
  }
  if (document.querySelector('.legal > main')) return /terms/i.test(document.title) ? 'terms' : 'privacy'
  if (document.querySelector('.essay.post > main .hero')) return 'post'
  if (document.querySelector('.essay.lab > main')) return 'lab'
  if (document.querySelector('.root-crash')) return 'crashed'
  return ''
})()`
const here = (p: Page) => p.js<string>('location.pathname + location.search')
/** Waits for a view, then lets it settle (a first render may still rewrite the URL). */
const settle = async (p: Page, ms = 30000) => { await p.waitFor(`(${VIEW}) !== ''`, ms); await sleep(800); return p.js<string>(VIEW) }

/** The route table: a URL (relative to the site root), the view it opens and its canonical URL. */
const ROUTES: [string, string, string][] = [
  ['', 'EXPLORE:all', '/'],
  [`${HOME}/`, `EXPLORE:${HOME}`, `/${HOME}/`],
  // BROWSE became ALL on / (#315); its board filter opens that board
  ['browse/', 'EXPLORE:all', '/'],
  ['browse/?in=lock', 'EXPLORE:lock', '/lock/'],
  ['lock/', 'EXPLORE:lock', '/lock/'],
  // category pages (#724); `/live/` stays the LIVE board and `/lab/` the Lab page, so those two categories moved aside
  ['ui-kit/', 'EXPLORE:@ui-kit', '/ui-kit/'],
  ['live-data/', 'EXPLORE:@live-data', '/live-data/'],
  ['experiments/', 'EXPLORE:@experiments', '/experiments/'],
  ['live/', 'EXPLORE:live', '/live/'],
  ['glyph/', 'EXPLORE:lock', '/lock/'],
  ['?board=mosaic', 'EXPLORE:mosaic', '/mosaic/'],
  ['?about', 'ABOUT', '/about/'],
  ['about/', 'ABOUT', '/about/'],
  ['about', 'ABOUT', '/about/'],
  ['?make', 'MAKE', '/?make'],
  ['?make=code', 'MAKE', '/?make=code'],
  ['?tab=gallery', 'EXPLORE:henry', '/henry/'],
  ['?tab=dots', 'MAKE', '/?make=code'],
  ['?tab=log', 'ABOUT', '/about/'],
  ['?tab=essay', 'post', ESSAY],
  ['essay', 'post', ESSAY],
  ['essay/', 'post', ESSAY],
  ['essay.html', 'post', ESSAY],
  ['blog/dot-matrix-essay/', 'post', ESSAY],
  ['privacy', 'privacy', '/privacy'],
  ['terms', 'terms', '/terms'],
  ['widget/timer/', 'widget:timer', '/widget/timer/'],
  [uid, 'widget:timer', '/widget/timer/'],
  ['?card=timer', 'widget:timer', '/widget/timer/'],
  ['nope/', 'EXPLORE:all', '/'],
  // #148: a `//host` path stays on the site, a bad escape in the hash doesn't blank the page
  ['/lock/', 'EXPLORE:lock', '/lock/'],
  ['/evil.example/', 'EXPLORE:all', '/'],
  ['blog/dot-matrix-essay/#%E0', 'post', ESSAY],
  ['lab/#%E0', 'lab', '/lab/'],
]

async function routes(p: Page) {
  console.log('\nroutes')
  const picked = SLICE ? ROUTES.filter((_, k) => k % SLICE.n === SLICE.i - 1) : ROUTES
  for (const [path, view, url] of picked) {
    const name = `/${path}`
    await p.cdp('Page.navigate', { url: base + path })
    const v1 = await settle(p), u1 = await here(p)
    check(`route:${name}`, v1 === view && u1 === url, `${v1 || 'nothing'} at ${u1}; want ${view} at ${url}`)
    await p.cdp('Page.reload', { ignoreCache: false })
    await sleep(500)
    const v2 = await settle(p), u2 = await here(p)
    check(`reload:${name}`, v2 === v1 && u2 === u1, `${v2 || 'nothing'} at ${u2} after the reload`)
  }
}

/** Presses Enter on `selector` (focused without scrolling), so the page keeps the scroll position it is left at. */
async function press(p: Page, selector: string) {
  await p.js(`document.querySelector(${JSON.stringify(selector)}).focus({ preventScroll: true })`)
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}
/** Presses one key on whatever has focus. */
async function key(p: Page, k: 'ArrowRight' | 'Enter') {
  const code = k === 'Enter' ? 13 : 39
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, ...(k === 'Enter' ? { text: '\r' } : {}) })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code })
}
/** Presses Escape on whatever has focus. */
async function escape(p: Page) {
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
}
/** The browser's Back (-1) or Forward (+1). */
async function step(p: Page, by: -1 | 1) {
  const h = (await p.cdp('Page.getNavigationHistory')).result as { currentIndex: number; entries: { id: number }[] }
  const e = h.entries[h.currentIndex + by]
  if (e) await p.cdp('Page.navigateToHistoryEntry', { entryId: e.id })
  return !!e
}

async function history(p: Page) {
  console.log('\nBack / Forward (1440)')
  await p.cdp('Page.navigate', { url: `${base}lock/` })
  await settle(p); await sleep(1500)
  await p.js('window.scrollTo({ top: 500, behavior: "instant" })'); await sleep(300)
  await press(p, '#tab-ABOUT')
  await settle(p); await sleep(1500)
  await p.js('window.scrollTo({ top: 1500, behavior: "instant" })'); await sleep(300)
  const leftAbout = await p.js<number>('scrollY')
  await press(p, '#tab-MAKE')
  check('history:to-make', await settle(p) === 'MAKE', await here(p))
  const expect = async (name: string, by: -1 | 1, view: string, y: number) => {
    const moved = await step(p, by)
    const v = await settle(p)
    await sleep(1500) // the view's content mounts; a restore may wait for it
    const at = await p.js<number>('Math.round(scrollY)')
    check(`history:${name}`, moved && v === view, `${moved ? v || 'nothing' : 'no history entry'} at ${await here(p)}; want ${view}`)
    check(`scroll:${name}`, Math.abs(at - y) <= 40, `scrollY ${at}, left at ${y}`)
  }
  await expect('back-about', -1, 'ABOUT', leftAbout)
  await expect('back-lock', -1, 'EXPLORE:lock', 500)
  await expect('forward-about', 1, 'ABOUT', leftAbout)
}

/** Taps the centre of the first visible element matching `selector` (or the tab bar button with that label). */
async function tap(p: Page, selector: string) {
  const c = await p.js<[number, number] | null>(`(() => {
    const els = ${selector.startsWith('tabbar:') ? `[...document.querySelectorAll('.tabbar :is(a, button)')].filter(b => b.textContent.trim() === ${JSON.stringify(selector.slice(7))})` : `[...document.querySelectorAll(${JSON.stringify(selector)})]`}
    const el = els.find(e => e.getBoundingClientRect().height > 0)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
  })()`)
  if (c) await p.tap(c[0], c[1])
  return !!c
}

async function sheets(p: Page) {
  console.log('\nBack with a sheet open (390, touch)')
  // each: where it starts, the tab-bar view to move to first (a history entry to go back to), the opener, the open sheet
  const cases = [
    { name: 'boards', from: '?about', to: 'EXPLORE', opener: '.topbar-place', open: 'dialog.board-sheet[open]' },
    { name: 'tools', from: '', to: 'ABOUT', opener: 'tabbar:TOOLS', open: 'dialog.tools-sheet[open]' },
    { name: 'palette', from: '', to: 'ABOUT', opener: '.topbar-search', open: '.pal' },
  ]
  for (const c of cases) {
    await p.cdp('Page.navigate', { url: base + c.from })
    await settle(p); await sleep(1500)
    await tap(p, `tabbar:${c.to}`)
    await settle(p); await sleep(1200)
    const url = await here(p)
    const opened = await tap(p, c.opener) && await p.waitFor(`!!document.querySelector(${JSON.stringify(c.open)})`, 20000)
    if (!opened) { check(`sheet-back:${c.name}`, false, `the ${c.name} sheet did not open`); continue }
    await sleep(800)
    await step(p, -1)
    await sleep(1500)
    const still = await p.js<boolean>(`!!document.querySelector(${JSON.stringify(c.open)})`), after = await here(p)
    check(`sheet-back:${c.name}`, !still, still ? 'still open after Back' : 'closed')
    check(`sheet-url:${c.name}`, after === url, `${after}, was ${url}`)
  }
}

async function tabs(p: Page, W: number, H: number) {
  for (const [name, path] of [['home', ''], ['about', 'about/'], ['essay', ESSAY.slice(1)]]) {
    await p.cdp('Page.navigate', { url: base + path })
    await settle(p); await sleep(1500)
    // the home's hero card mounts once the page is idle, and it is part of the Tab order
    if (name === 'home') await p.waitFor(`!!document.querySelector('.home-hero button')`, 10000)
    await p.js('window.scrollTo({ top: 0, behavior: "instant" })')
    const stops = (await tabWalk(p, 120, true)).filter(s => !s.pinned)
    const jumps: string[] = []
    for (let i = 1; i < stops.length && !stops[i - 1].footer; i++) {
      const back = stops[i - 1].y - stops[i].y
      if (back > H) jumps.push(`#${stops[i - 1].n} ${stops[i - 1].label} (y ${stops[i - 1].y}) → #${stops[i].n} ${stops[i].label} (y ${stops[i].y})`)
    }
    check(`tab-order:${name}@${W}`, stops.length > 0 && !jumps.length, `${stops.length} stops${stops.at(-1)?.footer ? ' to the footer' : ''}${jumps.length ? `; back up more than a viewport: ${jumps.slice(0, 3).join(' | ')}` : ''}`)
    if (name === 'home') await heroOrder(p, W)
  }
}

/** Where focus goes from the hero's first stop (Shift+Tab) and its last one (Tab): its neighbours in the Tab order. */
async function heroOrder(p: Page, W: number) {
  const zone = `(() => { const a = document.activeElement; return !a ? '' : a.closest('.board-picker') ? 'picker' : a.closest('.browse-tools') ? 'filters' : a.closest('.browse-grid, .browse-more') ? 'cards' : a.closest('footer') ? 'footer' : a.closest('.tabbar') ? 'tab bar' : a.closest('.home-hero') ? 'hero' : a.tagName.toLowerCase() })()`
  await p.js(`document.querySelector('.home-hero button')?.focus(), 1`)
  await p.key('Tab', 'Tab', 9, 8) // Shift+Tab
  const before = await p.js<string>(zone)
  await p.js(`[...document.querySelectorAll('.home-hero button')].at(-1)?.focus(), 1`)
  await p.key('Tab', 'Tab', 9)
  const after = await p.js<string>(zone)
  // a phone's tab bar comes after the page's content in the DOM, before the footer
  const want = W >= 1280 ? ['picker', ['filters']] as const : ['cards', ['tab bar', 'footer']] as const
  check(`hero-order:home@${W}`, before === want[0] && (want[1] as readonly string[]).includes(after), `before the hero: ${before || 'nothing'}, after it: ${after || 'nothing'} (want ${want[0]}, then ${want[1].join(' or ')})`)
}

/** ALL's filters for `back-all`: the biggest tag, and a one-letter search that still leaves rows enough to scroll. */
const TAG = [...TAG_OPTIONS].sort((a, b) => b[1] - a[1])[0][0]
const Q = ['e', 'a', 'o', ''].find(q => ORDERED.filter(r => matches(r, { board: '', tag: TAG, q })).length >= 40) ?? ''
/** What ALL shows: its URL, filters, open tab, pressed chip and scroll. */
const ALL_STATE = `({ url: location.pathname + location.search, q: document.querySelector('.browse-field--q input')?.value ?? '',
  tag: document.querySelector('.browse-field select')?.value ?? '', group: document.querySelector('.board-group-tabs [aria-selected="true"]')?.textContent.trim() ?? '',
  chip: document.querySelector('.board-tabs .selected')?.dataset.board ?? '', n: document.querySelectorAll('.browse-item').length, y: Math.round(scrollY) })`
type AllState = { url: string; q: string; tag: string; group: string; chip: string; n: number; y: number }

/** #693: open a card from ALL, filtered and far down, then come back by its close button, by Back and by Escape. */
async function backAll(p: Page, W: number) {
  console.log(`\nBack to ALL from a card (${W})`)
  await p.cdp('Page.navigate', { url: `${base}?${new URLSearchParams({ tag: TAG, ...(Q ? { q: Q } : {}) })}` })
  await settle(p); await sleep(1200)
  // a second page (#691), so Back has a page count to bring back too
  if (await p.js<boolean>(`!!document.querySelector('.browse-more .pill-btn')`)) { await press(p, '.browse-more .pill-btn'); await sleep(600) }
  for (const how of W > 760 ? ['pill', 'back', 'esc'] as const : ['pill', 'back'] as const) {
    const id = `${how}@${W}`
    await p.js('window.scrollTo({ top: Math.min(2400, document.documentElement.scrollHeight - innerHeight - 200), behavior: "instant" })'); await sleep(800)
    const was = await p.js<AllState>(ALL_STATE)
    // a card whose row is in view, opened by keyboard (a real gesture, so Chrome keeps the entry)
    const slug = await p.js<string>(`[...document.querySelectorAll('.browse-item .dot-card-row-open')].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 120 })?.closest('.browse-item').dataset.slot ?? ''`)
    if (!slug || was.y < 600) { check(`back-all:${id}`, false, `nothing to open far down (scrollY ${was.y}, slot ${slug || 'none'})`); continue }
    await press(p, `.browse-item[data-slot="${slug}"] .dot-card-row-open`)
    const opened = await settle(p), top = await cardAtTop(p)
    check(`card-top:${id}`, opened === `widget:${slug}` && top.ok, `${opened || 'nothing'} at ${top.said}; want widget:${slug} at the top`)
    if (how === 'pill') await press(p, '.wp-close a[href="/"]')
    else if (how === 'back') await step(p, -1)
    else {
      // Escape is the palette's first: it closes the palette and leaves the card's page open
      await p.js('document.activeElement?.blur(), 1')
      await p.waitFor(`!!document.querySelector('.pal-dock:not(.dock-ghost) .dock-cmd')`, 15000)
      await p.js(`document.querySelector('.pal-dock:not(.dock-ghost) .dock-cmd').click(), 1`)
      const shown = await p.waitFor(`!!document.querySelector('.pal-item')`, 8000)
      await escape(p)
      const gone = await p.waitFor(`!document.querySelector('.pal-backdrop')`, 4000)
      await sleep(400)
      const still = await settle(p)
      check(`esc-held:${id}`, shown && gone && still === `widget:${slug}`, `palette ${shown ? 'opened' : 'never opened'}, ${gone ? 'closed' : 'still open'}; then ${still || 'nothing'}`)
      await p.js('document.activeElement?.blur(), 1')
      await escape(p)
    }
    const v = await settle(p)
    await sleep(1500) // ALL's cards mount; the scroll hold settles
    const now = await p.js<AllState>(ALL_STATE)
    const same = (['url', 'q', 'tag', 'group', 'chip', 'n'] as const).filter(k => now[k] !== was[k])
    check(`back-all:${id}`, v === 'EXPLORE:all' && !same.length && Math.abs(now.y - was.y) <= 40,
      `${v || 'nothing'}; ${same.map(k => `${k} ${JSON.stringify(now[k])}, was ${JSON.stringify(was[k])}`).join(', ') || 'same URL, filters, group, chip and cards listed'}; scrollY ${now.y}, left at ${was.y}`)
  }
}

/** The scroll, once a move has settled: past the scroll hold's own second (src/site/history.ts), so a late jump shows. */
const settledY = async (p: Page) => { await sleep(1500); return p.js<number>('Math.round(scrollY)') }
/** A row of ALL whose OPEN and board link are in view, far down: ALL at `/`, a second page shown, scrolled 2400 px. */
async function farDownAll(p: Page) {
  await p.cdp('Page.navigate', { url: base })
  await settle(p); await sleep(1200)
  if (await p.js<boolean>(`!!document.querySelector('.browse-more .pill-btn')`)) { await tap(p, '.browse-more .pill-btn'); await sleep(600) }
  await p.js('window.scrollTo({ top: Math.min(2400, document.documentElement.scrollHeight - innerHeight - 200), behavior: "instant" })'); await sleep(800)
  const y = await p.js<number>('Math.round(scrollY)')
  const slug = await p.js<string>(`[...document.querySelectorAll('.browse-item .dot-card-row-open')].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 160 })?.closest('.browse-item').dataset.slot ?? ''`)
  return { y, slug }
}

/** The card page's card: its top on screen, in the first screen (#767). */
const CARD_SEEN = `(() => { const r = document.querySelector('.wp-stage')?.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= 0 && r.top < innerHeight * .75 })()`
/** A card page, once it has settled: at the top with its card on screen (#767). */
const cardAtTop = async (p: Page) => { const y = await settledY(p), seen = await p.js<boolean>(CARD_SEEN); return { y, seen, ok: y <= 8 && seen, said: `scrollY ${y}${seen ? '' : ', card off screen'}` } }
/** The board with the most cards (not a live one), for a card opened far down a board. */
const LONG_BOARD = (() => { const n = new Map<string, number>(); for (const r of ORDERED) if (!liveBoards.includes(r.board)) n.set(r.board, (n.get(r.board) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0][0] })()

/** #707, #767: an in-app move to a new place starts at the top (touch, 390). */
async function startsAtTop(p: Page, W: number) {
  console.log(`\nA new place starts at the top (${W}, touch)`)
  // a card tapped open from far down ALL, then Back to the same place. `-again`: a second touch lands before the card
  // page's first frame, as on a slow phone (#804). The window hears the click once React has drawn the page
  let at = { y: 0, slug: '' }
  for (const id of ['top-card', 'top-card-again']) {
    at = await farDownAll(p)
    if (!at.slug || at.y < 600) { check(`${id}@${W}`, false, `nothing to open far down (scrollY ${at.y}, slot ${at.slug || 'none'})`); continue }
    if (id === 'top-card-again') await p.js(`addEventListener('click', () => document.body.dispatchEvent(new Event('touchstart', { bubbles: true })), { once: true }), 1`)
    await tap(p, `.browse-item[data-slot="${at.slug}"] .dot-card-row-open`)
    const v = await settle(p), top = await cardAtTop(p)
    await step(p, -1)
    const back = await settle(p), y = await settledY(p)
    check(`${id}@${W}`, v === `widget:${at.slug}` && top.ok && back === 'EXPLORE:all' && Math.abs(y - at.y) <= 40, `${v || 'nothing'} at ${top.said}, opened from ALL at ${at.y}; Back: ${back || 'nothing'} at ${y}`)
  }
  // a card tapped open far down a board (its OPEN goes through the card's own actions, not ALL's), then Back to the
  // board where it was left (#767)
  await p.cdp('Page.navigate', { url: `${base}${LONG_BOARD}/` })
  await settle(p); await sleep(1200)
  await p.js('window.scrollTo({ top: Math.min(2400, document.documentElement.scrollHeight - innerHeight - 200), behavior: "instant" })'); await sleep(800)
  const by = await p.js<number>('Math.round(scrollY)')
  const card = await p.js<string>(`[...document.querySelectorAll('.board-grid .dot-card-row-open')].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 160 })?.getAttribute('href')?.split('/')[2] ?? ''`)
  if (!card || by < 600) check(`top-board-card@${W}`, false, `nothing to open far down ${LONG_BOARD} (scrollY ${by}, card ${card || 'none'})`)
  else {
    await tap(p, `.board-grid .dot-card-row-open[href="/widget/${card}/"]`)
    const v = await settle(p), top = await cardAtTop(p)
    check(`top-board-card@${W}`, v === `widget:${card}` && top.ok, `${v || 'nothing'} at ${top.said}, opened from ${LONG_BOARD} at ${by}; want widget:${card} at the top`)
    await step(p, -1)
    const back = await settle(p), y = await settledY(p)
    check(`back-board-card@${W}`, back === `EXPLORE:${LONG_BOARD}` && Math.abs(y - by) <= 40, `${back || 'nothing'} at scrollY ${y}, left at ${by}`)
  }
  // a board from a row's board link far down ALL
  at = await farDownAll(p)
  const board = at.slug && await p.js<string>(`document.querySelector('.browse-item[data-slot="${at.slug}"] .browse-board')?.getAttribute('href')?.slice(1, -1) ?? ''`)
  if (!board || at.y < 600) check(`top-board@${W}`, false, `no board link far down (scrollY ${at.y}, slot ${at.slug || 'none'})`)
  else {
    await tap(p, `.browse-item[data-slot="${at.slug}"] .browse-board`)
    const v = await settle(p), y = await settledY(p)
    check(`top-board@${W}`, v === `EXPLORE:${board}` && y <= 8, `${v || 'nothing'} at scrollY ${y}, opened from ALL at ${at.y}; want EXPLORE:${board} at the top`)
  }
  // a card page loaded on its own, scrolled to its links: MATRIX (a new ALL entry) and its category, each a new place
  for (const [id, link, want] of [['top-home', '.wp-crumbs a[href="/"]', 'EXPLORE:all'], ['top-category', '.wp-crumbs li:nth-child(2) a', 'EXPLORE:@']] as const) {
    await p.cdp('Page.navigate', { url: `${base}widget/timer/` })
    await settle(p); await sleep(800)
    const y0 = await p.js<number>(`(() => { document.querySelector(${JSON.stringify(link)})?.scrollIntoView({ block: 'center', behavior: 'instant' }); return Math.round(scrollY) })()`)
    await sleep(400)
    if (y0 < 100) { check(`${id}@${W}`, false, `the card page's links sit at scrollY ${y0}: nothing far down to leave from`); continue }
    await tap(p, link)
    const v = await settle(p), y = await settledY(p)
    check(`${id}@${W}`, v.startsWith(want) && y <= 8, `${v || 'nothing'} at scrollY ${y}, left the card page at ${y0}; want ${want}… at the top`)
  }
}

/** #707: the close button's press to ALL on screen, with no view transition over it, at 1x and 4x CPU. */
async function backTime(p: Page, W: number) {
  console.log(`\nBack to ALL, timed (${W})`)
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  for (const rate of [1, 4]) {
    const runs: { domMs: number; paintMs: number; vt: number }[] = []
    for (let i = 0; i < 3; i++) {
      await p.cdp('Page.navigate', { url: `${base}?${new URLSearchParams({ tag: TAG, ...(Q ? { q: Q } : {}) })}` })
      await settle(p); await sleep(1000)
      await p.js('window.scrollTo({ top: Math.min(1800, document.documentElement.scrollHeight - innerHeight - 200), behavior: "instant" })'); await sleep(600)
      const slug = await p.js<string>(`[...document.querySelectorAll('.browse-item .dot-card-row-open')].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 160 })?.closest('.browse-item').dataset.slot ?? ''`)
      if (!slug) continue
      await press(p, `.browse-item[data-slot="${slug}"] .dot-card-row-open`)
      if (await settle(p) !== `widget:${slug}`) continue
      await sleep(1000)
      await p.cdp('Emulation.setCPUThrottlingRate', { rate })
      // the clock starts at the pill's keydown; each frame checks for ALL in the page, then for ALL with no transition over it
      await p.js(`(() => {
        const s = window.__back = { t0: 0, domMs: -1, paintMs: -1, vt: 0, done: false }
        let active = false
        const start = document.startViewTransition?.bind(document)
        if (start) document.startViewTransition = cb => { s.vt++; active = true; const t = start(cb); t.finished.finally(() => { active = false }); return t }
        const onAll = () => !!document.querySelector('.shell:not(.shell--widget) .browse-grid .browse-item')
        const frame = () => {
          const t = +(performance.now() - s.t0).toFixed(1), here = onAll()
          if (here && s.domMs < 0) s.domMs = t
          if (here && !active) { s.paintMs = t; s.done = true; return }
          if (t > 8000) { s.done = true; return }
          requestAnimationFrame(frame)
        }
        addEventListener('keydown', () => { s.t0 = performance.now(); requestAnimationFrame(frame) }, { capture: true, once: true })
      })()`)
      await press(p, '.wp-top a[href="/"]')
      await p.waitFor('window.__back.done', 15000)
      runs.push(await p.js<{ domMs: number; paintMs: number; vt: number }>('({ domMs: window.__back.domMs, paintMs: window.__back.paintMs, vt: window.__back.vt })'))
      await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    }
    const paint = runs.map(r => r.paintMs), dom = runs.map(r => r.domMs)
    console.log(`  time back-to-ALL ${W} ${rate}×: painted ${runs.length ? median(paint) : -1} ms (runs ${paint.join(', ')}), in the page ${runs.length ? median(dom) : -1} ms, view transitions ${runs.map(r => r.vt).join(', ')}`)
    check(`back-time:${W}@${rate}x`, runs.length === 3 && paint.every(ms => ms >= 0), `${runs.length} of 3 runs timed; painted ${paint.join(', ')} ms`)
    if (rate === 1) check(`back-swap:${W}`, runs.length > 0 && runs.every(r => r.vt === 0), `view transitions on Back to ALL: ${runs.map(r => r.vt).join(', ') || 'no runs'}; want none`)
  }
}

/** #724: a category by keyboard, its chips, a board inside it, and a card from it, with Back to the category each time. */
async function categoryPath(p: Page, W: number) {
  console.log(`\nCategories (${W})`)
  const c = categories[0], url = `/${c.id}/`
  await p.cdp('Page.navigate', { url: base })
  await settle(p); await sleep(800)
  // ALL is the tablist's one Tab stop; ArrowRight moves focus along without opening anything, Enter opens
  await p.js(`document.querySelector('.board-group-tabs [aria-selected="true"]').focus({ preventScroll: true })`)
  await key(p, 'ArrowRight'); await sleep(200)
  const focused = await p.js<string>(`document.activeElement?.dataset.category ?? ''`)
  check(`cat-arrow@${W}`, focused === c.id && await here(p) === '/', `focus on ${focused || 'nothing'} at ${await here(p)}; want ${c.id} at /`)
  await key(p, 'Enter')
  const v = await settle(p)
  check(`cat-open@${W}`, v === `EXPLORE:@${c.id}` && await here(p) === url, `${v || 'nothing'} at ${await here(p)}; want EXPLORE:@${c.id} at ${url}`)
  const shown = await p.js<{ chips: string[]; heads: string[]; title: string }>(`({ chips: [...document.querySelectorAll('.board-tabs [data-board]')].map(e => e.dataset.board),
    heads: [...document.querySelectorAll('.category-head a')].map(e => e.getAttribute('href')), title: document.title })`)
  const want = c.boards.join(',')
  check(`cat-chips@${W}`, shown.chips.join(',') === want && shown.heads.join(',') === c.boards.map(b => `/${b}/`).join(','),
    `chips ${shown.chips.join(',') || 'none'}, headings ${shown.heads.join(',') || 'none'}; want ${want}`)
  // a subcategory: Enter on its chip opens the board, with the category still the open tab
  const sub = c.boards[1]
  await press(p, `.board-tabs [data-board="${sub}"]`)
  const vs = await settle(p)
  const open = await p.js<string>(`document.querySelector('.board-group-tabs [aria-selected="true"]')?.dataset.category ?? ''`)
  check(`cat-sub@${W}`, vs === `EXPLORE:${sub}` && open === c.id && await here(p) === `/${sub}/`, `${vs || 'nothing'} at ${await here(p)}, open tab ${open || 'none'}; want EXPLORE:${sub} under ${c.id}`)
  await step(p, -1)
  check(`cat-sub-back@${W}`, await settle(p) === `EXPLORE:@${c.id}` && await here(p) === url, `${await p.js<string>(VIEW) || 'nothing'} at ${await here(p)}`)
  await sleep(1200)
  for (const how of W > 760 ? ['pill', 'back', 'esc'] as const : ['pill', 'back'] as const) {
    await p.js('window.scrollTo({ top: Math.min(1800, document.documentElement.scrollHeight - innerHeight - 200), behavior: "instant" })'); await sleep(800)
    const y = await p.js<number>('Math.round(scrollY)')
    const slug = await p.js<string>(`[...document.querySelectorAll('.browse-item .dot-card-row-open')].find(e => { const r = e.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 120 })?.closest('.browse-item').dataset.slot ?? ''`)
    if (!slug || y < 400) { check(`cat-card:${how}@${W}`, false, `nothing to open far down (scrollY ${y}, slot ${slug || 'none'})`); continue }
    await press(p, `.browse-item[data-slot="${slug}"] .dot-card-row-open`)
    const opened = await settle(p), top = await cardAtTop(p)
    check(`cat-card:${how}@${W}`, opened === `widget:${slug}` && top.ok, `${opened || 'nothing'} at ${top.said}, opened at ${y}; want widget:${slug} at the top`)
    if (how === 'pill') await press(p, `.wp-top a[href="${url}"]`); else await step(p, -1)
    const back = await settle(p)
    await sleep(1500)
    const at = await p.js<number>('Math.round(scrollY)')
    check(`cat-back:${how}@${W}`, back === `EXPLORE:@${c.id}` && await here(p) === url && Math.abs(at - y) <= 40, `${back || 'nothing'} at ${await here(p)}; scrollY ${at}, left at ${y}`)
  }
}

if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const { check, done } = knownChecker(KNOWN, 'nav')
// desktop first: touch emulation leaves `pointer: coarse` behind
if (runs('routes') || runs('history') || runs('tabs') || runs('tabs-desktop')) {
  const desk = await launch(1440, 900)
  try {
    await desk.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    if (runs('routes')) await routes(desk)
    if (runs('history')) await history(desk)
    if (runs('tabs') || runs('tabs-desktop')) { console.log('\nTab order (1440)'); await tabs(desk, 1440, 900) }
  } finally {
    await desk.close()
  }
}
if (runs('back-all') || runs('categories') || runs('back-time')) {
  const desk = await launch(1280, 900)
  try {
    await desk.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
    if (runs('back-all')) await backAll(desk, 1280)
    if (runs('categories')) await categoryPath(desk, 1280)
    if (runs('back-time')) await backTime(desk, 1280)
  } finally {
    await desk.close()
  }
}
if (runs('sheets') || runs('tabs') || runs('tabs-phone') || runs('back-all') || runs('categories') || runs('top') || runs('back-time')) {
  const phone = await launch(390, 844)
  try {
    await phone.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await phone.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    if (runs('sheets')) await sheets(phone)
    if (runs('back-all')) await backAll(phone, 390)
    if (runs('categories')) await categoryPath(phone, 390)
    if (runs('top')) await startsAtTop(phone, 390)
    if (runs('back-time')) await backTime(phone, 390)
    if (runs('tabs') || runs('tabs-phone')) { console.log('\nTab order (390)'); await tabs(phone, 390, 844) }
  } finally {
    await phone.close()
  }
}
done()
process.exit(0)
