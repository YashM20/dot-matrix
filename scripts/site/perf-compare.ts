/**
 * Before/after numbers for perf work, measured the way a visitor feels them (#701). A report, never a gate: it fails
 * only when a page throws. Run the same file on main and on the branch, in the same CI workflow, then compare the
 * JSON with scripts/site/perf-compare-table.ts.
 *
 * Every run is a first visit: its own Chrome with a fresh profile (empty HTTP cache, empty storage), 1280 × 800 with
 * a mouse, at each CPU rate (`Emulation.setCPUThrottlingRate`; 1× and 4×), 9 runs a rate, the rates interleaved
 * run by run so runner drift lands on both. A page counts as settled once it has loaded and no long task has ended in
 * the last second (at least 1.5 s after the ready check, capped). The pointer rests on a button 100 ms before the
 * press, as a visitor's would. Interaction times run from the pointerdown's own timestamp to the end of the first
 * frame that shows the result (`page.ts`, `__pc.arm`); `event_ms` is the Event Timing duration of that interaction
 * (input to the next paint, what INP counts; it reports nothing under 16 ms, so 16 means "16 or less"). Long tasks are over 50 ms. JS bytes are the scripts fetched from just
 * before the pointer moves until 1 s after the result shows, raw and gzipped (the probe server sends them raw).
 *
 * Slices (`--only`, one per CI shard so each stays in its time box):
 *   menus   (a) the command palette and (b) the help sheet from the top bar, cold (first open) and warm (second); the
 *           palette also until its full list and glass (its blur) show, and both the frame rate for 1 s after
 *   menus-all, menus-card  (a2) THEME, DISPLAY and a card's MORE, cold and warm: on ALL (menus-all); MORE on a card's
 *           page and THEME and DISPLAY on /components/ (menus-card), as a card's page has no top bar on desktop
 *   open    (c) a card's page from its board: a light card (ui-toggle on /components/), a heavy one (pond-murmur on /pond/)
 *   back    (d) from ALL (/?tag=clock, scrolled), open a card, then the page's back control: time until a list shows,
 *           and whether it is ALL, with its tab, filter and scroll
 *   scroll  (e) ALL from top to bottom with a fixed wheel script: dropped frames and long tasks
 *   blog    (f) /blog/<slug>/ for each of $PERF_BLOG_POSTS (default living-matter): the post title drawn, the body
 *           shown, main-thread time, JS fetched and long tasks until the body shows
 *   frames  (g) three animated card pages: the page's rAF time per frame, main-thread task time per frame, fps
 *   input   (i) at phone size: taps while a category page and ALL load (row batches, first draws) and keys in ALL's
 *           search; how long each input waits for the main thread (perf-compare/input.ts)
 *   load-a, load-b  (h) FCP, LCP, TBT and CLS for /, /components/ (a) and /widget/timer/, /widget/pond-murmur/ (b),
 *           from the browser's performance timeline (TBT from FCP until the page is settled)
 *   load-c  (h2) the same for each of $PERF_LOAD_ROUTES (perf-ab.yml's `load_routes`), at Lighthouse's phone size, plus a
 *           card page's `card_px_ms`: navigation start to the first draw call on its card's canvas (#794)
 *           (412 × 823 at 1.75×, touch), plus the longest task (#707)
 *   all-every  (k) ALL at Lighthouse's phone size with every card listed (#707): SHOW MORE pressed until it goes, then a
 *           wheel scroll to the end; the main thread's style and layout time (CDP RecalcStyleDuration, LayoutDuration)
 *           and task time for each part, the elements listed, dropped frames and blocking time in the scroll
 *   plate-tap  (j) a phone tap (70 ms touch) on kintsugi's plate on its card page: pointerdown and the lift to the first
 *           frame with the break, the longest frame of the 1 s after it, the
 *           Event Timing of the tap, and the long tasks over the 3 s after it (its seams start to fill 2 s on) (#707)
 *
 *   pnpm exec tsx scripts/site/perf-compare.ts <base url> --only menus [--runs 9] [--rates 1,4]
 * Output: .snapshots/perf-compare/<slice>.json and .md, and the table in the job summary.
 *
 * A/B mode (`perf-compare/ab.ts`, .github/workflows/perf-ab.yml): two built sites, served here on ports 4318 and 4319
 * with the probes' own static server, measured in turn on one runner. Run i measures base then head at each rate, head
 * first on odd i; the frames slice takes its windows in 3 blocks, alternating the same way. One JSON for both sides.
 *   pnpm exec tsx scripts/site/perf-compare.ts --ab <base dist> <head dist> --only menus [--runs 9]
 * Output: .snapshots/perf-compare/ab-<slice>.json and .md. Sides are named by $PC_BASE_REF/_SHA and $PC_HEAD_REF/_SHA.
 */
import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { findChrome, launch, serveDist, sleep, type Page } from '../lib/cdp'
import { sideOf, writeAb, type Side } from './perf-compare/ab'
import { BACK_BTN, blocking, CARD_DRAWN, CARD_MORE_BTN, CARD_MORE_OPEN, cls, DISPLAY_BTN, DISPLAY_OPEN, HELP_BTN, HELP_OPEN, INIT, LIST_SHOWN, openLink, PALETTE_BTN, PALETTE_FULL, PALETTE_OPEN,
  ROW_MORE_BTN, ROW_MORE_OPEN, tasksIn, THEME_BTN, THEME_OPEN } from './perf-compare/page'
import { Report } from './perf-compare/report'
import { frameLine, input, INPUT_INIT, PHONE, traceEnd, traceStart, tracing, type Loaf } from './perf-compare/input'
import { cardOpen, type CardCtx } from './perf-compare/card'

const argv = process.argv.slice(2)
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d }
const abAt = argv.indexOf('--ab'), AB = abAt >= 0 ? [argv[abAt + 1], argv[abAt + 2]] : null
if (AB && AB.some(d => !d || d.startsWith('--'))) { console.error('perf-compare: --ab <base dist> <head dist>'); process.exit(2) }
/** The side being measured: its URL, its build folder (for gzip sizes) and its report. A/B mode switches them. */
let BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4317/').replace(/\/?$/, '/')
let DIST = 'dist'
let SIDE = 'base'
const SLICES = ['menus', 'menus-all', 'menus-card', 'open', 'back', 'scroll', 'blog', 'frames', 'input', 'load-a', 'load-b', 'load-c', 'card-idle', 'card-tap', 'plate-tap', 'all-every', 'card-open', 'card-open-d'] as const
type Slice = typeof SLICES[number]
const only = opt('only', '').split(',').filter(Boolean) as Slice[]
const bad = only.filter(s => !SLICES.includes(s))
if (!only.length || bad.length) { console.error(`perf-compare: --only one or more of ${SLICES.join(', ')}${bad.length ? ` (unknown: ${bad.join(', ')})` : ''}`); process.exit(2) }
const RUNS = Math.max(1, Number(opt('runs', '9')) || 9)
const RATES = opt('rates', '1,4').split(',').map(Number).filter(r => r >= 1)
const W = 1280, H = 800
/** Stop starting runs this long before the probe's deadline, so the JSON of the runs done is always written (an A/B run
 * of a slice is one side's run twice over, and can take over a minute at 4×). */
