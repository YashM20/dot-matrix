/**
 * The `card-open` and `card-open-d` slices of scripts/site/perf-compare.ts (#794): moves in the app, at Lighthouse's
 * phone size (412 × 823 at 1.75×, touch: `card-open`) and at 1280 × 800 with a mouse (`card-open-d`).
 *
 *   open.board.<id>  a board, settled, then a tap on the card's OPEN (the board's open runs a view transition)
 *   open.all         ALL, settled, then a tap on the first card's OPEN fully on screen (no transition: the tap's commit)
 *   open.cat         a category page (`PERF_OPEN_CATEGORY`, default /dashboards/), the same as ALL
 *   board.all        ALL, settled, then a tap on the first row's board link: the board's page
 *   back.board.<id>  open.board.<id> untimed, settled, then the card page's back pill: the board again (a view
 *                    transition), with the scroll it had and the card in view; then Forward and Back land the same way
 *   back.all         ALL scrolled 2.5 screens down, a row's card untimed, then the back pill: ALL at its scroll, the row
 *                    in view (its rows mount in batches, so the page is short at first); Forward and Back again
 *
 * Per scenario, from the tap's pointerdown: `event_ms` (Event Timing of the tap, input to the next paint; 16 means 16
 * or less), `page_ms` (the end of the first frame showing the new page), `card_ms` (the frame showing its card's first
 * draw), `rail_ms` (card pages: the frame showing the side panel), and over the 3 s after the tap the long tasks, the
 * longest and their blocking time. The longest long animation frames of the first two runs go to the notes with the
 * scripts in them and their forced layout; the first run at 4× also notes the timeline from the tap to the page:
 * stylesheets added and loaded, the view transition's steps, and the page's slow animation-frame callbacks by source.
 * `PERF_TRACE=1`: a Chrome trace of each scenario in the first `PERF_TRACE_RUNS` runs at 4×.
 */
import { sleep, type Page } from '../../lib/cdp'
import { BACK_BTN, blocking, CARD_DRAWN, openLink, tasksIn } from './page'
import { frameLine, traceEnd, traceStart, tracing, type Loaf } from './input'
import type { Report } from './report'

export interface CardCtx {
  /** A first-visit page at `rate` with `INIT` and `INPUT_INIT`: a phone (touch) or a desktop (mouse). */
  page: (rate: number, phone: boolean) => Promise<Page>
  base: () => string
  report: () => Report
  side: () => string
  settle: (p: Page, rate: number) => Promise<void>
  errorsOf: (p: Page) => void
}

/** After the next pointerdown, the end of the first frame in which each condition holds (`__pc.W.at`). */
const WATCH = String.raw`(conds, timeoutMs) => {
  const P = window.__pc, W = P.W = { t0: null, at: {}, done: false }, names = Object.keys(conds)
  const check = () => {
    if (W.t0 === null || W.done) return
    for (const n of names) {
      if (W.at[n] !== undefined) continue
      let ok = false
      try { ok = !!conds[n]() } catch (e) {}
      if (ok) { W.at[n] = -1; P.afterPaint(t => { W.at[n] = t; if (names.every(k => W.at[k] > 0)) stop() }) }
    }
  }
  const mo = new MutationObserver(check), iv = setInterval(check, 30)
  const stop = () => { W.done = true; mo.disconnect(); clearInterval(iv); P.pokes.delete(check) }
  mo.observe(document, { childList: true, subtree: true, attributes: true })
  P.pokes.add(check)
  addEventListener('pointerdown', e => { W.t0 = e.timeStamp || performance.now(); check(); setTimeout(stop, timeoutMs) }, { capture: true, once: true })
  return 1
}`
const CARD_PAGE = `{ page: () => !!document.querySelector('.wp-stage'), card: ${CARD_DRAWN}, rail: () => !!document.querySelector('.wp-rail') }`
/** A board's page showing card `id` (any card when none is named), and that card drawn. */
const boardShown = (id?: string) => {
  const sel = JSON.stringify(id ? `.board-view [data-card-id="${id}"]` : '.board-view [data-card-id]')
  return `{ page: () => !document.querySelector('.wp-stage') && !!document.querySelector(${sel}), card: () => !document.querySelector('.wp-stage') && __pc.drawn(document.querySelector(${sel})) }`
}

