/**
 * ALL probe (#315, was BROWSE #182) in headless Chrome over CDP (scripts/lib/cdp.ts), as a visitor sees it (MAKE and
 * the lab off):
 *  - `/` is EXPLORE's ALL: the ALL chip is pressed, the header and the phone tab bar offer EXPLORE and no BROWSE, MAKE
 *    or LAB, and the page keeps the site's title with `/` as its canonical; `/browse/` lands there too;
 *  - ALL lists every card in the order of the day (#689; a visitor's page, so not the probes' fixed order): the grid
 *    names its day, and its first cards are the ones src/components/browse/order.ts deals for that day; Back from a
 *    card keeps that order. It mounts only the cards near the screen, and unmounts the top ones after a scroll to the
 *    bottom;
 *  - paging (#691): ALL opens on one page of whole rows with SHOW MORE under it (`SHOW MORE · 24 OF 282`), the footer a
 *    few screens down; SHOW MORE by keyboard adds a page and moves focus to the first new card; a card opened from page
 *    two and Back bring back both pages and the scroll; SHOW MORE until it goes lists every card. The probe prints the
 *    DOM element count and the JS heap on the first page and with every card listed, at 1280 and on a 390 phone;
 *  - a shared query (`?tag=&q=`) opens filtered, BROWSE's old `?in=<board>` opens that board, a hostile query is
 *    cleaned, typing updates the URL and the polite count; the filters are labelled and reachable with Tab;
 *  - the row under a card: Open (a link to its page), Copy link and More, named for the card and with tooltips; Open
 *    goes to the card's page and Back returns to ALL; a board link opens the board; Copy link says Copied (and the
 *    polite toast says so); a board's row has no name, only the icons;
 *  - no horizontal overflow at 390, 768, 1280 and 1920, in the dark and light schemes and a second accent.
 *  - the row under a card adds at most 24 px under it (32 where touch rules apply) and every action in it is a 24 × 24 target or more.
 *  - "Copied" (Copy link's bubble) overlaps no card, at LARGE, at the compact grid and on a phone.
 *  - the slots far from the screen are skipped and sized exactly (#707, ./browse-skip.ts): a scroll to the end never
 *    jumps or shifts, Tab reaches the last card, and Back from a card far down lands on it, at 1280, 390 and with a mouse;
 *    a category page's too (/dashboards/, #794), at 390 and with a mouse.
 *  - Copy link on a card ALL hasn't mounted (#353) copies the shared link (the theme opt-in, a pond's day) and the
 *    toast says "link copied"; a refused write says "copy failed" with the link, and LINK shows no check.
 * `--shots <dir>` saves the PR screenshots there; 3× close-ups of a card's row (rest, hover, focus, copied, More open, and
 * copied at the compact grid on a desktop and a phone) go there too, or to `.snapshots/card-row/`.
 *
 * Needs a build: `npx vite build`, then `npx tsx scripts/site/browse-browser.ts [--shots <dir>]` (it serves dist/).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, serveDist, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { catalog } from '../../src/widgets/catalog'
import { FEATURED, ROWS as CARDS, rowsAt } from '../../src/components/browse/data'
import { releases } from '../../src/changelog'
import { tagSince } from '../../src/widgets/fresh'
import { dailyOrder } from '../../src/components/browse/order'
import { dayNumber } from '../../src/site/daily'
import { pageSize } from '../../src/components/browse/paging'
import { categorySkip, skipChecks } from './browse-skip'

const { assert, done } = checker('browse')
const args = process.argv.slice(2), shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : undefined
if (shots) mkdirSync(shots, { recursive: true })
const ALL = catalog.length

/** The intro note hidden, so the shots show the page itself (MAKE and the lab are off through `launch`'s flags). */
async function quiet(p: Page, base: string) {
  await p.cdp('Page.navigate', { url: `${base}robots.txt` }); await sleep(300)
  await p.js(`localStorage.setItem('dot480:intro', 'off'), 1`)
}
/** ALL's paging as shown: cards listed, the grid's columns, SHOW MORE's text (none once every card shows), where the
 * footer starts in screens, and the scroll. */
type Paged = { n: number; cols: number; more: string | null; footer: number; y: number }
const paged = (p: Page) => p.js<Paged>(`(() => { const g = document.querySelector('.browse-grid'), m = document.querySelector('.browse-more .pill-btn'), f = document.querySelector('footer.bottom')
  return { n: document.querySelectorAll('.browse-item').length, cols: g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
    more: m ? m.textContent.replace(/\\s+/g, ' ').trim() : null, footer: f ? Math.round((f.getBoundingClientRect().top + scrollY) / innerHeight * 10) / 10 : -1, y: Math.round(scrollY) } })()`)
/** SHOW MORE by script until it goes (at most `max` presses); the cards listed after. */
async function showAll(p: Page, max = 40) {
  for (let i = 0; i < max && await p.js<boolean>(`!!document.querySelector('.browse-more .pill-btn')`); i++) { await p.js(`document.querySelector('.browse-more .pill-btn').click(), 1`); await sleep(120) }
  await sleep(600)
  return paged(p)
}
/** Enter on the focused control, with its text: a keyDown without it doesn't activate a button or follow a link. */
async function enter(p: Page) {
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await sleep(120)
}
const mb = (b?: number) => (b ? (b / 1048576).toFixed(1) : '?')
/** The cost of ALL as it stands (#691), printed for the CI log: elements in the document and the JS heap after a GC, at
 * the top of the page once the window of mounted cards settles. */