const deadlineS = Number(process.env.DOT_PROBE_DEADLINE_S) || 0
const stopAt = deadlineS > 0 ? performance.now() + (deadlineS - (AB ? 180 : 60)) * 1000 : Infinity

if (!findChrome()) { console.log('perf-compare: no Chrome found (set $CHROME): skipped'); process.exit(0) }

let report = new Report(only.join('+'), RUNS, RATES)
const q = JSON.stringify

/** A first-visit page at `rate`, with the in-page watcher and the script fetch log. */
async function fresh(rate: number) {
  const p = await launch(W, H, { mouse: true })
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INIT })
  await p.cdp('Network.enable')
  if (!report.chrome) report.chrome = (await p.cdp('Browser.getVersion')).result?.product ?? ''
  if (rate > 1) await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  const scripts: { url: string; at: number; bytes: number }[] = [], byId = new Map<string, { url: string; at: number; bytes: number }>()
  p.on('Network.requestWillBeSent', e => { const u = String(e.request?.url ?? ''); if (/\.m?js(\?|$)/.test(u)) { const r = { url: u, at: performance.now(), bytes: 0 }; byId.set(e.requestId, r); scripts.push(r) } })
  p.on('Network.loadingFinished', e => { const r = byId.get(e.requestId); if (r) r.bytes = e.encodedDataLength ?? 0 })
  return { p, scripts }
}

/** A first-visit phone page at `rate` (the input slice): touch, `mobile: true`, the in-page watcher and its input log. */
async function phone(rate: number) {
  const p = await launch(PHONE.w, PHONE.h)
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: PHONE.w, height: PHONE.h, deviceScaleFactor: 1, mobile: true })
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INIT })
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INPUT_INIT })
  if (!report.chrome) report.chrome = (await p.cdp('Browser.getVersion')).result?.product ?? ''
  if (rate > 1) await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  return p
}

const gzCache = new Map<string, number>()
/** Raw and gzipped kB of the scripts fetched since `from` (Node clock). */
function jsKB(scripts: { url: string; at: number; bytes: number }[], from: number) {
  let raw = 0, gz = 0
  for (const s of scripts.filter(x => x.at >= from)) {
    raw += s.bytes
    const file = `${DIST}${new URL(s.url).pathname}`
    if (!gzCache.has(file)) gzCache.set(file, existsSync(file) ? gzipSync(readFileSync(file)).length : s.bytes)
    gz += gzCache.get(file)!
  }
  return { raw: raw / 1024, gz: gz / 1024 }
}

