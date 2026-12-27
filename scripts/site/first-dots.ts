/**
 * How long a card stays blank on a slow device (#919), in headless Chrome over CDP. Each board opens at 1280 x 800 with
 * the CPU slowed 4x and 6x, and the page scrolls down a screen at a time. For every card it times the wait from the
 * moment the card's drawing area is on screen (an IntersectionObserver entry's time) to its first drawn dots: the first
 * fill, stroke, blit or image put on a canvas inside the card, or the first SVG markup with shapes in it. Nothing in the
 * site has to cooperate, so a build from before #919 measures the same way. Each screen waits for the cards on it to
 * draw (at most `STEP_MS`), then scrolls on.
 *
 * Boards: `--boards a,b` or CARD_BOARDS (a dispatch's `boards`, or the boards a PR reaches); `all` times every board.
 * With neither it times WORLD TREE's board only (scripts/ci/first-dots-plan.ts). `--slice i/n` takes every nth board. The times are a report, never a failure: the 15 longest waits per CPU
 * rate go to the log and the job summary, every row to `.snapshots/first-dots/waits-<slice>.json`.
 *
 * `--sign` adds the loading sign's checks (src/components/waitSign.ts, its CSS in src/components/waitSign.css):
 *  - `sign:late` a card whose first frame is late shows the sign (its opacity reaches `SHOWN` before the card draws);
 *  - `sign:gone` once that card draws the sign is gone (opacity 0, no `data-wait` left);
 *  - `sign:quick` no card that drew within `QUICK_MS` of coming on screen showed any of it (opacity under 0.05);
 *  and PNGs of the late card while it waits and once it drew, at 1280 and 390, dark and light, in `.snapshots/first-dots/`.
 *
 * A/B (`--ab <base dist> <head dist>`): both builds served here, measured in turn on one runner, base first on even
 * runs (`--runs`), so main and a branch compare on the same CPU. `--cards a,b` also times those cards on their own pages.
 *
 *   pnpm exec tsx scripts/site/first-dots.ts <base> [--boards tree,pond|all] [--slice 1/3] [--rates 4,6] [--sign]
 *   pnpm exec tsx scripts/site/first-dots.ts --ab <base dist> <head dist> --boards all [--cards pond-flow] [--runs 2]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { firstDotsBoards } from '../ci/first-dots-plan'
import { findChrome, launch, serveDist, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { report, type Side, type Wait } from './first-dots-report'

if (!findChrome()) { console.log('first-dots: no Chrome found (set $CHROME): skipped'); process.exit(0) }
const argv = process.argv.slice(2)
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }
const BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const asked = (opt('boards') ?? process.env.CARD_BOARDS ?? '').split(',').map(s => s.trim()).filter(Boolean)
const sliceArg = /^(\d+)\/(\d+)$/.exec(opt('slice') ?? '1/1'), SLICE = { i: Number(sliceArg?.[1] ?? 1), n: Number(sliceArg?.[2] ?? 1) }
/** This run's boards: the asked ones (or the default), every `n`th from the `i`th for `--slice i/n`. */
const BOARDS = firstDotsBoards(asked).filter((_, k) => k % SLICE.n === SLICE.i - 1)
const RATES = (opt('rates') ?? '4,6').split(',').map(Number).filter(n => n >= 1)
/** Card pages to time on their own (no queue of other cards), e.g. the worst ones off the boards. */
const CARDS = (opt('cards') ?? '').split(',').map(s => s.trim()).filter(Boolean)
/** `--ab <base dist> <head dist>`: both builds served here and measured in turn, base first on even runs. */
const abAt = argv.indexOf('--ab'), AB = abAt >= 0 ? [argv[abAt + 1], argv[abAt + 2]] : null
const RUNS = Math.max(1, Number(opt('runs') ?? 1) || 1)
const SIGN = argv.includes('--sign')
/** Longest wait per screen for its cards to draw; a card still blank then counts as `> STEP_MS`. */
const STEP_MS = 6000
/** Cards that drew this soon after coming on screen must not show the sign at all. */
const QUICK_MS = 200
/** The sign pulses from nothing up to 0.55 and back: at this much it is plainly showing. */
const SHOWN = .2
/** A card sign's CSS delay once `data-wait` is set and one rise of its pulse (src/components/waitSign.css), to picture
 * it near full strength (ms). */