async function centerOf(p: Page, sel: string) {
  return p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null
    const at = () => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } }
    const hit = c => { const h = document.elementFromPoint(c.x, c.y); return !!h && (h === el || el.contains(h)) }
    if (!hit(at())) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    return at()
  })()`)
}

async function press(p: Page, phone: boolean, at: { x: number; y: number }) {
  if (phone) return p.tap(at.x, at.y)
  await p.mouse('mouseMoved', at.x, at.y, 0); await sleep(100)
  await p.mouse('mousePressed', at.x, at.y, 1); await p.mouse('mouseReleased', at.x, at.y, 0)
}

/** On ALL or a category page: the first link matching `sel` inside a row fully on screen, marked for the tap. */
async function pickOnScreen(p: Page, sel: string) {
  return p.js<string | null>(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(sel)})]; const a = all.find(a => { const r = a.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 80 }) ?? all[0]; if (!a) return null; a.setAttribute('data-pc-pick', ''); return a.getAttribute('href') })()`)
}

interface Got { t0: number | null; at: Record<string, number>; ev: [string, number, number, number][]; lt: [number, number][]; loaf: Loaf[]; marks: [number, string][]; slow: [number, number, string][]; y: number; focus: string }

interface Move {
  scenario: string
  /** Where the visit starts. */
  path: string
  /** What must be on the page before it settles. */
  ready: string
  /** Steps before the timed tap (back.board: open the card and let it settle). */
  before?: (p: Page) => Promise<boolean>
  /** The element the tap lands on, or null to give up (a note says why). */
  target: (p: Page) => Promise<string | null>
  conds: string
  /** After: a note when the page is not where it should be (back.board: the scroll and the card in view). */
  check?: (p: Page, g: Got) => Promise<string | null>
}