/** CDP's cumulative main-thread counters (seconds): TaskDuration, ScriptDuration, RecalcStyleDuration, LayoutDuration. */
const counters = async (p: Page): Promise<Record<string, number>> => Object.fromEntries(((await p.cdp('Performance.getMetrics')).result?.metrics ?? []).map((m: { name: string; value: number }) => [m.name, m.value]))
/** Style, layout and task ms between two `counters` reads, added to the report under `sc` with `prefix`. */
function busy(sc: string, prefix: string, rate: number, a: Record<string, number>, b: Record<string, number> | null) {
  report.add(sc, `${prefix}style_ms`, rate, b ? (b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000 : null)
  report.add(sc, `${prefix}layout_ms`, rate, b ? (b.LayoutDuration - a.LayoutDuration) * 1000 : null)
  report.add(sc, `${prefix}task_ms`, rate, b ? (b.TaskDuration - a.TaskDuration) * 1000 : null)
}

async function load(p: Page, path: string, ready: string, rate: number): Promise<void> {
  await p.cdp('Page.navigate', { url: BASE + path.replace(/^\//, '') })
  if (!await p.waitFor(ready, 30_000 * rate)) report.notes.push(`${path} @${rate}×: ready check timed out (${ready})`)
  else await settle(p, rate)
}

/** Loaded, then no long task ended in the last second; at least 1.5 s; capped at 4 s + 2 s per rate step. */
async function settle(p: Page, rate: number, minMs = 1500): Promise<void> {
  const t0 = performance.now()
  await sleep(minMs)
  const quiet = await p.waitFor('__pc.quietFor(1000)', 4000 + 2000 * (rate - 1))
  if (!quiet) report.notes.push(`settle capped after ${Math.round(performance.now() - t0)} ms at ${rate}×`)
}

async function center(p: Page, sel: string) {
  return p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${q(sel)}); if (!el) return null
    const at = () => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
    // scroll it to the middle only when something else (the sticky header) would take the press
    const hit = (c) => { const h = document.elementFromPoint(c.x, c.y); return !!h && (h === el || el.contains(h)) }
    if (!hit(at())) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    return at()
  })()`)
}

interface Shown {
  ms: number | null; fullMs: number | null; readyMs: number | null; eventMs: number | null; longTasks: number; longTasksAfter: number
  fps: number | null; longestMs: number | null; kb: { raw: number; gz: number }; worker: boolean
}
/** `rest`: how long the pointer rests on the button before the press (0 for a menu that opens on hover intent, so the
 * time is the click's); `then`: a second, later state to time too (`__pc.arm`). */
interface PressOpts { rest?: number; then?: string }
/** Press `sel` like a visitor and time it until `cond` shows (see the header). */
async function press(p: Page, scripts: { url: string; at: number; bytes: number }[], sel: string, cond: string, rate: number, o: PressOpts = {}): Promise<Shown | null> {
  const from = performance.now()
  await p.mouse('mouseMoved', 4, H - 4, 0)
  await sleep(50)
  const at = await center(p, sel)
  if (!at) { report.notes.push(`no ${sel} on ${await p.js('location.pathname')}`); return null }
  await p.js(`__pc.arm(${cond}, ${15_000 * rate}${o.then ? `, ${o.then}` : ''})`)
  await p.mouse('mouseMoved', at.x, at.y, 0)
  if (o.rest ?? 100) await sleep(o.rest ?? 100)
  await p.mouse('mousePressed', at.x, at.y, 1)
  await p.mouse('mouseReleased', at.x, at.y, 0)
  await p.waitFor('__pc.S.done', 16_000 * rate)
  await sleep(1000)
  await p.waitFor('__pc.S.recDone', 3000)
  return p.js<Shown>(`(() => {
    const S = __pc.S, ok = S.frame !== null && S.t0 !== null, end = ok ? S.frame : performance.now()
    const ts = S.ts, gaps = ts.slice(1).map((t, i) => t - ts[i]), span = ts.length > 1 ? ts[ts.length - 1] - ts[0] : 0
    const ev = __pc.ev.filter(e => e[3] && e[1] >= S.t0 - 1).map(e => e[2])
    const lt = __pc.lt.filter(([s, d]) => s + d > S.t0 && s < end).length
    const after = __pc.lt.filter(([s, d]) => s + d > end && s < end + 1000).length
    return { ms: ok ? S.frame - S.t0 : null, fullMs: S.full !== null && S.t0 !== null ? S.full - S.t0 : null,
      fps: span > 0 ? (gaps.length * 1000) / span : null, longestMs: gaps.length ? Math.max(...gaps) : null, readyMs: S.ready !== null ? S.ready - S.t0 : null, eventMs: ev.length ? Math.max(...ev) : null,
      longTasks: lt, longTasksAfter: after, worker: __pc.worker(document.querySelector('.wp-stage')) }
  })()`).then(s => ({ ...s, kb: jsKB(scripts, from) }))
}

/** `full`: the time to the later state too; `frames`: the frame rate and longest frame over the 1 s after it shows. */
function addShown(scenario: string, rate: number, s: Shown | null, o: { full?: boolean; frames?: boolean } = {}) {
  report.add(scenario, 'frame_ms', rate, s?.ms ?? null)
  if (o.full) report.add(scenario, 'full_ms', rate, s?.fullMs ?? null)
  if (o.frames) {
    report.add(scenario, 'fps_after_1s', rate, s?.fps ?? null, 'fps', 'higher')
    report.add(scenario, 'longest_frame_after_ms', rate, s?.longestMs ?? null)
  }
  // Event Timing reports nothing under 16 ms: no entry means at most 16
  report.add(scenario, 'event_ms', rate, s ? s.eventMs ?? 16 : null)
  report.add(scenario, 'long_tasks', rate, s ? s.longTasks : null, 'count')
  report.add(scenario, 'long_tasks_next_1s', rate, s ? s.longTasksAfter : null, 'count')
  report.add(scenario, 'js_gz', rate, s ? s.kb.gz : null, 'kB')
  report.add(scenario, 'js_raw', rate, s ? s.kb.raw : null, 'kB')
  if (s?.worker) report.notes.push(`${scenario} @${rate}×: the card draws in a worker canvas, so its first frame is out of reach here`)
}

async function closeDialog(p: Page, open: string) {
  await p.key('Escape', 'Escape', 27)
  await p.waitFor(`!(${open})()`, 5000)
  await sleep(300)
  await p.waitFor('__pc.quietFor(500)', 4000)
}

interface Menu { name: string; path: string; ready?: string; btn: string; open: string; then?: string; rest?: number }
/** One menu cold then warm, on its own fresh page. */
async function menu(rate: number, m: Menu) {
  const { p, scripts } = await fresh(rate)
  try {
    await load(p, m.path, `${m.ready ? `${m.ready} && ` : ''}!!document.querySelector(${q(m.btn)})`, rate)
    const o = { rest: m.rest, then: m.then }, shown = { full: !!m.then, frames: true }
    addShown(`${m.name}.cold`, rate, await press(p, scripts, m.btn, m.open, rate, o), shown)
    await closeDialog(p, m.open)
    addShown(`${m.name}.warm`, rate, await press(p, scripts, m.btn, m.open, rate, o), shown)
    errorsOf(p)
  } finally { await p.close() }
}

/** (a), (b) */
async function menus(rate: number) {
  await menu(rate, { name: 'palette', path: '/', btn: PALETTE_BTN, open: PALETTE_OPEN, then: PALETTE_FULL })
  await menu(rate, { name: 'help', path: '/', btn: HELP_BTN, open: HELP_OPEN })
}

/** (a2): THEME and DISPLAY open on 100 ms of hover too, so their press comes with no rest */
const BAR = (name: string, path: string): Menu[] => [
  { name: `theme.${name}`, path, btn: THEME_BTN, open: THEME_OPEN, rest: 0 },
  { name: `display.${name}`, path, btn: DISPLAY_BTN, open: DISPLAY_OPEN, rest: 0 },
]
async function menusAll(rate: number) {
  for (const m of [...BAR('all', '/'), { name: 'more.all', path: '/', ready: `!!document.querySelector('.browse-count')`, btn: ROW_MORE_BTN, open: ROW_MORE_OPEN }]) await menu(rate, m)
}
async function menusCard(rate: number) {
  for (const m of [...BAR('board', '/components/'), { name: 'more.card', path: '/widget/timer/', ready: `(${CARD_DRAWN})()`, btn: CARD_MORE_BTN, open: CARD_MORE_OPEN }]) await menu(rate, m)
}

/** (c): a card's page from its board, until the card's first drawn frame. */
async function open(rate: number) {
  for (const [name, board, id] of [['card.light', 'components', 'ui-toggle'], ['card.heavy', 'pond', 'pond-murmur'], ['card.maple', 'pond', 'pond-maple']] as const) {
    const { p, scripts } = await fresh(rate)
    try {
      const link = openLink(id)
      await load(p, `/${board}/`, `!!document.querySelector(${q(link)})`, rate)
      await center(p, link)
      await p.waitFor('__pc.quietFor(500)', 3000 * rate)
      addShown(name, rate, await press(p, scripts, link, CARD_DRAWN, rate))
      errorsOf(p)
    } finally { await p.close() }
  }
}

/** (d): ALL, filtered and scrolled → card → the page's own back control. */
async function back(rate: number) {
  const { p, scripts } = await fresh(rate)
  try {
    await load(p, '/?tag=clock', `!!document.querySelector('.browse-count') && document.querySelectorAll('.browse-item a.dot-card-row-open').length >= 4`, rate)
    const wantY = await p.js<number>(`(() => { const max = Math.max(0, document.documentElement.scrollHeight - innerHeight); window.scrollTo({ top: Math.min(480, Math.round(max * 0.6)), behavior: 'instant' }); return Math.round(scrollY) })()`)
    await sleep(300)
    await p.waitFor('__pc.quietFor(500)', 3000 * rate)
    // the first open link fully on screen, marked so `press` finds it
    const picked = await p.js<string | null>(`(() => { for (const a of document.querySelectorAll('.browse-item a.dot-card-row-open')) { const r = a.getBoundingClientRect(); if (r.top > 90 && r.bottom < innerHeight - 40) { a.setAttribute('data-pc-pick', ''); return a.getAttribute('href') } } return null })()`)
    if (!picked) { report.notes.push(`back @${rate}×: no open link on screen at y=${wantY}`); return }
    addShown('all.open', rate, await press(p, scripts, '[data-pc-pick]', CARD_DRAWN, rate))
    await settle(p, rate, 500)
    const s = await press(p, scripts, BACK_BTN, LIST_SHOWN, rate)
    addShown('all.back', rate, s)
    await sleep(500)
    const st = await p.js<{ path: string; search: string; tab: boolean; y: number }>(`({ path: location.pathname, search: location.search, tab: !!document.querySelector('.board-group-tabs [data-board="all"][aria-current="page"]'), y: Math.round(scrollY) })`)
    report.flag('all.back', 'landed_on_all', rate, st.path === '/')
    report.flag('all.back', 'all_tab_current', rate, st.path === '/' && st.tab)
    report.flag('all.back', 'filter_kept', rate, st.path === '/' && /tag=clock/.test(st.search))
    report.flag('all.back', 'scroll_kept', rate, st.path === '/' && Math.abs(st.y - wantY) <= 80)
    if (rate === RATES[0] && report.flags.get(`all.back/landed_on_all@${rate}x`)?.values.length === 1) report.notes.push(`back: opened ${picked}, landed on ${st.path}${st.search}`)
    errorsOf(p)
  } finally { await p.close() }
}

/** In-page frame recorder on the unwrapped rAF: frame timestamps until stopped. */
const REC_START = `(() => { const R = __pc.rec = { ts: [], on: true }; const f = t => { R.ts.push(t); if (R.on) __pc.raf(f) }; __pc.raf(f); return 1 })()`
const frameStats = `(() => {
  __pc.rec.on = false; const ts = __pc.rec.ts, d = ts.slice(1).map((t, i) => t - ts[i]); const s = [...d].sort((a, b) => a - b)
  const vsync = Math.max(1000 / 120, Math.min(1000 / 30, __pc.vsync || 1000 / 60))
  return { frames: ts.length, span: ts.length ? ts[ts.length - 1] - ts[0] : 0, dropped: d.reduce((a, x) => a + Math.max(0, Math.round(x / vsync) - 1), 0), max: s.length ? s[s.length - 1] : 0, from: ts[0] ?? 0, to: ts[ts.length - 1] ?? 0 }
})()`

/** (e): ALL, top to bottom, 400 px wheel steps every 50 ms. */
async function scroll(rate: number) {
  const { p } = await fresh(rate)
  try {
    await load(p, '/', `!!document.querySelector('.browse-count')`, rate)
    await p.js(`window.scrollTo({ top: 0, behavior: 'instant' }), 1`)
    await p.mouse('mouseMoved', W / 2, H / 2, 0)
    // the display's frame period, from half a second at rest
    await p.js(REC_START); await sleep(500)
    await p.js(`(() => { __pc.rec.on = false; const t = __pc.rec.ts, d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b); __pc.vsync = d[Math.floor(d.length / 2)]; return 1 })()`)
    await p.js(REC_START)
    const t0 = performance.now()
    let steps = 0, bottom = false
    while (steps < 400 && performance.now() - t0 < 30_000) {
      await p.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: W / 2, y: H / 2, deltaX: 0, deltaY: 400 })
      steps++
      await sleep(50)
      if (steps % 5 === 0) bottom = await p.js<boolean>('scrollY + innerHeight >= document.documentElement.scrollHeight - 4')
      if (bottom) break
    }
    await sleep(500)
    const f = await p.js<{ frames: number; span: number; dropped: number; max: number; from: number; to: number }>(frameStats)
    const lt = await p.js<[number, number][]>('__pc.lt')
    const inWin = tasksIn(lt, f.from, f.to)
    report.add('all.scroll', 'dropped_frames', rate, f.dropped, 'count')
    report.add('all.scroll', 'longest_frame_ms', rate, f.max)
    report.add('all.scroll', 'long_tasks', rate, inWin.length, 'count')
    report.add('all.scroll', 'blocking_ms', rate, blocking(inWin))
    report.add('all.scroll', 'duration_ms', rate, f.span)
    report.add('all.scroll', 'wheel_steps', rate, steps, 'count')
    report.flag('all.scroll', 'reached_bottom', rate, bottom)
    errorsOf(p)
  } finally { await p.close() }
}

/** The posts the blog slice opens (`PERF_BLOG_POSTS`, a comma list of slugs; perf-ab.yml's `blog_posts` input). */
const BLOG_POSTS = (process.env.PERF_BLOG_POSTS || 'living-matter').split(',').map(s => s.trim()).filter(s => /^[a-z0-9-]+$/.test(s))

/** In the page: the first frame that shows the post's body (its contents list, which Doc.tsx renders from the parsed
 * post), as `__pc.body`. Section titles draw only near the viewport, so they can't mark it. */
const BODY_SHOWN = String.raw`(() => {
  const P = window.__pc
  if (!P || location.pathname.indexOf('/blog/') !== 0) return
  const look = () => { if (P.body === undefined && document.querySelector('nav.toc')) { P.body = -1; mo.disconnect(); P.afterPaint(t => { P.body = t }) } }
  const mo = new MutationObserver(look)
  mo.observe(document, { childList: true, subtree: true })
})()`

/**
 * (f): each post opened cold: its title drawn, its body shown (`body_shown_ms`), the main thread's busy time (CDP
 * TaskDuration and ScriptDuration) from the navigation to the frame that shows the body, the JS fetched by then, and
 * the long tasks until then. The slice is `blog` for living-matter alone, else `blog.<slug>`.
 */
async function blog(rate: number) {
  for (const slug of BLOG_POSTS) {
    const { p, scripts } = await fresh(rate)
    const name = BLOG_POSTS.length === 1 && slug === 'living-matter' ? 'blog' : `blog.${slug}`
    try {
      await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: BODY_SHOWN })
      await p.cdp('Performance.enable')
      const metric = async () => Object.fromEntries(((await p.cdp('Performance.getMetrics')).result?.metrics ?? []).map((m: { name: string; value: number }) => [m.name, m.value]))
      const m0 = await metric(), from = performance.now()
      await p.cdp('Page.navigate', { url: `${BASE}blog/${slug}/` })
      // resolves in the page as soon as the body's frame is out, so the busy time stops there
      const shown = await p.js<boolean>(`new Promise(done => { const t = performance.now(); const c = () => (window.__pc && __pc.body > 0) ? done(true) : performance.now() - t > ${15_000 * rate} ? done(false) : setTimeout(c, 5); c() })`, 20_000 * rate).catch(() => false)
      const m1 = await metric()
      const kb = jsKB(scripts, from)
      if (!shown) report.notes.push(`${slug} @${rate}×: the post body never showed`)
      await p.waitFor('__pc.titles.h1 !== undefined && __pc.titles.h1 !== -1', 3000 * rate)
      const r = await p.js<{ h1?: number; body?: number; fcp: number | null; lt: [number, number][] }>(`({ h1: __pc.titles.h1, body: __pc.body, fcp: __pc.fcp, lt: __pc.lt })`)
      const pos = (v?: number) => (v !== undefined && v > 0 ? v : null)
      const until = tasksIn(r.lt, 0, pos(r.body) ?? 0)
      report.add(name, 'post_title_ms', rate, pos(r.h1))
      report.add(name, 'body_shown_ms', rate, pos(r.body))
      report.add(name, 'main_thread_ms', rate, shown ? (m1.TaskDuration - m0.TaskDuration) * 1000 : null)
      report.add(name, 'script_ms', rate, shown ? (m1.ScriptDuration - m0.ScriptDuration) * 1000 : null)
      report.add(name, 'js_gz', rate, shown ? kb.gz : null, 'kB')
      report.add(name, 'fcp_ms', rate, r.fcp)
      report.add(name, 'long_tasks', rate, shown ? until.length : null, 'count')
      report.add(name, 'blocking_ms', rate, shown ? blocking(until) : null)
      errorsOf(p)
    } finally { await p.close() }
  }
}

/** (g): one page a card and rate, `runs` windows of 3 s, numbered from `pair`. */
async function frames(rate: number, id: string, runs: number, pair = 0) {
  const { p } = await fresh(rate)
  try {
    await p.cdp('Performance.enable')
    await load(p, `/widget/${id}/`, `(${CARD_DRAWN})()`, rate)
    await sleep(1000)
    const metric = async () => Object.fromEntries(((await p.cdp('Performance.getMetrics')).result?.metrics ?? []).map((m: { name: string; value: number }) => [m.name, m.value]))
    for (let i = 0; i < runs && performance.now() < stopAt; i++) {
      report.pair = pair + i
      const m0 = await metric()
      await p.js(`(__pc.work = [], ${REC_START})`)
      await sleep(3000)
      const f = await p.js<{ frames: number; span: number }>(frameStats)
      const work = await p.js<number[]>(`(() => { const by = new Map(); for (const [ts, ms] of __pc.work) by.set(ts, (by.get(ts) || 0) + ms); __pc.work = null; return [...by.values()] })()`)
      const m1 = await metric()
      const sorted = [...work].sort((a, b) => a - b)
      report.add(`frames.${id}`, 'raf_ms_per_frame', rate, sorted.length ? sorted[Math.floor(sorted.length / 2)] : null)
      report.add(`frames.${id}`, 'task_ms_per_frame', rate, f.frames > 1 ? ((m1.TaskDuration - m0.TaskDuration) * 1000) / (f.frames - 1) : null)
      report.add(`frames.${id}`, 'fps', rate, f.span > 0 ? ((f.frames - 1) * 1000) / f.span : null, 'fps', 'higher')
    }
    errorsOf(p)
  } finally { await p.close() }
}

/** (h): one first visit, settled. */
async function pageLoad(rate: number, path: string) {
  const { p, scripts } = await fresh(rate)
  try {
    await p.cdp('Performance.enable')
    const m0 = await counters(p), from = performance.now()
    await p.cdp('Page.navigate', { url: BASE + path.replace(/^\//, '') })
    await p.waitFor(`document.readyState === 'complete' && __pc.fcp !== null`, 30_000 * rate)
    await settle(p, rate, 2000)
    busy(`load${path}`, '', rate, m0, await counters(p))
    const r = await p.js<{ fcp: number | null; lcp: number[]; ls: [number, number][]; lt: [number, number][]; now: number }>(`({ fcp: __pc.fcp, lcp: __pc.lcp, ls: __pc.ls, lt: __pc.lt, now: performance.now() })`)
    report.add(`load${path}`, 'fcp_ms', rate, r.fcp)
    report.add(`load${path}`, 'lcp_ms', rate, r.lcp.length ? r.lcp[r.lcp.length - 1] : null)
    report.add(`load${path}`, 'tbt_ms', rate, r.fcp === null ? null : blocking(tasksIn(r.lt, r.fcp, r.now)))
    report.add(`load${path}`, 'cls', rate, cls(r.ls), 'score')
    report.add(`load${path}`, 'long_tasks', rate, tasksIn(r.lt, 0, r.now).length, 'count')
    report.add(`load${path}`, 'js_gz', rate, jsKB(scripts, from).gz, 'kB')
    errorsOf(p)
  } finally { await p.close() }
}

/** The routes the load-c slice opens (`PERF_LOAD_ROUTES`, a comma list of paths; perf-ab.yml's `load_routes`). */
const LOAD_ROUTES = (process.env.PERF_LOAD_ROUTES || '/widget/mirror-camera/,/widget/pond-maple/').split(',').map(s => s.trim()).filter(s => /^\/[a-z0-9/-]*$/.test(s))
/** Board cards whose first draw load-c times on a board page (`PERF_PX_CARDS`, a comma list of card ids; #794). */
const PX_CARDS = (process.env.PERF_PX_CARDS || 'phys-splash,phys-ink,phys-flag,phys-pit,heal-mirror,heal-xray,tree-timelines,tree-canopy').split(',').map(s => s.trim())
/** A first-visit page at Lighthouse's phone size (412 × 823 at 1.75×, touch) at `rate`, with the script fetch log (#707). */
async function mobile(rate: number) {
  const p = await launch(412, 823)
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true })
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INIT })
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INPUT_INIT })
  await p.cdp('Network.enable')
  if (!report.chrome) report.chrome = (await p.cdp('Browser.getVersion')).result?.product ?? ''
  if (rate > 1) await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  const scripts: { url: string; at: number; bytes: number }[] = [], byId = new Map<string, { url: string; at: number; bytes: number }>()
  p.on('Network.requestWillBeSent', e => { const u = String(e.request?.url ?? ''); if (/\.m?js(\?|$)/.test(u)) { const r = { url: u, at: performance.now(), bytes: 0 }; byId.set(e.requestId, r); scripts.push(r) } })
  p.on('Network.loadingFinished', e => { const r = byId.get(e.requestId); if (r) r.bytes = e.encodedDataLength ?? 0 })
  return { p, scripts }
}
/** (h2): one first visit at phone size, settled (#707). */
async function mobileLoad(rate: number, path: string) {
  const { p, scripts } = await mobile(rate)
  try {
    await p.cdp('Performance.enable')
    const m0 = await counters(p), from = performance.now(), traced = tracing(rate, report.pair)
    if (traced) await traceStart(p)
    await p.cdp('Page.navigate', { url: BASE + path.replace(/^\//, '') })
    await p.waitFor(`document.readyState === 'complete' && __pc.fcp !== null`, 30_000 * rate)
    await settle(p, rate, 2000)
    // the longest frames of the first two runs, with their scripts and forced layout, to name the longest task (#794)
    const loaf = await p.js<Loaf[]>('__pc.inp.loaf')
    if (report.pair <= 1) for (const f of loaf.filter(([, d]) => d > 50).sort((a, b) => b[1] - a[1]).slice(0, 3)) report.notes.push(`load-m${path} @${rate}× run ${report.pair}: at ${Math.round(f[0])} ms ${frameLine(f)}`)
    if (traced) await traceEnd(p, `trace-${SIDE}-load-m${path.replace(/\//g, '.')}-${rate}x-${report.pair}`, { loaf, origin: await p.js<number>('performance.timeOrigin') })
    busy(`load-m${path}`, '', rate, m0, await counters(p))
    // card_px: the first draw call on the card page's canvas (INIT's draw hooks), ms from navigation start. A canvas
    // can't be the LCP element, so this is when a card page's card shows (#794); null on a page without a card stage
    const r = await p.js<{ fcp: number | null; lcp: number[]; ls: [number, number][]; lt: [number, number][]; now: number; px: number | null }>(`({ fcp: __pc.fcp, lcp: __pc.lcp, ls: __pc.ls, lt: __pc.lt, now: performance.now(), px: (() => { const c = [...document.querySelectorAll('.wp-stage canvas')].map(c => c.__pcAt).filter(t => t !== undefined); return c.length ? Math.min(...c) : null })() })`)
    const all = tasksIn(r.lt, 0, r.now), sc = `load-m${path}`
    report.add(sc, 'fcp_ms', rate, r.fcp)
    report.add(sc, 'lcp_ms', rate, r.lcp.length ? r.lcp[r.lcp.length - 1] : null)
    report.add(sc, 'tbt_ms', rate, r.fcp === null ? null : blocking(tasksIn(r.lt, r.fcp, r.now)))
    report.add(sc, 'cls', rate, cls(r.ls), 'score')
    report.add(sc, 'long_tasks', rate, all.length, 'count')
    report.add(sc, 'longest_task_ms', rate, all.length ? Math.max(...all.map(([, d]) => d)) : 0)
    if (path.startsWith('/widget/')) report.add(sc, 'card_px_ms', rate, r.px)
    // on a board: each listed card's first draw call (#794 warm-ups), ms from navigation start; a card that never drew
    // in the window (too far down) is left out
    else for (const [id, at] of await p.js<[string, number][]>(`[...document.querySelectorAll('[data-card-id]')].flatMap(el => { const c = el.querySelector('canvas'); return c && c.__pcAt !== undefined ? [[el.dataset.cardId, c.__pcAt]] : [] })`))
      if (PX_CARDS.includes(id)) report.add(sc, `px_${id}_ms`, rate, at)
    report.add(sc, 'js_gz', rate, jsKB(scripts, from).gz, 'kB')
    errorsOf(p)
  } finally { await p.close() }
}

/** (k): ALL at phone size with every card listed (#707). SHOW MORE by script until it goes (each press waits for its
 * cards and a frame), settled; then a wheel scroll to the end, 1,000 px a step every 50 ms. */
async function allEvery(rate: number) {
  const { p } = await mobile(rate)
  const sc = 'all-every', X = 206, Y = 400
  try {
    await p.cdp('Performance.enable')
    await load(p, '/', `!!document.querySelector('.browse-more .pill-btn')`, rate)
    const m0 = await counters(p)
    let presses = 0
    while (presses < 60 && await p.js<boolean>(`!!document.querySelector('.browse-more .pill-btn')`)) {
      await p.js(`new Promise(done => { const n = document.querySelectorAll('.browse-item').length; document.querySelector('.browse-more .pill-btn').click()
        const t = performance.now(), c = () => document.querySelectorAll('.browse-item').length > n || performance.now() - t > 10000 ? requestAnimationFrame(() => requestAnimationFrame(done)) : setTimeout(c, 10); c() })`, 30_000 * rate)
      presses++
    }
    await settle(p, rate)
    const m1 = await counters(p)
    const listed = await p.js<{ items: number; nodes: number }>(`({ items: document.querySelectorAll('.browse-item').length, nodes: document.getElementsByTagName('*').length })`)
    busy(sc, 'more_', rate, m0, m1)
    report.add(sc, 'presses', rate, presses, 'count')
    report.add(sc, 'cards', rate, listed.items, 'count')
    report.add(sc, 'elements', rate, listed.nodes, 'count')
    await p.js(`window.scrollTo({ top: 0, behavior: 'instant' }), 1`); await sleep(500)
    await p.js(REC_START); await sleep(500)
    await p.js(`(() => { __pc.rec.on = false; const t = __pc.rec.ts, d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b); __pc.vsync = d[Math.floor(d.length / 2)]; return 1 })()`)
    const m2 = await counters(p)
    await p.js(REC_START)
    const t0 = performance.now()
    let steps = 0, bottom = false
    while (steps < 400 && performance.now() - t0 < 60_000) {
      await p.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: X, y: Y, deltaX: 0, deltaY: 1000 })
      steps++
      await sleep(50)
      if (steps % 5 === 0) bottom = await p.js<boolean>('scrollY + innerHeight >= document.documentElement.scrollHeight - 4')
      if (bottom) break
    }
    await sleep(500)
    const f = await p.js<{ frames: number; span: number; dropped: number; max: number; from: number; to: number }>(frameStats)
    const m3 = await counters(p)
    const inWin = tasksIn(await p.js<[number, number][]>('__pc.lt'), f.from, f.to)
    busy(sc, 'scroll_', rate, m2, m3)
    report.add(sc, 'scroll_dropped_frames', rate, f.dropped, 'count')
    report.add(sc, 'scroll_blocking_ms', rate, blocking(inWin))
    report.add(sc, 'scroll_steps', rate, steps, 'count')
    report.add(sc, 'cls', rate, cls(await p.js<[number, number][]>('__pc.ls')), 'score')
    report.flag(sc, 'reached_bottom', rate, bottom)
    errorsOf(p)
  } finally { await p.close() }
}