async function measure(p: Page, label: string) {
  await p.js(`window.scrollTo({ top: 0, behavior: 'instant' }), 1`); await sleep(1500)
  await p.cdp('HeapProfiler.collectGarbage').catch(() => null); await sleep(300)
  const heap = (await p.cdp('Runtime.getHeapUsage').catch(() => null))?.result?.usedSize as number | undefined
  const m = await p.js<{ items: number; nodes: number; mounted: number }>(`({ items: document.querySelectorAll('.browse-item').length, nodes: document.getElementsByTagName('*').length,
    mounted: document.querySelectorAll('.browse-item > .dot-card:not(.browse-ghost)').length })`)
  console.log(`measure (#691): ALL ${label}: ${m.items} cards listed, ${m.mounted} mounted, ${m.nodes} elements, JS heap ${mb(heap)} MB`)
  return { ...m, heap }
}
const open = async (p: Page, url: string) => { await p.cdp('Page.navigate', { url }); return p.waitFor(`!!document.querySelector('.browse-count')`, 30000) }
const count = (p: Page) => p.js<string>(`document.querySelector('.browse-count')?.textContent ?? ''`)
const mountedCards = (p: Page) => p.js<number>(`document.querySelectorAll('.browse-item > .dot-card:not(.browse-ghost)').length`)
const shot = async (p: Page, name: string) => { if (shots) await p.shot(join(shots, `${name}.png`)) }
const ROWS = shots ?? join('.snapshots', 'card-row')
mkdirSync(ROWS, { recursive: true })
/** Copy link on a slot by script, with the clipboard copying (`ok`) or refusing: what was copied, what the toast and LINK say. */
const rowCopy = (p: Page, slot: string, ok: boolean) => p.js<{ mounted: boolean; copied: string[]; toast: string; check: boolean; want: string }>(`(async () => {
  const c = navigator.clipboard, own = c.writeText, copied = [], s = document.querySelector(${JSON.stringify(slot)}), d = document.documentElement.dataset
  c.writeText = ${ok ? 't => (copied.push(t), Promise.resolve())' : "() => Promise.reject(new DOMException('denied', 'NotAllowedError'))"}
  const mounted = !!s.querySelector('.dot-card:not(.browse-ghost)')
  s.querySelector('.dot-card-row-link').click()
  await new Promise(r => setTimeout(r, 400))
  c.writeText = own
  const want = new URL('/widget/' + s.dataset.slot + '/', location.origin); want.searchParams.set('theme', d.scheme + '_' + d.accent)
  if (s.dataset.slot.startsWith('pond-')) want.searchParams.set('day', (n => n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'))(new Date()))
  return { mounted, copied, toast: document.querySelector('.pal-toast')?.textContent ?? '', check: s.querySelector('.dot-card-row-link').classList.contains('copied'), want: want.href }
})()`)
/** A 3× close-up of a slot's foot: the card's last 48 px, its row, and its MORE menu when open. */
async function rowShot(p: Page, name: string, slot: string) {
  const r = await p.js<{ x: number; y: number; w: number; h: number }>(`(() => { const s = document.querySelector(${JSON.stringify(slot)}), c = s.querySelector('.dot-card').getBoundingClientRect(),
    b = s.getBoundingClientRect(), m = s.querySelector('.dot-card-menu')?.getBoundingClientRect(), bottom = Math.max(b.bottom, m ? m.bottom : 0)
    return { x: Math.max(0, b.left - 8), y: c.bottom - 48 + scrollY, w: b.width + 16, h: bottom - c.bottom + 48 + 48 } })()`)
  const res = await p.cdp('Page.captureScreenshot', { format: 'png', clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 3 } })
  writeFileSync(join(ROWS, `${name}.png`), Buffer.from(res.result.data, 'base64'))
}
/** The first slot's row at rest, under the pointer (Open's tooltip), with keyboard focus on Open, after Copy link, and
 * with More open (once the "Copied" note is gone). */
