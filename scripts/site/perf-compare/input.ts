/**
 * The `input` slice of scripts/site/perf-compare.ts (#768): how long a tap or a key waits while ALL and a category
 * page do their background work, at phone size (390 × 844, touch, `mobile: true`).
 *
 *   cat.load.taps   /dashboards/ (61 cards, the largest category) from a first visit: a tap every 150 ms on the page's
 *                   blurb while the rows come in batches (`useRowLimit`) and the near cards take their first draws
 *                   (`firstDraw.ts`), until the rows are all built and no long task ended in the last second
 *   all.load.taps   the same on ALL (`/`): its first page is 12 cards on a phone, so this is the first draws alone
 *   all.search.keys ALL, settled, then the search box: "clock" a key every 220 ms (each past the 180 ms the filter
 *                   waits, so each key lands after a filter), 5 backspaces, then "ring", with pauses between
 *
 * Per scenario, over its window: `worst_delay_ms` and `median_delay_ms` (from an input's own timestamp to the page's
 * first listener for it, a capture listener on window: the time it waited for the main thread), `inputs_in_long_tasks`
 * (inputs whose timestamp falls inside a long task, one over 50 ms), `worst_event_ms` (the longest Event Timing
 * duration of those interactions, input to the next paint, what INP counts; 16 means 16 or less), and the window's
 * long tasks and blocking time. `rows_done_ms`: from navigation to every slot holding its row; `first_card_ms` and
 * `fourth_card_ms`: from navigation to the first and the fourth card drawn.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { sleep, type Page } from '../../lib/cdp'
import { blocking, tasksIn } from './page'
import type { Report } from './report'

/** The phone the slice runs at. */
export const PHONE = { w: 390, h: 844 }

/** In the page, after `INIT`: every pointerdown and keydown as [type, timeStamp, wait], and when the rows are all built. */
export const INPUT_INIT = String.raw`(() => {
  const P = window.__pc
  if (!P || P.inp) return
  const I = P.inp = { at: [], rowsDone: null }
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, e => { I.at.push([t, e.timeStamp, performance.now() - e.timeStamp]) }, { capture: true })
  const full = () => { const s = document.querySelectorAll('.browse-item'); return s.length > 0 && document.querySelectorAll('.browse-item .dot-card-row-open').length === s.length }
  // what changed, by time, to name a long frame by: rows built, the count's words, cards mounted, cards drawn
  I.marks = []
  const last = { rows: 0, count: '', cards: 0 }, drawn = new WeakSet()
  const slug = el => { const li = el.closest('.browse-item'); return li ? li.dataset.slot : '?' }
  const look = () => {
    const t = performance.now(), rows = document.querySelectorAll('.browse-item .dot-card-row-open').length
    const count = (document.querySelector('.browse-count') || {}).textContent || '', cards = document.querySelectorAll('.browse-item .dot-card:not(.browse-ghost)').length
    if (rows !== last.rows) I.marks.push([t, 'rows ' + last.rows + '>' + rows])
    if (count !== last.count) I.marks.push([t, 'count "' + count + '"'])
    if (cards !== last.cards) I.marks.push([t, 'cards ' + last.cards + '>' + cards])
    Object.assign(last, { rows, count, cards })
    for (const c of document.querySelectorAll('.browse-item canvas, .browse-item .dot-svg svg')) {
      if (drawn.has(c) || !(c.__pcAt !== undefined || (c.tagName === 'svg' && c.querySelector(':scope > :not(defs)')))) continue
      drawn.add(c); I.marks.push([c.__pcAt !== undefined ? c.__pcAt : t, 'drew ' + slug(c)])
    }
    if (I.rowsDone === null && full()) I.rowsDone = t
  }
  new MutationObserver(look).observe(document, { childList: true, subtree: true })
  // stylesheets added and loaded, and the view transition's steps (#794: what lands in the frame before it starts)
  const base = u => String(u || '').replace(/^.*\//, '').slice(0, 40)
  new MutationObserver(ms => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (n.nodeName === 'STYLE') I.marks.push([performance.now(), 'style+'])
      if (n.nodeName !== 'LINK' || !/stylesheet/.test(n.rel || '')) continue
      const name = base(n.href)
      I.marks.push([performance.now(), 'css+ ' + name])
      n.addEventListener('load', () => I.marks.push([performance.now(), 'css loaded ' + name]), { once: true })
    }
  }).observe(document, { childList: true, subtree: true })
  const svt = document.startViewTransition
  if (svt) document.startViewTransition = function () {
    I.marks.push([performance.now(), 'vt start'])
    const vt = svt.apply(this, arguments)
    vt.updateCallbackDone.then(() => I.marks.push([performance.now(), 'vt updated']), () => {})
    vt.ready.then(() => I.marks.push([performance.now(), 'vt ready']), () => {})
    vt.finished.then(() => I.marks.push([performance.now(), 'vt finished']), () => {})
    return vt
  }
  addEventListener('popstate', () => I.marks.push([performance.now(), 'popstate']), { capture: true })
  P.pokes.add(look)
  // long animation frames, for what held an input up: [start, duration, renderStart, scripts [what, ms]]
  I.loaf = []
  const name = u => String(u || '').replace(/^.*\//, '').replace(/-[\w-]{8}\.js$/, '')
  try {
    new PerformanceObserver(l => { for (const e of l.getEntries()) I.loaf.push([e.startTime, e.duration, e.renderStart,
      e.scripts.map(x => [x.invokerType + ' ' + String(x.invoker).slice(0, 40) + ' @' + name(x.sourceURL) + (x.sourceFunctionName ? ' ' + x.sourceFunctionName : ''), x.duration, x.forcedStyleAndLayoutDuration, x.startTime])]) })
      .observe({ type: 'long-animation-frame', buffered: true })
  } catch (e) {}
})()`