/** (j): a tap on kintsugi's plate (#707), at Lighthouse's phone size: a finger held 70 ms on the plate's centre, as a
 * quick tap (a lifted touch replays its press, `useControlInput`). `?probe=1` exposes the card's tap count
 * (`__kintsugi`, workshop-kintsugi.ts). A mouse click sent with no hold landed between two frames and was lost. */
const PLATE_HOLD_MS = 70
async function plateTap(rate: number) {
  const { p } = await mobile(rate)
  const sc = 'plate-tap.kintsugi'
  try {
    await load(p, '/widget/mat-kintsugi/?probe=1', `(${CARD_DRAWN})() && !!globalThis.__kintsugi`, rate)
    const at = await center(p, '.wp-stage canvas')
    if (!at) { report.notes.push('plate-tap: no plate'); return }
    await p.js(`(globalThis.__pcUp = null, addEventListener('pointerup', e => { globalThis.__pcUp = e.timeStamp }, { capture: true, once: true }), __pc.arm(() => (globalThis.__kintsugi.taps() || 0) >= 1, ${15_000 * rate}))`)
    const pt = [{ x: at.x, y: at.y, id: 0, radiusX: 2, radiusY: 2, force: 1 }]
    await p.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt })
    await sleep(PLATE_HOLD_MS)
    await p.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await p.waitFor('__pc.S.done', 16_000 * rate)
    await sleep(1000)
    await p.waitFor('__pc.S.recDone', 3000)
    // the 3 s from the touch: the cracks run out (0.55 s), the shards part and spring back, the seams start to fill
    await sleep(1200)
    const w = await p.js<{ ms: number | null; lift: number | null; ev: number | null; n: number; block: number; max: number; frame: number | null }>(`(() => {
      const S = __pc.S, ok = S.frame !== null && S.t0 !== null, a = S.t0 ?? performance.now(), up = globalThis.__pcUp
      const lt = __pc.lt.filter(([s, d]) => s + d > a && s < a + 3000), ev = __pc.ev.filter(e => e[3] && e[1] >= a - 1).map(e => e[2])
      const ts = S.ts, gaps = ts.slice(1).map((t, i) => t - ts[i])
      return { ms: ok ? S.frame - S.t0 : null, lift: ok && up !== null ? S.frame - up : null, ev: ev.length ? Math.max(...ev) : null,
        n: lt.length, block: lt.reduce((x, [, d]) => x + Math.max(0, d - 50), 0), max: lt.length ? Math.max(...lt.map(([, d]) => d)) : 0, frame: gaps.length ? Math.max(...gaps) : null }
    })()`)
    if (w.ms === null) report.notes.push(`plate-tap @${rate}× run ${report.pair}: the tap did not break the plate`)
    // the longest frames of the first three runs from the touch on, with their scripts: what held the tap up (#707)
    if (report.pair <= 2) {
      const lf = await p.js<{ t0: number; loaf: Loaf[] }>(`({ t0: __pc.S.t0 ?? 0, loaf: __pc.inp.loaf })`)
      for (const f of lf.loaf.filter(([s, d]) => d > 50 && s + d > lf.t0 && s < lf.t0 + 3000).sort((a, b) => b[1] - a[1]).slice(0, 4))
        report.notes.push(`plate-tap @${rate}× run ${report.pair}: ${Math.round(f[0] - lf.t0)} ms after the touch, ${frameLine(f)}`)
    }
    report.add(sc, 'frame_ms', rate, w.ms)
    report.add(sc, 'lift_ms', rate, w.lift)
    report.add(sc, 'event_ms', rate, w.ms === null ? null : w.ev ?? 16)
    report.add(sc, 'longest_frame_1s_ms', rate, w.ms === null ? null : w.frame)
    report.add(sc, 'long_tasks_3s', rate, w.ms === null ? null : w.n, 'count')
    report.add(sc, 'blocking_3s_ms', rate, w.ms === null ? null : w.block)
    report.add(sc, 'longest_task_3s_ms', rate, w.ms === null ? null : w.max)
    errorsOf(p)
  } finally { await p.close() }
}