async function rowStates(p: Page, name: string, slot: string) {
  await p.js(`document.querySelector(${JSON.stringify(slot)}).scrollIntoView({ block: 'center' }), document.activeElement?.blur(), 1`)
  await p.mouse('mouseMoved', 2, 2); await sleep(400); await rowShot(p, `${name}-rest`, slot)
  const o = await p.js<{ x: number; y: number }>(`(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))(document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-open').getBoundingClientRect())`)
  await p.mouse('mouseMoved', o.x, o.y, 0); await sleep(1500)
  console.log(`card row hover (${name}): tooltip opacity ${await p.js<string>(`getComputedStyle(document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-open'), '::after').opacity`)}`)
  await rowShot(p, `${name}-hover`, slot)
  await p.mouse('mouseMoved', 2, 2, 0); await p.key('Shift', 'ShiftLeft', 16)
  await p.js(`document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-open').focus(), 1`); await sleep(400); await rowShot(p, `${name}-focus`, slot)
  const copied = await copyLink(p, slot); await rowShot(p, `${name}-copied`, slot)
  await p.mouse('mouseMoved', 2, 2, 0); await sleep(2600)
  await p.js(`document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-more').click(), 1`); await sleep(400); await rowShot(p, `${name}-more`, slot)
  await p.key('Escape', 'Escape', 27); await sleep(150)
  return copied
}
/** A real click on the slot's Copy link (the clipboard allowed): what its tooltip, its icon and the site's polite toast say. */
async function copyLink(p: Page, slot: string) {
  await p.cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(base).origin }).catch(() => null)
  const l = await p.js<{ x: number; y: number }>(`(r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))(document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-link').getBoundingClientRect())`)
  await p.mouse('mouseMoved', l.x, l.y, 0); await p.mouse('mousePressed', l.x, l.y); await p.mouse('mouseReleased', l.x, l.y); await sleep(500)
  // `hits`: the cards the "Copied" bubble (Copy link's ::after) overlaps, its own included (it used to hang over the next row)
  return p.js<{ tip: string | null; check: boolean; toast: string; live: string | null; shown: boolean; hits: number; box: number[] }>(`(() => { const b = document.querySelector(${JSON.stringify(slot)}).querySelector('.dot-card-row-link'), t = document.querySelector('.pal-toast')
    const a = getComputedStyle(b, '::after'), r = b.getBoundingClientRect(), right = r.right - parseFloat(a.right), top = r.top + parseFloat(a.top), box = [right - parseFloat(a.width), top, right, top + parseFloat(a.height)]
    const hits = [...document.querySelectorAll('.dot-card')].map(c => c.getBoundingClientRect()).filter(c => c.left < box[2] - .5 && c.right > box[0] + .5 && c.top < box[3] - .5 && c.bottom > box[1] + .5).length
    return { tip: b.dataset.tip ?? null, check: b.classList.contains('copied'), toast: t?.textContent ?? '', live: t?.getAttribute('aria-live') ?? null, shown: a.visibility === 'visible', hits, box: box.map(Math.round) } })()`)
}
/** What the row costs: the px it adds under the card (at most 24, or 32 where touch rules apply: ALL's old caption), and any action under 24 × 24. */
const rowSize = (p: Page, slot: string) => p.js<{ added: number; max: number; small: string[] }>(`(() => { const s = document.querySelector(${JSON.stringify(slot)}), c = s.querySelector('.dot-card').getBoundingClientRect(), r = s.querySelector('.dot-card-row').getBoundingClientRect()
  return { added: Math.round(r.bottom - c.bottom), max: matchMedia('(hover: none), (pointer: coarse)').matches ? 32 : 24, small: [...s.querySelectorAll('.dot-card-row a, .dot-card-row > button')].filter(e => e.getClientRects().length).map(e => [e.textContent, e.getBoundingClientRect()]).filter(([, b]) => b.width < 24 || b.height < 24).map(([t, b]) => t + ' ' + Math.round(b.width) + '×' + Math.round(b.height)) } })()`)