export interface InputCtx {
  /** A first-visit phone page at `rate` with `INIT` and `INPUT_INIT`. */
  phone: (rate: number) => Promise<Page>
  /** The side's site root, `…/`. */
  base: () => string
  /** The side measured now (`base` or `head`), for trace file names. */
  side: () => string
  report: () => Report
  settle: (p: Page, rate: number) => Promise<void>
  errorsOf: (p: Page) => void
}

export type Loaf = [start: number, duration: number, renderStart: number, scripts: [what: string, ms: number, layoutMs: number, at?: number][]]
interface Log { at: [string, number, number][]; ev: [string, number, number, number][]; lt: [number, number][]; rowsDone: number | null; loaf: Loaf[]; marks: [number, string][] }
const grab = (p: Page) => p.js<Log>(`({ at: __pc.inp.at, ev: __pc.ev, lt: __pc.lt, rowsDone: __pc.inp.rowsDone, loaf: __pc.inp.loaf, marks: __pc.inp.marks })`)

/** A long frame in a line: its length, its scripts by time (the top three) and its rendering (style, layout, paint). */
export function frameLine([start, dur, render, scripts]: Loaf, marks: [number, string][] = []): string {
  const top = [...scripts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, ms, lay]) => `${w} ${Math.round(ms)} ms${lay >= 5 ? ` (forced layout ${Math.round(lay)})` : ''}`)
  const rendering = render > 0 ? start + dur - render : 0
  const did = marks.filter(([t]) => t >= start && t <= start + dur).map(([, m]) => m)
  return `${Math.round(dur)} ms frame: ${top.join('; ') || 'no script'}; rendering ${Math.round(rendering)} ms${did.length ? `; it did: ${did.join(', ')}` : ''}`
}
const now = (p: Page) => p.js<number>('performance.now()')

function record(report: Report, scenario: string, rate: number, w: Log, from: number, to: number) {
  const ins = w.at.filter(([, t]) => t >= from && t <= to)
  const waits = ins.map(([, , d]) => d).sort((a, b) => a - b)
  const inLong = ins.filter(([, t]) => w.lt.some(([s, d]) => d > 50 && t >= s && t < s + d)).length
  const ev = w.ev.filter(e => e[3] && e[1] >= from && e[1] <= to).map(e => e[2])
  const lt = tasksIn(w.lt, from, to)
  report.add(scenario, 'inputs', rate, ins.length, 'count', 'higher')
  report.add(scenario, 'worst_delay_ms', rate, waits.length ? waits[waits.length - 1] : null)
  report.add(scenario, 'median_delay_ms', rate, waits.length ? waits[Math.floor(waits.length / 2)] : null)
  report.add(scenario, 'inputs_in_long_tasks', rate, ins.length ? inLong : null, 'count')
  report.add(scenario, 'worst_event_ms', rate, ins.length ? Math.max(16, ...ev) : null)
  // the median interaction (Event Timing reports only those of 16 ms or more: a quicker one counts as 16) (#794)
  const evs = [...ev.map(v => Math.max(16, v)), ...Array(Math.max(0, ins.length - ev.length)).fill(16)].sort((a, b) => a - b)
  report.add(scenario, 'median_event_ms', rate, evs.length ? evs[Math.floor(evs.length / 2)] : null)
  report.add(scenario, 'long_tasks', rate, lt.length, 'count')
  report.add(scenario, 'blocking_ms', rate, blocking(lt))
  // what held them up, for the first two runs: each input that waited over 50 ms, and the frame it waited in
  if (report.pair > 1) return
  for (const [type, t, d] of ins.filter(([, , d]) => d > 50)) {
    const f = w.loaf.find(([s, dur]) => t >= s - 1 && t < s + dur)
    report.notes.push(`${scenario} @${rate}× run ${report.pair}: a ${type} waited ${Math.round(d)} ms${f ? `, in a ${frameLine(f, w.marks)}` : ''}`)
  }
  const long = w.loaf.filter(([s, dur]) => dur > 50 && s + dur > from && s < to)
  if (long.length) report.notes.push(`${scenario} @${rate}× run ${report.pair}: ${long.length} long frames: ${long.map(f => frameLine(f, w.marks)).join(' | ')}`)
}