/** The card page's sampled facts have landed (its caption renderer is filled in, no longer '…'). */
const FACTS_READY = `() => { const r = document.querySelector('.wp-renderer'); return !!r && r.textContent.trim() !== '…' && r.textContent.trim().length > 0 }`
const CARD_IDLE_LIST = [['ui-toggle', 'components'], ['silhouette', 'henry3'], ['pond-koi', 'pond'], ['pond-murmur', 'pond']] as const

/** (#765): post-paint idle work on card pages opened from their board, plus cold pond-koi (follows time of day). */
async function cardIdle(rate: number) {
  for (const [id, board] of CARD_IDLE_LIST) {
    const { p, scripts } = await fresh(rate)
    try {
      const link = openLink(id)
      await load(p, `/${board}/`, `!!document.querySelector(${q(link)})`, rate)
      await center(p, link)
      await p.waitFor('__pc.quietFor(500)', 3000 * rate)
      const s = await press(p, scripts, link, CARD_DRAWN, rate, { then: FACTS_READY })
      // wait until 3 s after first paint so requestIdleCallback (timeout 2000) and any follow-up frame finish
      const extra = await p.js<{ wait: number }>(`(() => { const end = __pc.S.frame ?? performance.now(); return { wait: Math.max(0, 3000 - (performance.now() - end)) } })()`)
      if (extra.wait > 0) await sleep(extra.wait)
      await p.waitFor('__pc.quietFor(300)', 2000 * rate)
      const w = await p.js<{ openBlock: number; afterCount: number; afterBlock: number; afterMax: number }>(`(() => {
        const S = __pc.S, ok = S.frame !== null && S.t0 !== null, end = ok ? S.frame : performance.now()
        const openLt = ok ? __pc.lt.filter(([a, d]) => a + d > S.t0 && a < end) : []
        const afterLt = __pc.lt.filter(([a, d]) => a + d > end && a < end + 3000)
        const block = xs => xs.reduce((s, [, d]) => s + Math.max(0, d - 50), 0)
        return { openBlock: block(openLt), afterCount: afterLt.length, afterBlock: block(afterLt), afterMax: afterLt.length ? Math.max(...afterLt.map(([, d]) => d)) : 0 }
      })()`)
      const sc = `card-idle.${id}`
      report.add(sc, 'frame_ms', rate, s?.ms ?? null)
      report.add(sc, 'facts_after_ms', rate, s && s.ms !== null && s.fullMs !== null ? Math.max(0, s.fullMs - s.ms) : null)
      report.add(sc, 'event_ms', rate, s ? s.eventMs ?? 16 : null)
      report.add(sc, 'open_blocking_ms', rate, s ? w.openBlock : null)
      report.add(sc, 'after_long_tasks', rate, s ? w.afterCount : null, 'count')
      report.add(sc, 'after_blocking_ms', rate, s ? w.afterBlock : null)
      report.add(sc, 'after_max_task_ms', rate, s ? w.afterMax : null)
      errorsOf(p)
    } finally { await p.close() }
  }
  // cold load of a card whose facts follow the time of day (pond-koi): idle re-sample after first paint
  const { p } = await fresh(rate)
  try {
    await p.cdp('Page.navigate', { url: `${BASE}widget/pond-koi/` })
    await p.waitFor(`(${CARD_DRAWN})()`, 30_000 * rate)
    const end = await p.js<number>('performance.now()')
    await sleep(3000)
    await p.waitFor('__pc.quietFor(300)', 2000 * rate)
    const w = await p.js<{ fcp: number | null; afterCount: number; afterBlock: number; afterMax: number; tbt: number }>(`(() => {
      const end = ${end}, afterLt = __pc.lt.filter(([a, d]) => a + d > end && a < end + 3000)
      const fcpLt = __pc.fcp === null ? [] : __pc.lt.filter(([a, d]) => a + d > __pc.fcp && a < end + 3000)
      const block = xs => xs.reduce((s, [, d]) => s + Math.max(0, d - 50), 0)
      return { fcp: __pc.fcp, afterCount: afterLt.length, afterBlock: block(afterLt), afterMax: afterLt.length ? Math.max(...afterLt.map(([, d]) => d)) : 0, tbt: block(fcpLt) }
    })()`)
    report.add('card-idle.cold.pond-koi', 'tbt_ms', rate, w.fcp === null ? null : w.tbt)
    report.add('card-idle.cold.pond-koi', 'after_long_tasks', rate, w.afterCount, 'count')
    report.add('card-idle.cold.pond-koi', 'after_blocking_ms', rate, w.afterBlock)
    report.add('card-idle.cold.pond-koi', 'after_max_task_ms', rate, w.afterMax)
    errorsOf(p)
  } finally { await p.close() }
}

