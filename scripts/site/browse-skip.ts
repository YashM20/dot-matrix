/**
 * ALL's off-screen slots in a browser (#707, src/components/browse/Browse.css), for the ALL probe (./browse-browser.ts)
 * with every card listed, and a category page's (#794, `categorySkip`: /dashboards/, one grid per board). The browser skips the slots far from the screen (`content-visibility: auto`) and sizes each
 * from CSS alone, so:
 *  - slots far down are skipped, and `--browse-cols` is the grid's own column count;
 *  - every slot that renders is the height its skipped size said, through a scroll from the top to the end;
 *  - that scroll never jumps (each step lands where it was sent), the page's height stays put, and nothing shifts;
 *  - Tab from the last row but one reaches the last card while it is skipped, and shows it;
 *  - (`back`) a card opened from far down and Back bring the same card to the same place (#743, #769, #808).
 * scripts/verify/all-rows.ts checks the same rule without a browser.
 */
import { sleep, type Page } from '../lib/cdp'
import type { Assert } from '../lib/check'

type Pass = { cols: number; vars: number; items: number; skipped: number; worst: number; worstAt: string; jump: number; grew: number; shift: number; steps: number }

/** In the page: scroll from the top to the end in steps of most of a screen, comparing each rendered slot's height with
 * its skipped size, each step's landing with where it was sent, and the page's height before and after. */
const SCROLL = (grids: string) => String.raw`(async () => {
  // a skipped slot is visible itself: its contents are what the browser skips, so ask its card
  const shown = li => li.firstElementChild.checkVisibility({ contentVisibilityAuto: true })
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  const gs = [...document.querySelectorAll(${JSON.stringify(grids)})], g = gs[0], items = gs.flatMap(x => [...x.children])
  const skippable = items.filter(li => getComputedStyle(li).contentVisibility === 'auto')
  scrollTo({ top: 0, behavior: 'instant' }); await frame(); await new Promise(r => setTimeout(r, 300))
  let shift = 0
  const po = new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) shift += e.value })
  po.observe({ type: 'layout-shift' })
  const skipped = skippable.filter(li => !shown(li)).length
  let worst = 0, worstAt = '', jump = 0, steps = 0
  const sizes = () => { for (const li of skippable) {
    if (!shown(li)) continue
    const cs = getComputedStyle(li), want = parseFloat(cs.containIntrinsicHeight), got = li.getBoundingClientRect().height - parseFloat(cs.paddingBottom)
    const d = Math.abs(got - want); if (d > worst) { worst = d; worstAt = li.dataset.slot + ' ' + got.toFixed(1) + ' vs ' + want.toFixed(1) }
  } }
  const h0 = document.documentElement.scrollHeight
  sizes()
  while (steps < 400) {
    const from = scrollY, max = document.documentElement.scrollHeight - innerHeight
    if (from >= max - 1) break
    const to = Math.min(max, from + Math.round(innerHeight * .9))
    scrollTo({ top: to, behavior: 'instant' }); await frame(); steps++
    jump = Math.max(jump, Math.abs(scrollY - to)); sizes()
  }
  await new Promise(r => setTimeout(r, 300)); po.disconnect()
  const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length
  return { cols, vars: Number(getComputedStyle(g).getPropertyValue('--browse-cols')), items: items.length, skipped, worst, worstAt, jump, grew: document.documentElement.scrollHeight - h0, shift, steps }
})()`

/** The checks at one size (`at`, as the asserts name it), on a page with every card listed. `enter` presses Enter on the
 * focused control; `back` also opens a card from far down and comes Back. */