const { url: base, stop } = await serveDist(4327)
const p = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false })
try {
  await quiet(p, base)
  // the share-link opt-in (THEME › share links) on: a copied link carries the theme (#353)
  await p.js(`localStorage.setItem('dot480:share-theme', '1'), 1`)
  assert('browse: / opens ALL', await open(p, base))
  await p.waitFor(`document.querySelectorAll('.browse-item > .dot-card:not(.browse-ghost)').length > 2`, 20000); await sleep(1500)
  const head = await p.js<{ tabs: string[]; title: string; canonical: string; lab: boolean; chip: string | null; first: string[]; day: string }>(`({ tabs: [...document.querySelectorAll('.view-tabs [role=tab]')].map(t => t.textContent), title: document.title,
    canonical: document.querySelector('link[rel=canonical]')?.href ?? '', lab: !!document.querySelector('.topbar a[href="/lab/"]'),
    chip: document.querySelector('.board-group-tabs [data-board="all"]')?.getAttribute('aria-current') ?? null, first: [...document.querySelectorAll('.browse-item')].slice(0, ${FEATURED.length}).map(li => li.dataset.slot),
    day: document.querySelector('.browse-grid')?.dataset.day ?? '' })`)
  assert('browse: the header has EXPLORE, selected here, and no BROWSE, MAKE or LAB', head.tabs.includes('EXPLORE') && !head.tabs.includes('BROWSE') && !head.tabs.includes('MAKE') && !head.lab
    && await p.js<boolean>(`document.querySelector('#tab-EXPLORE')?.getAttribute('aria-selected') === 'true'`), head.tabs.join(' '))
  // a visitor's ALL deals the order of the day (#689): the grid names its local day, and opens on that day's cards
  const day = Number(head.day), want = dailyOrder(CARDS, day).slice(0, FEATURED.length).map(r => r.slug)
  assert('browse: the ALL chip is the current page and ALL opens on the order of the day', head.chip === 'page' && Math.abs(day - dayNumber(new Date())) <= 1 && head.first.join() === want.join(),
    `${head.chip} | day ${head.day} | ${head.first.join()} (want ${want.join()})`)
  assert('browse: / keeps the site title and its own canonical', /^Matrix/i.test(head.title) && new URL(head.canonical).pathname === '/', `${head.title} | ${head.canonical}`)
  // picker and view navigation are real links (#540): ALL and each category tab (#724) carry their page's URL for
  // crawlers and new tabs; ALL has no boards row
  const links = await p.js<{ chips: number; bad: string[]; rows: number; tabs: string[] }>(`(() => {
    const chips = [...document.querySelectorAll('.board-group-tabs a[role=tab]')], path = a => new URL(a.href, location.href).pathname
    return { chips: chips.length, bad: chips.filter(a => path(a) !== (a.dataset.board === 'all' ? '/' : '/' + a.dataset.category + '/')).map(a => a.textContent),
      rows: document.querySelectorAll('.board-picker .board-tabs').length, tabs: [...document.querySelectorAll('.view-tabs a[role=tab]')].map(a => a.textContent + ' ' + path(a)) } })()`)
  assert('browse: ALL and every category tab link their page (ALL to /), ALL shows no boards row, and the view tabs link their views (#540, #724)',
    links.chips === 8 && !links.bad.length && links.rows === 0 && links.tabs.includes('EXPLORE /') && links.tabs.includes('ABOUT /about/'), JSON.stringify(links))
  // paging (#691): one page of whole rows, SHOW MORE under it with the count, the footer a few screens down
  const first = await paged(p), page = Math.min(ALL, pageSize(first.cols))
  assert(`browse: ALL opens on one page (${page} cards at ${first.cols} columns) and counts all ${ALL}`, first.n === page && first.n % first.cols === 0 && (await count(p)) === `${ALL} cards`, `${first.n} listed, ${await count(p)}`)
  assert('browse: SHOW MORE says how many of how many', first.more === `SHOW MORE · ${page} OF ${ALL}`, String(first.more))
  const name = await p.js<string>(`document.querySelector('.browse-more .pill-btn').getAttribute('aria-label') ?? ''`)
  assert('browse: SHOW MORE\'s name is its visible words (no aria-label over them)', !name, name)
  assert('browse: the footer starts within 8 screens at 1280', first.footer > 0 && first.footer <= 8, `${first.footer} screens down`)
  console.log(`paging: ${page} cards a page at ${first.cols} columns; the footer starts ${first.footer} screens down at 1280`)
  const near = await mountedCards(p)
  assert('browse: only the cards near the screen are mounted', near > 0 && near <= 24, `${near} mounted of ${ALL}`)
  await shot(p, 'browse-1280')
  await p.js(`document.querySelector('.topbar').scrollIntoView(), 1`); await shot(p, 'header-1280')
  await p.js(`document.querySelector('.browse-more').scrollIntoView({ block: 'center' }), 1`); await sleep(400); await shot(p, 'show-more-1280')
  const before = await measure(p, 'first page @1280')
  // SHOW MORE by keyboard: a page more, focus on the first new card's Open
  await p.js(`document.querySelector('.browse-more .pill-btn').focus(), 1`)
  await enter(p); await sleep(600)
  const two = await paged(p)
  const focus = await p.js<{ slot: string; open: boolean; index: number; seen: boolean }>(`(() => { const a = document.activeElement, li = a?.closest('.browse-item'), r = a?.getBoundingClientRect()
    return { slot: li?.dataset.slot ?? '', open: !!a?.classList.contains('dot-card-row-open'), index: li ? [...li.parentElement.children].indexOf(li) : -1, seen: !!r && r.top >= 0 && r.bottom <= innerHeight } })()`)
  assert('browse: SHOW MORE adds a page', two.n === Math.min(ALL, 2 * page) && two.more === (two.n < ALL ? `SHOW MORE · ${two.n} OF ${ALL}` : null), `${two.n} listed, ${two.more}`)
  assert('browse: SHOW MORE by keyboard moves focus to the first new card\'s Open, in view', focus.open && focus.index === page && focus.seen, JSON.stringify(focus))
  // a card on page two, then Back: both pages and the scroll come back
  const nth = `.browse-item:nth-child(${page + 2})`
  await p.js(`document.querySelector('${nth}').scrollIntoView({ block: 'center' }), 1`); await sleep(800)
  const slots = `[...document.querySelectorAll('.browse-item')].map(li => li.dataset.slot).join()`
  const left = await paged(p), far = await p.js<string>(`document.querySelector('${nth}').dataset.slot`), leftOrder = await p.js<string>(slots)
  await p.js(`document.querySelector('${nth} .dot-card-row-open').focus(), 1`)
  await enter(p)
  assert('browse: a card on page two opens its page', await p.waitFor(`location.pathname === '/widget/${far}/' && !!document.querySelector('.wp')`, 15000), await p.js<string>('location.href'))
  await sleep(600)
  await p.js('history.back(), 1')
  await p.waitFor(`location.pathname === '/' && !!document.querySelector('.browse-count')`, 15000); await sleep(1800)
  const back = await paged(p), backOrder = await p.js<string>(slots)
  assert('browse: Back from a card on page two brings back both pages, the same order and the scroll', back.n === left.n && back.more === left.more && backOrder === leftOrder && Math.abs(back.y - left.y) <= 40,
    `${back.n} listed (was ${left.n}), ${backOrder === leftOrder ? 'same order' : 'another order'}, scrollY ${back.y} (left at ${left.y})`)
  // SHOW MORE until it goes: every card, and no button
  const every = await showAll(p)
  assert(`browse: SHOW MORE until it goes lists all ${ALL} cards`, every.n === ALL && every.more === null, `${every.n} listed, ${every.more}`)
  const whole = await measure(p, 'every card @1280')
  console.log(`measure (#691) @1280: first page ${before.nodes} elements, ${mb(before.heap)} MB; every card ${whole.nodes} elements, ${mb(whole.heap)} MB`)
  await skipChecks(p, assert, '1280', enter, true)
  // a scroll to the bottom: the top cards leave, the bottom ones come, the total stays bounded
  const t0 = Date.now()
  for (let y = 0; y < 80 && await p.js<boolean>('innerHeight + scrollY < document.documentElement.scrollHeight - 4'); y++) { await p.js(`window.scrollBy(0, innerHeight * 1.2), 1`); await sleep(60) }
  await sleep(1500)
  const after = await p.js<{ first: boolean; last: boolean; n: number }>(`(() => { const s = [...document.querySelectorAll('.browse-item')]; const card = li => !!li.querySelector('.dot-card:not(.browse-ghost)'); return { first: card(s[0]), last: card(s.at(-1)), n: s.filter(card).length } })()`)
  assert('browse: after scrolling to the bottom the first card is unmounted, the last one mounted, and the count stays small', !after.first && after.last && after.n <= 30, `${JSON.stringify(after)} in ${Date.now() - t0} ms`)

  // #353: Copy link on a card that isn't mounted takes the site's one path: the shared link and the toast; a refused
  // write says "copy failed" with the link. A pond card's link carries its day
  {
    const first = await rowCopy(p, '.browse-item:nth-child(1)', true)
    await p.shot(join(ROWS, 'copy-link-copied.png'))
    assert("browse: Copy link on a card ALL hasn't mounted copies its shared link (the theme opt-in) and the toast says link copied",
      !first.mounted && first.copied.length === 1 && first.copied[0] === first.want && first.toast === 'link copied' && first.check, JSON.stringify(first))
    const failed = await rowCopy(p, '.browse-item:nth-child(2)', false)
    await p.shot(join(ROWS, 'copy-link-failed.png'))
    assert('browse: a refused copy says "copy failed" with the link, and LINK shows no check',
      !failed.mounted && failed.toast === `copy failed: ${failed.want}` && !failed.check, JSON.stringify(failed))
    const pond = await p.js<number>(`[...document.querySelectorAll('.browse-item')].findIndex(s => s.dataset.slot.startsWith('pond-')) + 1`)
    const koi = pond ? await rowCopy(p, `.browse-item:nth-child(${pond})`, true) : undefined
    assert("browse: a pond card's copied link carries the day", !!koi && koi.copied[0] === koi.want && /[?&]day=\d{4}-\d{2}-\d{2}$/.test(koi.want), JSON.stringify(koi))
  }
  assert('browse: no page errors so far', !p.logs.length, p.logs.slice(0, 3).join(' | '))

  // a shared, filtered link; BROWSE's old page and its board filter
  await open(p, `${base}browse/?tag=clock&skin=crt`); await sleep(800)
  assert('browse: /browse/?tag= lands on / with the filter kept', await p.js<string>('location.pathname') === '/' && /tag=clock/.test(await p.js<string>('location.search')) && / of /.test(await count(p)), await p.js<string>('location.href'))
  await p.cdp('Page.navigate', { url: `${base}browse/?in=watch` })
  assert('browse: BROWSE\'s old ?in=<board> opens that board', await p.waitFor(`location.pathname === '/watch/' && !!document.querySelector('.board-grid .dot-card')`, 20000), await p.js<string>('location.href'))
  await open(p, `${base}?tag=clock`); await p.waitFor(`document.querySelectorAll('.browse-item > .dot-card:not(.browse-ghost)').length > 0`, 15000); await sleep(1500)
  await shot(p, 'browse-filtered-1280')
  p.logs.length = 0
  await open(p, `${base}?in=%3Cimg%20src%3Dx%3E&tag=%22%3E&q=%E0%A4%A%00ring`); await sleep(800)
  const hostile = await p.js<{ tag: string; q: string; url: string }>(`({ tag: document.querySelector('.browse-field select').value, q: document.querySelector('.browse-field input').value, url: location.pathname + location.search })`)
  assert('browse: a hostile query is cleaned (unknown board and tag dropped, control characters gone) without errors', !hostile.tag && ![...hostile.q].some(c => c < ' ' || c === '<') && !/%3C|in=/.test(hostile.url) && !p.logs.length, JSON.stringify(hostile))

  // typing: the URL and the polite count follow
  await open(p, base)
  await p.js(`document.querySelector('.browse-field input').focus(), 1`)
  await p.cdp('Input.insertText', { text: 'ring' }); await sleep(700)
  const typed = await p.js<{ url: string; live: string | null; role: string | null; n: string }>(`({ url: location.search, role: document.querySelector('.browse-count').getAttribute('role'), live: document.querySelector('.browse-count').getAttribute('aria-live'), n: document.querySelector('.browse-count').textContent })`)
  assert('browse: search writes ?q= and the count is a polite status', /q=ring/.test(typed.url) && typed.role === 'status' && / of /.test(typed.n), JSON.stringify(typed))
  const labels = await p.js<string[]>(`[...document.querySelectorAll('.browse-tools input, .browse-tools select')].map(e => e.labels?.[0]?.querySelector('span')?.textContent ?? '')`)
  assert('browse: search and tag are labelled (the board chips above are the board filter)', labels.join(',') === 'SEARCH,TAG', labels.join(','))
  await p.key('Tab', 'Tab', 9); const f1 = await p.js<string>(`document.activeElement.closest('label')?.textContent.slice(0, 3) ?? document.activeElement.tagName`)
  assert('browse: Tab goes from the search to TAG', f1 === 'TAG', f1)

  // card actions: the row's Open opens its page, Back → ALL again; a board link opens the board
  await open(p, `${base}?tag=clock`); await p.waitFor(`!!document.querySelector('.browse-item .dot-card-row-open') && !!document.querySelector('.browse-item .dot-card')`, 15000); await sleep(600)
  const slug = await p.js<string>(`document.querySelector('.browse-item').dataset.slot`)
  const row = await p.js<{ open: string; link: string; name: string; more: string; href: string; tips: string[] }>(`(r => ({ open: r.querySelector('.dot-card-row-open').getAttribute('aria-label'), name: r.querySelector('.dot-card-row-name').textContent,
    link: r.querySelector('.dot-card-row-link').getAttribute('aria-label'), more: r.querySelector('.dot-card-row-more').getAttribute('aria-label'), href: new URL(r.querySelector('.dot-card-row-open').href).pathname,
    tips: [...r.querySelectorAll('[data-tip]')].map(e => e.dataset.tip) }))(document.querySelector('.browse-item .dot-card-row'))`)
  assert('browse: the row names its card: Open (a link to its page), Copy link and More say whose, each with a tooltip',
    row.open === `Open ${row.name}` && row.link === `Copy link to ${row.name}` && row.more === `More for ${row.name}` && row.href === `/widget/${slug}/` && row.tips.join() === 'Open,Copy link,More', JSON.stringify(row))
  // card tags (#498): ?tag=new lists only NEW cards, NEW leads the TAG menu, each row shows NEW and its Open says it.
  // A release can add no card (0.26), and then no card is NEW at the build's floor: NEW leaves the menu, as UPDATED does
  // (#524), and ?tag=new lists every card. The floor is the build's, from src/changelog.ts as vite.config.ts reads it
  const anyNew = rowsAt(tagSince(releases.map(r => r.version))).some(r => r.tags.includes('new'))
  await open(p, `${base}?tag=new`); await p.waitFor(`!!document.querySelector('.browse-item .dot-card-row-open')`, 15000)
  const fresh = await p.js<{ n: number; tags: string[]; open: string; name: string; opt: string; opts: string[] }>(`(() => { const items = [...document.querySelectorAll('.browse-item')], r = items[0].querySelector('.dot-card-row')
    return { n: items.length, tags: items.map(i => i.querySelector('.card-tag')?.textContent ?? ''), open: r.querySelector('.dot-card-row-open').getAttribute('aria-label'), name: r.querySelector('.dot-card-row-name').textContent,
      opt: document.querySelector('.browse-field select option:nth-child(2)')?.textContent ?? '',
      opts: [...document.querySelectorAll('.browse-field select option')].map(o => o.textContent ?? '') } })()`)
  if (anyNew) assert('browse: ?tag=new lists only NEW cards, each tagged NEW, and Open says it after the name', fresh.n > 0 && fresh.tags.every(t => t === 'NEW') && fresh.open === `Open ${fresh.name}, new` && /^NEW \(\d+\)$/.test(fresh.opt), JSON.stringify(fresh))
  else assert('browse: with no NEW card at the floor, TAG has no NEW and ?tag=new lists every card, none tagged NEW', fresh.n > 0 && !fresh.tags.includes('NEW') && !fresh.opts.some(o => /^NEW /.test(o)), JSON.stringify({ ...fresh, tags: undefined }))
  await open(p, `${base}?tag=clock`); await p.waitFor(`!!document.querySelector('.browse-item .dot-card-row-open') && !!document.querySelector('.browse-item .dot-card')`, 15000); await sleep(600)
  // MORE opens the menu under the row (below the card, never over it); Escape closes it back onto MORE
  // the row in the middle of the screen first: near the bottom edge the menu flips above, as it should (#133 gave it a second row)
  await p.js(`(() => { const b = document.querySelector('.browse-item .dot-card-row-more'); b.scrollIntoView({ block: 'center' }); b.click(); return 1 })()`); await sleep(200)
  const menu = await p.js<{ below: boolean; focus: boolean; items: string[] }>(`(() => { const it = document.querySelector('.browse-item'), m = it.querySelector('.dot-card-menu'), c = it.querySelector('.dot-card')
    return { below: !!m && m.getBoundingClientRect().top >= c.getBoundingClientRect().bottom, focus: !!m && m.contains(document.activeElement), items: m ? [...m.querySelectorAll('[role^=menuitem]')].map(b => b.textContent) : [] } })()`)
  assert('browse: MORE opens its menu under the card, focus on its first item', menu.below && menu.focus && menu.items.includes('Download PNG'), JSON.stringify(menu))
  await p.key('Escape', 'Escape', 27); await sleep(150)
  assert('browse: Escape closes the menu back onto MORE', await p.js<boolean>(`!document.querySelector('.dot-card-menu') && !!document.activeElement?.classList.contains('dot-card-row-more')`))
  await p.js(`document.querySelector('.browse-item .dot-card-row-open').click(), 1`)
  const opened = await p.waitFor(`location.pathname === '/widget/${slug}/' && !!document.querySelector('.wp')`, 15000)
  assert('browse: a card\'s Open goes to its page, without the filters in its URL', opened && await p.js<string>('location.search') === '', await p.js<string>('location.href'))
  await p.js('history.back(), 1')
  assert('browse: Back returns to ALL with the filter', await p.waitFor(`location.pathname === '/' && /tag=clock/.test(location.search) && !!document.querySelector('.browse-count')`, 15000))
  await sleep(500)
  const boardPath = await p.js<string>(`new URL(document.querySelector('.browse-board').href).pathname`)
  await p.js(`document.querySelector('.browse-board').click(), 1`)
  assert('browse: a board link opens that board', await p.waitFor(`location.pathname === ${JSON.stringify(boardPath)} && !!document.querySelector('.board-grid .dot-card')`, 15000), await p.js<string>('location.href'))
  // a board chip (#540): a Ctrl click is the browser's (the app leaves it alone: a new tab), a plain click opens the
  // board in place, in the same document
  const chip = await p.js<{ ctrl: boolean; stayed: boolean; want: string }>(`(() => {
    window.__sameDoc = 1
    const a = [...document.querySelectorAll('.board-tabs a[data-board]')].find(x => x.dataset.board !== 'all' && !x.classList.contains('selected'))
    let ctrl = true
    addEventListener('click', e => { ctrl = e.defaultPrevented; e.preventDefault() }, { once: true })
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    const stayed = location.pathname === ${JSON.stringify(boardPath)}
    a.click()
    return { ctrl, stayed, want: new URL(a.href).pathname } })()`)
  const inPlace = await p.waitFor(`location.pathname === ${JSON.stringify(chip.want)} && window.__sameDoc === 1 && !!document.querySelector('.board-grid .dot-card')`, 15000)
  assert('browse: a Ctrl click on a board chip is left to the browser; a plain click opens the board in place (no reload)', !chip.ctrl && chip.stayed && inPlace, `${JSON.stringify(chip)} | ${await p.js<string>('location.href')}`)
  // the view tabs follow: EXPLORE links the board now open, so a new tab opens what a plain click shows (#540)
  const explore = await p.js<string>(`new URL(document.querySelector('#tab-EXPLORE').href).pathname`)
  assert('browse: after an in-place board switch, EXPLORE links that board', explore === chip.want, `${explore} | ${chip.want}`)

  // the row under each card: compact (≤ 24 px under the card), 24 px targets; close-ups on a board and on ALL
  await sleep(1200)
  const onBoard = await rowSize(p, '.board-grid > .dot-slot')
  const boardRow = await p.js<{ name: string; href: string; quiet: boolean; icons: number; open: string; right: boolean }>(`(r => { const n = r.querySelector('a.dot-card-row-name'), o = r.querySelector('.dot-card-row-open')
    return { name: n?.textContent ?? '', href: n && n.getAttribute('href') === o.getAttribute('href') ? n.getAttribute('href') : '', quiet: n?.getAttribute('aria-hidden') === 'true' && n.tabIndex === -1,
      icons: r.querySelectorAll(':scope > a > svg, :scope > button > svg').length, open: o.getAttribute('aria-label'),
      right: r.getBoundingClientRect().right - r.querySelector('.dot-card-row-more').getBoundingClientRect().right < 2 } })(document.querySelector('.board-grid > .dot-slot > .dot-card-row'))`)
  assert('browse: a board card row shows the card name as a link to its page (#540), out of the Tab order and the a11y tree (Open says whose), then the three icons on the right',
    !!boardRow.name && boardRow.href.startsWith('/widget/') && boardRow.quiet && boardRow.icons === 3 && boardRow.open.startsWith(`Open ${boardRow.name}`) && boardRow.right, JSON.stringify(boardRow))
  assert('browse: a board card row adds ≤ 24 px (32 on touch) and its actions are ≥ 24 × 24', onBoard.added <= onBoard.max && !onBoard.small.length, JSON.stringify(onBoard))
  console.log(`card row: adds ${onBoard.added} px under a board card`)
  await open(p, base); await p.waitFor(`!!document.querySelector('.browse-item > .dot-card:not(.browse-ghost)')`, 15000); await sleep(1200)
  const onAll = await rowSize(p, '.browse-item')
  assert('browse: an ALL card row adds ≤ 24 px (32 on touch) and its actions are ≥ 24 × 24', onAll.added <= onAll.max && !onAll.small.length, JSON.stringify(onAll))

  // with a mouse (a second Chrome) in parallel with the phone + width/theme sweep on `p`
  const mouseTask = (async () => {
    const m = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false, mouse: true })
    try {
      await quiet(m, base)
      await m.cdp('Page.navigate', { url: new URL(boardPath, base).href })
      await m.waitFor(`!!document.querySelector('.board-grid > .dot-slot > .dot-card canvas, .board-grid > .dot-slot > .dot-card svg')`, 20000); await sleep(1200)
      const mouse = await m.js<boolean>(`matchMedia('(hover: hover) and (pointer: fine)').matches`)
      const desk = await rowSize(m, '.board-grid > .dot-slot')
      assert('browse: with a mouse the row adds ≤ 24 px under a card and its actions are ≥ 24 × 24', mouse && desk.added <= 24 && !desk.small.length, JSON.stringify({ mouse, ...desk }))
      console.log(`card row: adds ${desk.added} px under a card with a mouse`)
      const copied = await rowStates(m, 'row-board', '.board-grid > .dot-slot')
      assert('browse: Copy link says Copied (tooltip shown, check icon) and the polite toast says link copied',
        copied.tip === 'Copied' && copied.check && copied.shown && /link copied/.test(copied.toast) && copied.live === 'polite', JSON.stringify(copied))
      // the narrowest grid (CARD SIZE compact): the bubble still clears the cards round it
      await m.js(`localStorage.setItem('dot480:cards', 's'), 1`)
      await m.cdp('Page.navigate', { url: new URL(boardPath, base).href })
      await m.waitFor(`!!document.querySelector('.board-grid > .dot-slot > .dot-card canvas, .board-grid > .dot-slot > .dot-card svg')`, 20000); await sleep(1200)
      const compact = await copyLink(m, '.board-grid > .dot-slot'); await rowShot(m, 'row-compact-copied', '.board-grid > .dot-slot')
      await m.js(`localStorage.removeItem('dot480:cards'), 1`)
      assert('browse: "Copied" overlaps no card, at LARGE and at the compact grid', copied.hits === 0 && compact.shown && compact.hits === 0, JSON.stringify({ large: copied.box, compact: compact.box, hits: [copied.hits, compact.hits] }))
      for (const theme of ['dark_signal', 'light_signal']) {
        await open(m, `${base}?theme=${theme}`); await m.waitFor(`!!document.querySelector('.browse-item > .dot-card:not(.browse-ghost)')`, 15000); await sleep(1200)
        await rowStates(m, `row-all-${theme.split('_')[0]}`, '.browse-item')
      }
      await open(m, base); await m.waitFor(`!!document.querySelector('.browse-more .pill-btn')`, 15000)
      await showAll(m); await skipChecks(m, assert, '1280 with a mouse', enter)
      await categorySkip(m, assert, '1280 with a mouse', base, enter)
      assert('browse: no page errors with a mouse', !m.logs.length, m.logs.slice(0, 3).join(' | '))
    } finally {
      await m.close()
    }
  })()

  const sweepTask = (async () => {
    // a phone at the compact grid (two cards a row, touch): "Copied" stays in the row
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await p.js(`localStorage.setItem('dot480:cards', 's'), 1`)
    await p.cdp('Page.navigate', { url: new URL(boardPath, base).href })
    await p.waitFor(`!!document.querySelector('.board-grid > .dot-slot > .dot-card canvas, .board-grid > .dot-slot > .dot-card svg')`, 20000); await sleep(1200)
    const phone = await copyLink(p, '.board-grid > .dot-slot'); await rowShot(p, 'row-phone-copied', '.board-grid > .dot-slot')
    assert('browse: on a phone at the compact grid "Copied" shows and overlaps no card', phone.shown && phone.hits === 0, JSON.stringify(phone))
    await p.js(`localStorage.removeItem('dot480:cards'), 1`)
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: false })

    // every width, two schemes and a second accent: nothing overflows sideways
    const over: string[] = []
    for (const theme of ['dark_signal', 'light_signal', 'dark_amber']) for (const [w, h] of [[390, 844], [768, 1024], [1280, 900], [1920, 1080]]) {
      await p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 })
      await open(p, `${base}?theme=${theme}&tag=ring`); await sleep(900)
      if (await p.js<boolean>('document.documentElement.scrollWidth > innerWidth + 1')) over.push(`${theme}@${w}`)
      if (theme === 'dark_signal') {
        const widths = await p.js<number[]>(`[...document.querySelectorAll('.browse-field input, .browse-field select')].map(e => Math.round(e.getBoundingClientRect().width))`)
        assert(`browse: search and tag fields are usable at ${w} (≥ 100 px wide)`, widths.length === 2 && widths.every(x => x >= 100), widths.join(', '))
      }
      if (theme === 'dark_signal' && w === 390) {
        const bar = await p.js<string[]>(`[...document.querySelectorAll('.tabbar :is(a, button)')].map(b => b.textContent.trim())`)
        assert('browse: the phone tab bar offers EXPLORE and no BROWSE or MAKE', bar.includes('EXPLORE') && !bar.includes('BROWSE') && !bar.includes('MAKE'), bar.join(' '))
        await p.js('window.scrollTo(0, 0), 1'); await sleep(600); await shot(p, 'browse-390')
      }
      if (theme === 'light_signal' && w === 1280) await shot(p, 'browse-light-1280')
    }
    assert('browse: no horizontal overflow at 390, 768, 1280 and 1920 in dark, light and a second accent', !over.length, over.join(', '))
    // a phone (#691): one page at one column, the footer a few screens down; the cost of the page and of every card
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await open(p, base); await p.waitFor(`!!document.querySelector('.browse-item > .dot-card:not(.browse-ghost)')`, 15000); await sleep(1200)
    const ph = await paged(p)
    assert('browse: on a phone ALL opens on one page and the footer starts within 10 screens', ph.n === Math.min(ALL, pageSize(ph.cols)) && ph.footer > 0 && ph.footer <= 10, JSON.stringify(ph))
    console.log(`paging: ${ph.n} cards a page at ${ph.cols} columns; the footer starts ${ph.footer} screens down at 390`)
    const phFirst = await measure(p, 'first page @390')
    await showAll(p)
    const phAll = await measure(p, 'every card @390')
    console.log(`measure (#691) @390: first page ${phFirst.nodes} elements, ${mb(phFirst.heap)} MB; every card ${phAll.nodes} elements, ${mb(phAll.heap)} MB`)
    await skipChecks(p, assert, '390', enter)
    await categorySkip(p, assert, '390', base, enter)
    assert('browse: no page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
  })()
  await Promise.all([mouseTask, sweepTask])
} finally {
  await p.close(); stop()
}
done('browse ok')