/** (#765): first tap response on a card page opened from its board, as soon as the open View Transition clears. */
async function cardTap(rate: number) {
  for (const [id, board] of [['ui-toggle', 'components'], ['pond-koi', 'pond'], ['pond-murmur', 'pond']] as const) {
    const { p, scripts } = await fresh(rate)
    try {
      const link = openLink(id)
      await load(p, `/${board}/`, `!!document.querySelector(${q(link)})`, rate)
      await center(p, link)
      await p.waitFor('__pc.quietFor(500)', 3000 * rate)
      const at = await center(p, link)
      if (!at) { report.notes.push(`card-tap: no ${link}`); continue }
      await p.mouse('mouseMoved', at.x, at.y, 0)
      await sleep(100)
      await p.mouse('mousePressed', at.x, at.y, 1)
      await p.mouse('mouseReleased', at.x, at.y, 0)
      await p.waitFor(`(${CARD_DRAWN})() && !!document.querySelector(${q(CARD_MORE_BTN)})`, 15_000 * rate)
      // open uses a View Transition that blocks pointer hits while it runs; tap MORE as soon as it clears
      await p.waitFor(`document.getAnimations().every(a => !(a.effect && a.effect.pseudoElement && a.effect.pseudoElement.startsWith('::view-transition')))`, 2000 * rate)
      const s = await press(p, scripts, CARD_MORE_BTN, CARD_MORE_OPEN, rate, { rest: 0 })
      report.add(`card-tap.${id}`, 'frame_ms', rate, s?.ms ?? null)
      report.add(`card-tap.${id}`, 'event_ms', rate, s ? s.eventMs ?? 16 : null)
      report.add(`card-tap.${id}`, 'long_tasks', rate, s ? s.longTasks : null, 'count')
      errorsOf(p)
    } finally { await p.close() }
  }
}