const SIGN_DELAY = 100, PULSE_MS = 900
const W = 1280, H = 800
const OUT = '.snapshots/first-dots'
mkdirSync(OUT, { recursive: true })
const { assert, done } = checker('first-dots')

/**
 * Installed before any page script. Marks each card body (`.dot-card-body`) with when it first came on screen and
 * when its first dots were drawn; and, for `--sign`, the highest opacity its loading sign reached before that.
 */
const INSTRUMENT = `(() => {
  if (globalThis.__fd) return
  const now = () => performance.now()
  const fd = globalThis.__fd = { bodies: new Set() }
  const lit = el => {
    const b = el && el.closest ? el.closest('.dot-card-body') : null
    if (b && b.__drawn === undefined) b.__drawn = now()
    return !!b
  }
  const P = CanvasRenderingContext2D.prototype
  for (const k of ['fill', 'fillRect', 'drawImage', 'putImageData', 'stroke']) {
    const f = P[k]
    P[k] = function () { const c = this.canvas; if (c && !c.__lit && c.isConnected) c.__lit = lit(c) ? 1 : 2; return f.apply(this, arguments) }
  }
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && e.target.__seen === undefined) e.target.__seen = e.time }, { threshold: 0 })
  const svgLit = s => { if (s.querySelector('svg > :not(defs)')) lit(s) }
  const scan = n => {
    if (n.nodeType !== 1) return
    const bs = n.matches('.dot-card-body') ? [n] : n.querySelectorAll('.dot-card-body')
    for (const b of bs) if (!fd.bodies.has(b)) { fd.bodies.add(b); b.__mount = now(); io.observe(b) }
    const s = n.closest('.dot-svg')
    if (s) svgLit(s); else for (const d of n.querySelectorAll('.dot-svg')) svgLit(d)
  }
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) scan(n) })
    .observe(document, { childList: true, subtree: true })
  // when the sign module marked a body waiting (a mutation record is a microtask, so a busy page doesn't hold it back)
  new MutationObserver(ms => { for (const m of ms) if (m.target.__waitAt === undefined && m.target.hasAttribute('data-wait')) m.target.__waitAt = now() })
    .observe(document, { attributes: true, attributeFilter: ['data-wait'], subtree: true })
  const sign = b => { const s = getComputedStyle(b, '::before'), o = +s.opacity; return s.content === 'none' || s.content === 'normal' || !Number.isFinite(o) ? 0 : o }
  if (${SIGN}) {
    const tick = () => {
      for (const b of fd.bodies) {
        if (!b.isConnected || b.__drawn !== undefined || !b.hasAttribute('data-wait')) continue
        b.__ticks = (b.__ticks ?? 0) + 1
        const o = sign(b); if (o > (b.__sign ?? 0)) b.__sign = o
        if (o >= ${SHOWN} && b.__shownAt === undefined) b.__shownAt = now()
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  fd.sign = sign
  fd.rows = () => [...fd.bodies].map(b => ({ id: b.closest('[data-card-id]')?.dataset.cardId ?? '?', mount: b.__mount ?? null, seen: b.__seen ?? null, drawn: b.__drawn ?? null, sign: b.__sign ?? 0,
    signNow: sign(b), wait: b.hasAttribute('data-wait'), waitAt: b.__waitAt ?? null, ticks: b.__ticks ?? 0 }))
  fd.pending = () => [...fd.bodies].filter(b => {
    if (!b.isConnected || b.__seen === undefined || b.__drawn !== undefined) return false
    const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight
  }).length
})()`

interface Row { id: string; mount: number | null; seen: number | null; drawn: number | null; sign: number; signNow: number; wait: boolean; waitAt?: number | null; ticks?: number }
const waits: Wait[] = []