/** `PERF_TRACE=1`: a Chrome trace of each tap scenario in the first `PERF_TRACE_RUNS` runs (default 1) at 4x, saved as
 * .snapshots/perf-compare/trace-<side>-<scenario>-<rate>x-<run>.json with the page's input log beside it (#794). The
 * trace slows the page, so take it in its own dispatch, not in one whose numbers you report. */
const TRACE = process.env.PERF_TRACE === '1', TRACE_RUNS = Number(process.env.PERF_TRACE_RUNS) || 1
const CATS = ['-*', 'devtools.timeline', 'v8.execute', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame',
  'toplevel', 'blink.user_timing', 'latencyInfo', 'input', 'loading', 'disabled-by-default-devtools.timeline.stack', 'disabled-by-default-v8.cpu_profiler', 'v8', 'scheduler', 'benchmark', 'cc', 'viz', 'gpu', 'blink', 'blink_style', 'fonts', 'blink.resource']
export const tracing = (rate: number, pair: number) => TRACE && rate > 1 && pair < TRACE_RUNS
export async function traceStart(p: Page) {
  await p.cdp('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: CATS, recordMode: 'recordAsMuchAsPossible' } })
}
export async function traceEnd(p: Page, file: string, log: unknown) {
  const done = new Promise<string>(res => p.on('Tracing.tracingComplete', e => res(String(e.stream))))
  await p.cdp('Tracing.end')
  const stream = await done, parts: string[] = []
  for (;;) {
    const r = (await p.cdp('IO.read', { handle: stream, size: 4 << 20 }, 60_000)).result
    parts.push(r.base64Encoded ? Buffer.from(r.data, 'base64').toString('utf8') : r.data)
    if (r.eof) break
  }
  await p.cdp('IO.close', { handle: stream })
  mkdirSync('.snapshots/perf-compare', { recursive: true })
  writeFileSync(`.snapshots/perf-compare/${file}.json`, parts.join(''))
  writeFileSync(`.snapshots/perf-compare/${file}.log.json`, JSON.stringify(log))
}

/** From navigation: a tap every 150 ms on the blurb until the rows are built and the page is quiet (2 s at least). */
async function loadTaps(ctx: InputCtx, rate: number, scenario: string, path: string) {
  const p = await ctx.phone(rate), report = ctx.report(), traced = tracing(rate, report.pair)
  try {
    if (traced) await traceStart(p)
    await p.cdp('Page.navigate', { url: ctx.base() + path.replace(/^\//, '') })
    if (!await p.waitFor(`!!document.querySelector('.browse .board-blurb')`, 30_000 * rate)) { report.notes.push(`${scenario} @${rate}×: no blurb to tap`); return }
    const at = await p.js<{ x: number; y: number }>(`(() => { const r = document.querySelector('.browse .board-blurb').getBoundingClientRect(); return { x: Math.round(Math.min(innerWidth - 20, r.left + 40)), y: Math.round(Math.max(10, Math.min(innerHeight - 10, r.top + r.height / 2))) } })()`)
    const from = await now(p), t0 = performance.now(), max = 4000 + 3000 * (rate - 1)
    for (let n = 0; performance.now() - t0 < max; n++) {
      if (performance.now() - t0 >= 2000 && n % 4 === 0 && await p.js<boolean>(`__pc.inp.rowsDone !== null && __pc.quietFor(1000)`)) break
      const next = t0 + n * 150
      await sleep(Math.max(0, next - performance.now()))
      await p.tap(at.x, at.y)
    }
    await sleep(300)
    const w = await grab(p), to = await now(p)
    if (traced) await traceEnd(p, `trace-${ctx.side()}-${scenario}-${rate}x-${report.pair}`, { ...w, from, to, origin: await p.js<number>('performance.timeOrigin') })
    record(report, scenario, rate, w, from, to)
    report.add(scenario, 'rows_done_ms', rate, w.rowsDone)
    // how soon cards show: the first card drawn and the fourth (a phone's first screen), from navigation (#794)
    const drew = w.marks.filter(([, m]) => m.startsWith('drew ')).map(([t]) => t).sort((a, b) => a - b)
    report.add(scenario, 'first_card_ms', rate, drew.length ? drew[0] : null)
    report.add(scenario, 'fourth_card_ms', rate, drew.length >= 4 ? drew[3] : null)
    report.flag(scenario, 'rows_done_in_window', rate, w.rowsDone !== null && w.rowsDone <= to)
    ctx.errorsOf(p)
  } finally { await p.close() }
}

const KEYS: (string | number)[] = [...'clock', 700, ...Array(5).fill('Backspace'), 700, ...'ring', 1000]

/** ALL settled, then keys in the search box at a steady 220 ms, with the pauses in `KEYS`. */
/** `PERF_TRACE_RUNS` > 0: a Chrome trace of the search keys in the first that many runs at 4x (#794); `side` names the file. */
const KEY_TRACE_RUNS = Number(process.env.PERF_TRACE_RUNS) || 0
/** The interaction with the longest Event Timing in the window: its key, start, duration, and the frames inside it (#794). */
function worstNote(scenario: string, rate: number, pair: number, w: Log, from: number, to: number): string | null {
  const ev = w.ev.filter(e => e[3] && e[1] >= from && e[1] <= to).sort((a, b) => b[2] - a[2])[0]
  if (!ev) return null
  const [name, start, dur] = ev, keys = w.at.filter(([, t]) => t >= from && t <= to)
  const k = keys.findIndex(([, t]) => Math.abs(t - start) < 2)
  const frames = w.loaf.filter(([s, d]) => s + d > start && s < start + dur).map(f => `[${Math.round(f[0] - start)} ms in] ${frameLine(f, w.marks)}`)
  const marks = w.marks.filter(([t]) => t >= start && t <= start + dur).map(([t, m]) => `${Math.round(t - start)}:${m}`)
  return `${scenario} @${rate}× run ${pair}: worst event ${name} #${k} at ${Math.round(start - from)} ms, ${Math.round(dur)} ms; frames: ${frames.join(' | ') || 'none over 50 ms'}; marks: ${marks.join(', ')}`
}

async function searchKeys(ctx: InputCtx, rate: number) {
  const p = await ctx.phone(rate), report = ctx.report(), scenario = 'all.search.keys'
  try {
    await p.cdp('Page.navigate', { url: ctx.base() })
    if (!await p.waitFor(`!!document.querySelector('.browse-field--q input')`, 30_000 * rate)) { report.notes.push(`${scenario} @${rate}×: no search box`); return }
    await ctx.settle(p, rate)
    await p.js(`(document.querySelector('.browse-field--q input').focus(), 1)`)
    await sleep(500)
    const traced = rate > 1 && report.pair < KEY_TRACE_RUNS
    if (traced) await p.cdp('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: CATS, recordMode: 'recordAsMuchAsPossible' } })
    const from = await now(p)
    let next = performance.now()
    for (const k of KEYS) {
      if (typeof k === 'number') { next += k; continue }
      await sleep(Math.max(0, next - performance.now()))
      const back = k === 'Backspace', code = back ? 'Backspace' : `Key${k.toUpperCase()}`, vk = back ? 8 : k.toUpperCase().charCodeAt(0)
      await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(back ? {} : { text: k }) })
      await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
      next += 220
    }
    await sleep(Math.max(0, next - performance.now()))
    await p.waitFor('__pc.quietFor(500)', 2000 * rate)
    const w = await grab(p), to = await now(p)
    if (traced) await traceEnd(p, `trace-${ctx.side()}-search-${report.pair}`, { ...w, from, to })
    record(report, scenario, rate, w, from, to)
    const note = worstNote(scenario, rate, report.pair, w, from, to)
    if (note) report.notes.push(note)
    const st = await p.js<{ q: string; count: string }>(`({ q: document.querySelector('.browse-field--q input').value, count: document.querySelector('.browse-count')?.textContent ?? '' })`)
    report.flag(scenario, 'typed_ring', rate, st.q === 'ring' && / of /.test(st.count))
    ctx.errorsOf(p)
  } finally { await p.close() }
}

/** The category pages tapped while they load (`PERF_INPUT_ROUTES`, perf-ab.yml's `input_routes`; default /dashboards/,
 * named `cat.load.taps`; another is `cat.load.taps.<id>`). */
const CAT_ROUTES = (process.env.PERF_INPUT_ROUTES || '/dashboards/').split(',').map(s => s.trim()).filter(s => /^\/[a-z0-9-]+\/$/.test(s))

/** One run of the slice at `rate`. */
export async function input(ctx: InputCtx, rate: number) {
  for (const r of CAT_ROUTES) await loadTaps(ctx, rate, r === '/dashboards/' ? 'cat.load.taps' : `cat.load.taps${r.replace(/\/$/, '').replace(/\//g, '.')}`, r)
  await loadTaps(ctx, rate, 'all.load.taps', '/')
  await searchKeys(ctx, rate)
}