function errorsOf(p: Page) {
  for (const l of p.logs) (l.startsWith('exception:') ? report.errors : report.notes).push(l.slice(0, 300))
  p.logs.length = 0
}

/** The card-open slices' pages (perf-compare/card.ts): the phone is load-c's, the desktop `fresh`, both with the input log. */
const cardCtx: CardCtx = {
  page: async (rate, isPhone) => {
    if (isPhone) return (await mobile(rate)).p
    const { p } = await fresh(rate)
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INPUT_INIT })
    return p
  },
  base: () => BASE, report: () => report, settle: (p, rate) => settle(p, rate, 1500), errorsOf,
}

const RUNNERS: Record<Exclude<Slice, 'frames'>, (rate: number) => Promise<void>> = {
  menus, 'menus-all': menusAll, 'menus-card': menusCard, open, back, scroll, blog,
  input: rate => input({ phone, base: () => BASE, side: () => SIDE, report: () => report, settle, errorsOf }, rate),
  'card-idle': cardIdle, 'card-tap': cardTap, 'plate-tap': plateTap, 'all-every': allEvery,
  'load-c': async rate => { for (const r of LOAD_ROUTES) await mobileLoad(rate, r) },
  'card-open': rate => cardOpen(cardCtx, rate, true),
  'card-open-d': rate => cardOpen(cardCtx, rate, false),
  'load-a': async rate => { for (const r of ['/', '/components/']) await pageLoad(rate, r) },
  'load-b': async rate => { for (const r of ['/widget/timer/', '/widget/pond-murmur/']) await pageLoad(rate, r) },
}