async function open(p: Page, base: string, path: string, rate: number, scheme = 'dark') {
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  await p.cdp('Page.navigate', { url: `${base}favicon.svg` }); await sleep(150)
  await p.js(`localStorage.setItem('dot480:theme', ${JSON.stringify(JSON.stringify({ scheme, accent: 'signal' }))})`).catch(() => {})
  await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  await p.cdp('Page.navigate', { url: new URL(path.slice(1), base).href })
  return p.waitFor(`!!globalThis.__fd && document.querySelectorAll('.dot-card-body').length > 0`, 45000)
}

/** Waits until the cards on screen have drawn (at most `STEP_MS`). */
async function settle(p: Page) {
  const t0 = Date.now()
  await sleep(300)
  while (Date.now() - t0 < STEP_MS && (await p.js<number>('__fd.pending()').catch(() => 0)) > 0) await sleep(150)
}

/** One page (a board, scrolled a screen at a time, or a card page) at one CPU rate: every card's wait. */
async function page(p: Page, side: Side, where: { board: string } | { card: string }, rate: number, run: number) {
  const path = 'board' in where ? `/${where.board}/` : `/widget/${where.card}/`, board = 'board' in where ? where.board : '(own page)'
  if (!(await open(p, side.url, path, rate))) { console.log(`${path} ${rate}x ${side.name}: no cards showed`); return }
  for (let step = 0; step < ('board' in where ? 14 : 1); step++) {
    await settle(p)
    const end = await p.js<boolean>(`(() => { const e = scrollY + innerHeight >= document.documentElement.scrollHeight - 2; if (!e) scrollBy(0, Math.round(innerHeight * .85)); return e })()`).catch(() => true)
    if (end) break
  }
  const rows = await p.js<Row[]>('__fd.rows()').catch(() => [] as Row[])
  for (const r of rows) {
    if (r.seen === null || ('card' in where && r.id !== where.card)) continue
    const at = (v: number | null) => (v === null ? null : Math.round(v))
    waits.push({ board, id: r.id, rate, side: side.name, run, ms: r.drawn === null ? null : Math.max(0, Math.round(r.drawn - r.seen)), mount: at(r.mount), drawn: at(r.drawn) })
  }
}

/**
 * The sign's checks and pictures: POND's Flow on its own page at 20x CPU is late by seconds (its warm-up, about 0.6 s
 * at 4x), so the sign shows long enough to sample and to picture; a light board at 1x draws its cards quickly.
 */