export async function skipChecks(p: Page, assert: Assert, at: string, enter: (p: Page) => Promise<void>, back = false, grids = '.browse > .browse-grid', page = 'ALL') {
  const s = await p.js<Pass>(SCROLL(grids), 120_000)
  console.log(`skip (#707) ${page} @${at}: ${s.skipped} of ${s.items} slots skipped at the top, ${s.cols} columns; size off by ${s.worst.toFixed(2)} px at most (${s.worstAt}); ` +
    `${s.steps} steps, landing off by ${s.jump} px, height grew ${s.grew} px, layout shift ${s.shift.toFixed(4)}`)
  assert(`browse: @${at} ${page} skips the slots far down and shares its column count`, s.skipped > 0 && s.vars === s.cols, `${s.skipped} skipped, --browse-cols ${s.vars}, ${s.cols} columns`)
  assert(`browse: @${at} ${page}: every slot renders at the height it was skipped at`, s.worst <= 1, `${s.worst.toFixed(2)} px (${s.worstAt})`)
  assert(`browse: @${at} ${page}: a scroll to the end never jumps, the page keeps its height and nothing shifts`, s.jump <= 1 && Math.abs(s.grew) <= 1 && s.shift < .01,
    `landing off by ${s.jump} px, height ${s.grew} px, shift ${s.shift.toFixed(4)}`)

  // Tab from the last row but one reaches the last card while it is skipped, and brings it into view
  await p.js(`window.scrollTo({ top: 0, behavior: 'instant' }), 1`); await sleep(400)
  const was = await p.js<boolean>(`(() => { const gs = document.querySelectorAll(${JSON.stringify(grids)}), g = gs[gs.length - 1], last = g.lastElementChild
    g.children[g.children.length - 2].querySelector('.dot-card-row-open').focus({ preventScroll: true }); return !last.firstElementChild.checkVisibility({ contentVisibilityAuto: true }) })()`)
  await p.key('Tab', 'Tab', 9); await sleep(300)
  const tab = await p.js<{ last: boolean; seen: boolean }>(`(() => { const a = document.activeElement, li = a?.closest('.browse-item'), r = a?.getBoundingClientRect()
    return { last: !!li && li === li.parentElement.lastElementChild, seen: !!r && r.bottom > 0 && r.top < innerHeight } })()`)
  assert(`browse: @${at} ${page}: Tab reaches the last card while it is skipped, and shows it`, was && tab.last && tab.seen, JSON.stringify({ skipped: was, ...tab }))
  if (!back) return

  // a card from far down, then Back: the same card at the same place
  const i = await p.js<number>(`Math.floor(document.querySelectorAll('.browse > .browse-grid > .browse-item').length * .6)`)
  const nth = `.browse > .browse-grid > .browse-item:nth-child(${i})`
  await p.js(`document.querySelector('${nth}').scrollIntoView({ block: 'center' }), 1`); await sleep(800)
  const left = await p.js<{ slot: string; top: number; y: number }>(`(() => { const li = document.querySelector('${nth}'); return { slot: li.dataset.slot, top: Math.round(li.getBoundingClientRect().top), y: Math.round(scrollY) } })()`)
  await p.js(`document.querySelector('${nth} .dot-card-row-open').focus(), 1`)
  await enter(p)
  const opened = await p.waitFor(`location.pathname === '/widget/${left.slot}/' && !!document.querySelector('.wp')`, 15000)
  await sleep(600)
  await p.js('history.back(), 1')
  await p.waitFor(`location.pathname === '/' && !!document.querySelector('.browse-count')`, 15000); await sleep(1800)
  const came = await p.js<{ slot: string; top: number; y: number }>(`(() => { const li = document.querySelector('${nth}'); return { slot: li?.dataset.slot ?? '', top: Math.round(li?.getBoundingClientRect().top ?? NaN), y: Math.round(scrollY) } })()`)
  assert(`browse: @${at} a card opened from far down ALL and Back bring it back to the same place`, opened && came.slot === left.slot && Math.abs(came.top - left.top) <= 8,
    `slot ${i} ${left.slot}: top ${left.top} then ${came.top} (${came.slot}), scrollY ${left.y} then ${came.y}`)
}

/** A category page's slots (#794): /dashboards/ (seven boards, the most cards), its rows all built, then the same scroll,
 * sizes and Tab as ALL's. Its first board's first two rows always render, so the skipped ones start below them. */
export async function categorySkip(p: Page, assert: Assert, at: string, base: string, enter: (p: Page) => Promise<void>) {
  await p.cdp('Page.navigate', { url: new URL('dashboards/', base).href })
  const built = await p.waitFor(`(() => { const s = document.querySelectorAll('.category-sub .browse-item'); return s.length > 0 && document.querySelectorAll('.category-sub .browse-item .dot-card-row-open').length === s.length })()`, 30000)
  assert(`browse: @${at} /dashboards/ builds every row`, built)
  await sleep(800)
  await skipChecks(p, assert, at, enter, false, '.category-sub > .browse-grid', '/dashboards/')
}