// one side (a URL) or two (A/B: both builds served here); `order(i)` flips them on odd runs
const servers = AB ? await Promise.all(AB.map((dir, k) => serveDist(4318 + k, dir))) : []
const sides: (Side & { url: string })[] = AB
  ? AB.map((dir, k) => ({ ...sideOf(k ? 'head' : 'base', dir, new Report(only.join('+'), RUNS, RATES)), url: servers[k].url }))
  : [{ name: 'base', ref: '', sha: '', dir: 'dist', report, url: BASE }]
const measure = (s: typeof sides[number]) => { BASE = s.url; DIST = s.dir; SIDE = s.name; report = s.report }
const order = (i: number) => (i % 2 ? [...sides].reverse() : sides)
const BLOCKS = Math.min(3, RUNS)
/** The cards the frames slice times (`PERF_FRAME_CARDS`, a comma list of ids; perf-ab.yml's `frame_cards` input). */
const FRAME_CARDS = (process.env.PERF_FRAME_CARDS || 'ui-loaders,pond-koi,pond-murmur').split(',').map(s => s.trim()).filter(s => /^[a-z0-9-]+$/.test(s))

/** A/B: one unrecorded first visit to each side, so neither pays for Chrome's cold start or a cold disk in run 0. */
async function warm() {
  for (const s of sides) {
    measure(s); report = new Report('warm', 1, [1])
    try {
      const { p } = await fresh(1)
      try { await p.cdp('Page.navigate', { url: BASE }); await p.waitFor(`document.readyState === 'complete'`, 30_000) } finally { await p.close() }
    } catch (e) { console.log(`perf-compare: warm-up of ${s.name} failed (${(e as Error).message.split('\n')[0]}); measuring anyway`) }
  }
}

let truncated = false
try {
  if (AB) await warm()
  for (const slice of only) {
    if (slice === 'frames') {
      for (const id of FRAME_CARDS) for (const rate of RATES) {
        if (!AB) { await frames(rate, id, RUNS); continue }
        const per = Math.ceil(RUNS / BLOCKS)
        for (let b = 0; b * per < RUNS; b++) for (const s of order(b)) {
          if (performance.now() > stopAt) { truncated = true; continue }
          measure(s); await frames(rate, id, Math.min(per, RUNS - b * per), b * per)
        }
      }
      if (truncated) for (const x of sides) x.report.notes.push('frames: stopped early to stay inside the deadline')
      continue
    }
    runs: for (let i = 0; i < RUNS; i++) {
      for (const rate of RATES) for (const s of order(i)) {
        if (performance.now() > stopAt) { truncated = true; for (const x of sides) x.report.notes.push(`${slice}: stopped in run ${i + 1} of ${RUNS} to stay inside the deadline`); break runs }
        measure(s); report.pair = i; await RUNNERS[slice](rate)
      }
      console.log(`perf-compare ${slice}: run ${i + 1}/${RUNS}`)
    }
  }
} catch (e) {
  report.errors.push(`probe: ${(e as Error).message.split('\n')[0]}`)
} finally {
  const late = truncated || performance.now() > stopAt
  if (AB) {
    const { file, md } = writeAb(sides[0], sides[1], only.join('+'), late)
    process.stdout.write(md)
    console.log(`perf-compare: wrote ${file}`)
  } else {
    const file = report.write(late)
    process.stdout.write(report.markdown())
    console.log(`perf-compare: wrote ${file}`)
  }
  for (const s of servers) s.stop()
}
const errors = sides.reduce((n, s) => n + s.report.errors.length, 0)
if (errors) { console.error(`perf-compare: ${errors} page error(s)`); process.exit(1) }