async function signChecks(p: Page) {
  const LATE = 'pond-flow', body = `document.querySelector('[data-card-id="${LATE}"] .dot-card-body')`
  // a page this busy answers no query and takes no screenshot until the card draws (its warm-up runs ahead of other
  // work), but the sign's animation runs on the compositor, and so does a screencast: its frames are kept while the
  // page loads, and the page's own clock then says which came while the sign showed and the card was still blank
  let casting = false
  const frames: { t: number; data: string }[] = []
  p.on('Page.screencastFrame', (e: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
    if (casting && frames.length < 400) frames.push({ t: e.metadata.timestamp * 1000, data: e.data })
    p.cdp('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {})
  })
  for (const [w, h] of [[1280, 1000], [390, 844]] as const) for (const scheme of ['dark', 'light']) {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 })
    const tag = `${w}-${scheme}`
    let drew = false, pictured = false
    for (const rate of [20, 40]) {
      frames.length = 0
      await p.cdp('Page.startScreencast', { format: 'png', everyNthFrame: 2 })
      casting = true
      const opened = await open(p, BASE, `/widget/${LATE}/`, rate, scheme)
      drew = opened && (await p.waitFor(`(() => { const b = ${body}; return !!b && b.__drawn !== undefined })()`, 60000))
      casting = false
      await p.cdp('Page.stopScreencast').catch(() => {})
      if (!opened) continue
      const at = await p.js<{ wait: number; delay: number; shown: number; drawn: number } | null>(`(() => {
        const b = ${body}, o = performance.timeOrigin
        if (!b || b.__shownAt === undefined || b.__drawn === undefined) return null
        return { wait: o + b.__waitAt, delay: parseFloat(getComputedStyle(b).getPropertyValue('--wait-in')) || ${SIGN_DELAY}, shown: o + b.__shownAt, drawn: o + b.__drawn } })()`).catch(() => null)
      if (!at) break
      // the frame nearest a peak of the pulse (it rises over PULSE_MS, then falls), well before the first dots
      const peak = (t: number) => { const k = (t - at.wait - at.delay) / PULSE_MS; return Math.abs(k - (2 * Math.floor(k / 2) + 1)) }
      const pick = frames.filter(f => f.t > at.shown && f.t < at.drawn - 100).sort((x, y) => peak(x.t) - peak(y.t))[0]
      console.log(`${tag} ${rate}x: ${frames.length} screencast frames, ${frames.filter(f => f.t < at.drawn).length} before the first dots`)
      if (pick) { writeFileSync(join(OUT, `${tag}-waiting.png`), Buffer.from(pick.data, 'base64')); pictured = true; break }
    }
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    await sleep(1500)
    const after = await p.js<Row | undefined>(`__fd.rows().find(r => r.id === '${LATE}')`).catch(() => undefined)
    assert(`sign:late ${tag}`, (after?.sign ?? 0) >= SHOWN, `highest sign opacity seen before the first dots ${after?.sign?.toFixed(2)}`)
    assert(`sign:gone ${tag}`, drew && after?.signNow === 0 && after?.wait === false, `opacity ${after?.signNow}, data-wait ${after?.wait}`)
    const at = (t?: number | null) => (t == null || after?.mount == null ? '-' : `${Math.round(t - after.mount)}`)
    console.log(`${tag}: from mount (ms): seen ${at(after?.seen)}, data-wait ${at(after?.waitAt)}, first dots ${at(after?.drawn)}; ${after?.ticks ?? 0} frames sampled while waiting`)
    console.log(`${tag}: picture while waiting ${pictured ? 'taken before the first dots' : 'missed (the card drew first)'}`)
    const shot = await p.cdp('Page.captureScreenshot', { format: 'png' }).catch(() => null)
    if (shot?.result?.data) writeFileSync(join(OUT, `${tag}-drawn.png`), Buffer.from(shot.result.data, 'base64'))
  }
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  for (const id of ['components', 'dash']) {
    if (!(await open(p, BASE, `/${id}/`, 1))) { assert(`sign:quick ${id}: the board shows its cards`, false); continue }
    await sleep(3000)
    const rows = (await p.js<Row[]>('__fd.rows()').catch(() => [] as Row[])).filter(r => r.seen !== null && r.drawn !== null && r.drawn - r.seen < QUICK_MS)
    const worst = rows.reduce((m, r) => Math.max(m, r.sign), 0)
    assert(`sign:quick ${id}`, rows.length > 0 && worst < .05, `${rows.length} cards drew within ${QUICK_MS} ms, the highest sign opacity among them ${worst.toFixed(3)}`)
  }
}

const servers = AB ? await Promise.all(AB.map((dir, k) => serveDist(4318 + k, dir))) : []
const sides: Side[] = AB ? [{ name: 'base', url: servers[0].url }, { name: 'head', url: servers[1].url }] : [{ name: 'head', url: BASE }]
const p = await launch(W, H)
try {
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT })
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  if (SIGN && !AB) await signChecks(p)
  const pages = [...BOARDS.map(board => ({ board })), ...CARDS.map(card => ({ card }))]
  for (let run = 0; run < RUNS; run++) for (const rate of RATES) for (const where of pages) {
    const t = Date.now()
    for (const side of run % 2 ? [...sides].reverse() : sides) await page(p, side, where, rate, run).catch(e => console.log(`${JSON.stringify(where)} ${rate}x: ${(e as Error).message}`))
    console.log(`${'board' in where ? where.board : where.card} ${rate}x run ${run + 1} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
  }
  const out = report(waits, { boards: BOARDS.length, cards: CARDS.length, rates: RATES, ab: !!AB, stepMs: STEP_MS })
  writeFileSync(join(OUT, `waits-${SLICE.i}.json`), JSON.stringify(out.json, null, 1))
  writeFileSync(join(OUT, `waits-${SLICE.i}.md`), out.md)
} finally {
  await p.close()
  for (const s of servers) s.stop()
}
done()