async function move(ctx: CardCtx, rate: number, phone: boolean, m: Move) {
  const p = await ctx.page(rate, phone), report = ctx.report(), note = (s: string) => report.notes.push(`${m.scenario} @${rate}×: ${s}`)
  try {
    await p.cdp('Page.navigate', { url: ctx.base() + m.path.replace(/^\//, '') })
    if (!await p.waitFor(`!!document.querySelector(${JSON.stringify(m.ready)})`, 30_000 * rate)) return note(`no ${m.ready}`)
    await ctx.settle(p, rate)
    if (m.before && !await m.before(p)) return
    const sel = await m.target(p)
    if (!sel) return
    const at = await centerOf(p, sel)
    if (!at) return note(`no ${sel}`)
    await sleep(300)
    await p.waitFor('__pc.quietFor(500)', 3000 * rate)
    await p.js(`(${WATCH})(${m.conds}, ${15_000 * rate})`)
    const traced = tracing(rate, report.pair)
    if (traced) await traceStart(p)
    await press(p, phone, at)
    await p.waitFor('__pc.W.done', 16_000 * rate)
    await sleep(3000)
    const g = await p.js<Got>(`({ t0: __pc.W.t0, at: __pc.W.at, ev: __pc.ev, lt: __pc.lt, loaf: __pc.inp.loaf, marks: __pc.inp.marks, slow: __pc.slowRaf, y: Math.round(scrollY),
      focus: (a => a ? a.tagName.toLowerCase() + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : '') + (a.getAttribute('aria-label') ? ' "' + a.getAttribute('aria-label') + '"' : '') : 'none')(document.activeElement) })`)
    if (traced) await traceEnd(p, `trace-${ctx.side()}-${m.scenario}-${rate}x-${report.pair}`, { t0: g.t0, at: g.at, marks: g.marks, slow: g.slow, loaf: g.loaf, origin: await p.js<number>('performance.timeOrigin') })
    if (g.t0 === null) return note('the tap never landed')
    const t0 = g.t0, ms = (k: string) => (g.at[k] > 0 ? g.at[k] - t0 : null)
    const ev = g.ev.filter(e => e[3] && e[1] >= t0 - 1).map(e => e[2])
    const lt = tasksIn(g.lt, t0, t0 + 3000)
    report.add(m.scenario, 'event_ms', rate, ev.length ? Math.max(16, ...ev) : 16)
    report.add(m.scenario, 'page_ms', rate, ms('page'))
    report.add(m.scenario, 'card_ms', rate, ms('card'))
    if (m.conds.includes('rail')) report.add(m.scenario, 'rail_ms', rate, ms('rail'))
    report.add(m.scenario, 'long_tasks', rate, lt.length, 'count')
    report.add(m.scenario, 'longest_task_ms', rate, lt.length ? Math.max(...lt.map(([, d]) => d)) : 0)
    report.add(m.scenario, 'blocking_ms', rate, blocking(lt))
    // the longest animation frame from the tap to the page (the tap's own frames and the transition's start)
    const shown = g.at.page > 0 ? g.at.page : t0 + 3000
    const toPage = g.loaf.filter(([s, d]) => s + d > t0 && s < shown)
    report.add(m.scenario, 'longest_frame_ms', rate, toPage.length ? Math.max(...toPage.map(([, d]) => d)) : 0)
    report.add(m.scenario, 'forced_layout_ms', rate, toPage.flatMap(([, , , sc]) => sc.map(([, , l]) => l)).reduce((a, b) => a + b, 0))
    const idle = g.loaf.filter(([s, d]) => d > 50 && s + d > t0 && s < t0 + 3000).flatMap(([, , , sc]) => sc.filter(([w]) => w.includes('IdleRequestCallback')).map(([, ms]) => ms))
    report.add(m.scenario, 'idle_script_ms', rate, idle.length ? Math.max(...idle) : 0)
    if (m.check) { const bad = await m.check(p, g); if (bad) note(`run ${report.pair}: ${bad}`) }
    if (report.pair <= 1) {
      const long = g.loaf.filter(([s, d]) => d > 50 && s + d > t0 && s < t0 + 3000).sort((a, b) => b[1] - a[1]).slice(0, 2)
      for (const f of long) note(`run ${report.pair}: +${Math.round(f[0] - t0)} ms ${frameLine(f)}`)
    }
    if (report.pair === 0 && rate > 1) {
      // the timeline from the tap to the page: marks, the page's slow rAF callbacks, and every script in a frame there
      const end = shown + 50, rel = (t: number) => `+${Math.round(t - t0)}`
      const items: [number, string][] = [
        ...g.marks.filter(([t]) => t >= t0 - 5 && t <= end).map(([t, s]) => [t, s] as [number, string]),
        ...g.slow.filter(([t]) => t >= t0 - 5 && t <= end).map(([t, d, src]) => [t, `rAF ${Math.round(d)} ms: ${src}`] as [number, string]),
        ...toPage.map(([s, d, r]) => [s, `frame ${Math.round(d)} ms (render at +${Math.round(r - t0)})`] as [number, string]),
        ...toPage.flatMap(([, , , sc]) => sc.filter(([, ms]) => ms >= 3).map(([w, ms, l, s]) => [s ?? 0, `  ${w} ${Math.round(ms)} ms${l >= 1 ? ` (forced layout ${Math.round(l)})` : ''}`] as [number, string])),
      ].sort((a, b) => a[0] - b[0])
      note(`timeline: ${items.map(([t, s]) => `${rel(t)} ${s}`).join(' | ')}`)
    }
    ctx.errorsOf(p)
  } finally { await p.close() }
}

/** The board opens (`PERF_OPEN_CARDS`, `<id>@<board>` items; default three cards) and one from ALL. */
const CARDS = (process.env.PERF_OPEN_CARDS || 'pond-koi@pond,phys-flag@physics,home-clock@henry').split(',').map(s => s.trim().split('@')).filter(([id, b]) => /^[a-z0-9-]+$/.test(id) && /^[a-z0-9-]+$/.test(b ?? ''))
const CATEGORY = /^\/[a-z0-9-]+\/$/.test(process.env.PERF_OPEN_CATEGORY ?? '') ? process.env.PERF_OPEN_CATEGORY! : '/dashboards/'
/** Which moves a slice runs: `card-open` and `card-open-d` the opens from a board and ALL, `card-nav` and `card-nav-d`
 * the open from a category, Back to a board and Back to ALL (`board-all`: a board from ALL; `PERF_OPEN_MOVES` overrides both). */
const movesOf = (nav: boolean) => new Set((process.env.PERF_OPEN_MOVES || (nav ? 'cat,back,back-all' : 'board,all')).split(',').map(s => s.trim()))
const ROW_OPEN = '.browse-item a.dot-card-row-open'

export async function cardOpen(ctx: CardCtx, rate: number, phone: boolean, nav = false) {
  const MOVES = movesOf(nav)
  const report = () => ctx.report()
  const fixed = (sel: string) => async () => sel
  const picked = (scenario: string, sel: string) => async (p: Page) => {
    const href = await pickOnScreen(p, sel)
    if (!href) { report().notes.push(`${scenario} @${rate}×: no ${sel} on screen`); return null }
    if (rate === 1 && report().pair === 0) report().notes.push(`${scenario}: taps ${href}`)
    return '[data-pc-pick]'
  }
  /** Back's landing: the scroll it had (`scroll_kept`, within 2 px) and the card in view (`card_in_view`); then Forward
   * to the card and Back again (`fwd_back_kept`: the same scroll and the card in view, 1.5 s after the Back). */
  const landed = async (p: Page, g: Got, scenario: string, y0: number, sel: string) => {
    const inView = () => p.js<boolean>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight })()`)
    const seen = await inView()
    report().flag(scenario, 'scroll_kept', rate, Math.abs(g.y - y0) <= 2)
    report().flag(scenario, 'card_in_view', rate, seen)
    const bad = [Math.abs(g.y - y0) > 2 ? `scroll ${g.y}, was ${y0}` : '', seen ? '' : 'the card is not in view']
    await p.js('history.forward(), 1')
    let again = await p.waitFor(`(${CARD_DRAWN})()`, 15_000 * rate)
    if (again) { await ctx.settle(p, rate); await p.js('history.back(), 1'); again = await p.waitFor(`!document.querySelector('.wp-stage') && !!document.querySelector(${JSON.stringify(sel)})`, 15_000 * rate) }
    if (again) await sleep(1500)
    const y2 = again ? await p.js<number>('Math.round(scrollY)') : -1, seen2 = again && await inView()
    report().flag(scenario, 'fwd_back_kept', rate, again && Math.abs(y2 - y0) <= 2 && seen2)
    if (!again) bad.push('Forward then Back never landed')
    else if (Math.abs(y2 - y0) > 2 || !seen2) bad.push(`Forward then Back: scroll ${y2}, was ${y0}${seen2 ? '' : ', the card is not in view'}`)
    const out = bad.filter(Boolean)
    return out.length ? out.join(', ') : g.focus !== 'none' && report().pair === 0 ? `focus on ${g.focus}` : null
  }
  if (MOVES.has('board')) for (const [id, board] of CARDS) await move(ctx, rate, phone, { scenario: `open.board.${id}`, path: `/${board}/`, ready: openLink(id), target: fixed(openLink(id)), conds: CARD_PAGE })
  if (MOVES.has('all')) await move(ctx, rate, phone, { scenario: 'open.all', path: '/', ready: ROW_OPEN, target: picked('open.all', ROW_OPEN), conds: CARD_PAGE })
  if (MOVES.has('cat')) await move(ctx, rate, phone, { scenario: 'open.cat', path: CATEGORY, ready: ROW_OPEN, target: picked('open.cat', ROW_OPEN), conds: CARD_PAGE })
  if (MOVES.has('board-all')) await move(ctx, rate, phone, { scenario: 'board.all', path: '/', ready: '.browse-item a.browse-board', target: picked('board.all', '.browse-item a.browse-board'), conds: boardShown() })
  if (MOVES.has('back-all')) {
    // ALL far down (rows mount in batches, so the page is shorter than the saved scroll at first), a row's card, then
    // the back pill: ALL at the scroll it had, the card's row in view; then Forward and Back again land the same way
    let y0 = 0, id = ''
    const row = () => `.browse-item[data-slot="${id}"]`
    await move(ctx, rate, phone, {
      scenario: 'back.all', path: '/', ready: ROW_OPEN,
      before: async p => {
        await p.js(`window.scrollTo({ top: Math.round(innerHeight * 2.5), behavior: 'instant' }), 1`)
        await sleep(400); await ctx.settle(p, rate)
        const href = await pickOnScreen(p, ROW_OPEN)
        if (!href) { report().notes.push(`back.all @${rate}×: no row on screen`); return false }
        id = href.split('/').filter(Boolean).pop() ?? ''
        const at = await centerOf(p, '[data-pc-pick]')
        if (!at) return false
        y0 = await p.js<number>('Math.round(scrollY)')
        await press(p, phone, at)
        if (!await p.waitFor(`(${CARD_DRAWN})()`, 15_000 * rate)) { report().notes.push(`back.all @${rate}×: the card page never drew`); return false }
        await ctx.settle(p, rate)
        return true
      },
      target: fixed(BACK_BTN), conds: `{ page: () => !document.querySelector('.wp-stage') && !!document.querySelector('.browse-item'), card: () => !document.querySelector('.wp-stage') && !!document.querySelector('.browse-item[data-slot] canvas') }`,
      check: async (p, g) => landed(p, g, 'back.all', y0, row()),
    })
  }
  if (MOVES.has('back')) {
    const [id, board] = CARDS[0]
    let y0 = 0
    await move(ctx, rate, phone, {
      scenario: `back.board.${id}`, path: `/${board}/`, ready: openLink(id),
      before: async p => {
        const at = await centerOf(p, openLink(id))
        if (!at) { report().notes.push(`back.board.${id} @${rate}×: no ${openLink(id)}`); return false }
        y0 = await p.js<number>('Math.round(scrollY)')
        await press(p, phone, at)
        if (!await p.waitFor(`(${CARD_DRAWN})()`, 15_000 * rate)) { report().notes.push(`back.board.${id} @${rate}×: the card page never drew`); return false }
        await ctx.settle(p, rate)
        return true
      },
      target: fixed(BACK_BTN), conds: boardShown(id),
      check: async (p, g) => landed(p, g, `back.board.${id}`, y0, `.board-view [data-card-id="${id}"]`),
    })
  }
}
