/**
 * The `card-open` and `card-open-d` slices of scripts/site/perf-compare.ts (#794): a card's page opened in the app, at
 * Lighthouse's phone size (412 × 823 at 1.75×, touch: `card-open`) and at 1280 × 800 with a mouse (`card-open-d`).
 *
 *   open.board.<id>  a board, settled, then a tap on the card's OPEN (the board's open runs a view transition)
 *   open.all         ALL, settled, then a tap on the first card's OPEN fully on screen (no transition: the tap's commit)
 *
 * Per scenario, from the tap's pointerdown: `event_ms` (Event Timing of the tap, input to the next paint; 16 means 16
 * or less), `page_ms` (the end of the first frame showing the card page's stage), `card_ms` (the frame showing the
 * card's first draw), `rail_ms` (the frame showing the side panel), and over the 3 s after the tap the long tasks, the
 * longest and their blocking time. The longest long animation frame of the first two runs goes to the notes with the
 * scripts in it and their forced layout.
 */
import { sleep, type Page } from '../../lib/cdp'
import { blocking, CARD_DRAWN, openLink, tasksIn } from './page'
import { frameLine, traceEnd, traceStart, tracing, type Loaf } from './input'
import type { Report } from './report'

export interface CardCtx {
  /** A first-visit page at `rate` with `INIT` and `INPUT_INIT`: a phone (touch) or a desktop (mouse). */
  page: (rate: number, phone: boolean) => Promise<Page>
  base: () => string
  report: () => Report
  /** The side measured ('base' or 'head'), for trace file names. */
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
const CONDS = `{ page: () => !!document.querySelector('.wp-stage'), card: ${CARD_DRAWN}, rail: () => !!document.querySelector('.wp-rail') }`

async function centerOf(p: Page, sel: string) {
  return p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null
    const at = () => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } }
    const hit = c => { const h = document.elementFromPoint(c.x, c.y); return !!h && (h === el || el.contains(h)) }
    if (!hit(at())) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    return at()
  })()`)
}

interface Got { t0: number | null; at: Record<string, number>; ev: [string, number, number, number][]; lt: [number, number][]; loaf: Loaf[] }

async function openOne(ctx: CardCtx, rate: number, phone: boolean, scenario: string, path: string, link: string | null) {
  const p = await ctx.page(rate, phone), report = ctx.report()
  try {
    await p.cdp('Page.navigate', { url: ctx.base() + path.replace(/^\//, '') })
    const want = link ?? `.browse-item a.dot-card-row-open`
    if (!await p.waitFor(`!!document.querySelector(${JSON.stringify(want)})`, 30_000 * rate)) { report.notes.push(`${scenario} @${rate}×: no ${want}`); return }
    await ctx.settle(p, rate)
    let sel = link
    if (!sel) {
      // ALL: the first open link fully on screen, marked so the tap finds it
      // (else the first one, which the tap scrolls into view)
      const picked = await p.js<string | null>(`(() => { const all = [...document.querySelectorAll('.browse-item a.dot-card-row-open')]; const a = all.find(a => { const r = a.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 80 }) ?? all[0]; if (!a) return null; a.setAttribute('data-pc-pick', ''); return a.getAttribute('href') })()`)
      if (!picked) { report.notes.push(`${scenario} @${rate}×: no open link on screen`); return }
      if (rate === 1 && report.pair === 0) report.notes.push(`${scenario}: opens ${picked}`)
      sel = '[data-pc-pick]'
    }
    const at = await centerOf(p, sel)
    if (!at) { report.notes.push(`${scenario} @${rate}×: no ${sel}`); return }
    await sleep(300)
    await p.waitFor('__pc.quietFor(500)', 3000 * rate)
    await p.js(`(${WATCH})(${CONDS}, ${15_000 * rate})`)
    // `trace` > 0: a Chrome trace from just before the tap to 3 s after, at 4x (input.ts `tracing`)
    const traced = tracing(rate, report.pair)
    if (traced) await traceStart(p)
    if (phone) await p.tap(at.x, at.y)
    else {
      await p.mouse('mouseMoved', at.x, at.y, 0); await sleep(100)
      await p.mouse('mousePressed', at.x, at.y, 1); await p.mouse('mouseReleased', at.x, at.y, 0)
    }
    await p.waitFor('__pc.W.done', 16_000 * rate)
    await sleep(3000)
    const g = await p.js<Got>(`({ t0: __pc.W.t0, at: __pc.W.at, ev: __pc.ev, lt: __pc.lt, loaf: __pc.inp.loaf })`)
    if (traced) await traceEnd(p, `trace-${ctx.side()}-${scenario}-${phone ? 'm' : 'd'}-${rate}x-${report.pair}`, { ...g, origin: await p.js<number>('performance.timeOrigin') })
    if (g.t0 === null) { report.notes.push(`${scenario} @${rate}×: the tap never landed`); return }
    const ms = (k: string) => (g.at[k] > 0 ? g.at[k] - g.t0! : null)
    const ev = g.ev.filter(e => e[3] && e[1] >= g.t0! - 1).map(e => e[2])
    const lt = tasksIn(g.lt, g.t0, g.t0 + 3000)
    report.add(scenario, 'event_ms', rate, ev.length ? Math.max(16, ...ev) : 16)
    report.add(scenario, 'page_ms', rate, ms('page'))
    report.add(scenario, 'card_ms', rate, ms('card'))
    report.add(scenario, 'rail_ms', rate, ms('rail'))
    report.add(scenario, 'long_tasks', rate, lt.length, 'count')
    report.add(scenario, 'longest_task_ms', rate, lt.length ? Math.max(...lt.map(([, d]) => d)) : 0)
    report.add(scenario, 'blocking_ms', rate, blocking(lt))
    // the longest idle-callback script in a long frame over the 3 s (0: none in a frame over 50 ms): the card page's
    // time-of-day facts sample ran there (#794)
    const idle = g.loaf.filter(([s, d]) => d > 50 && s + d > g.t0! && s < g.t0! + 3000).flatMap(([, , , sc]) => sc.filter(([w]) => w.includes('IdleRequestCallback')).map(([, ms]) => ms))
    report.add(scenario, 'idle_script_ms', rate, idle.length ? Math.max(...idle) : 0)
    if (report.pair <= 1) {
      const long = g.loaf.filter(([s, d]) => d > 50 && s + d > g.t0! && s < g.t0! + 3000).sort((a, b) => b[1] - a[1]).slice(0, 2)
      for (const f of long) report.notes.push(`${scenario} @${rate}× run ${report.pair}: +${Math.round(f[0] - g.t0)} ms ${frameLine(f)}`)
    }
    ctx.errorsOf(p)
  } finally { await p.close() }
}

/** The board opens (`PERF_OPEN_CARDS`, `<id>@<board>` items; default three cards) and one from ALL. */
const CARDS = (process.env.PERF_OPEN_CARDS || 'pond-koi@pond,phys-flag@physics,home-clock@henry').split(',').map(s => s.trim().split('@')).filter(([id, b]) => /^[a-z0-9-]+$/.test(id) && /^[a-z0-9-]+$/.test(b ?? ''))

export async function cardOpen(ctx: CardCtx, rate: number, phone: boolean) {
  for (const [id, board] of CARDS) await openOne(ctx, rate, phone, `open.board.${id}`, `/${board}/`, openLink(id))
  await openOne(ctx, rate, phone, 'open.all', '/', null)
}
