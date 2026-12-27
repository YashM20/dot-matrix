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
 *  - `sign:late` a card whose first frame is late shows the sign (the sign's opacity reaches 0.9 before the card draws);
 *  - `sign:gone` once that card draws the sign is gone (opacity 0, no `data-wait` left);
 *  - `sign:quick` no card that drew within `QUICK_MS` of coming on screen showed any of it (opacity under 0.05);
 *  and PNGs of the late card while it waits and once it drew, at 1280 and 390, dark and light, in `.snapshots/first-dots/`.
 *
 *   pnpm exec tsx scripts/site/first-dots.ts <base> [--boards tree,pond|all] [--slice 1/3] [--rates 4,6] [--sign]
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { firstDotsBoards } from '../ci/first-dots-plan'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'

if (!findChrome()) { console.log('first-dots: no Chrome found (set $CHROME): skipped'); process.exit(0) }
const argv = process.argv.slice(2)
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }
const BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const asked = (opt('boards') ?? process.env.CARD_BOARDS ?? '').split(',').map(s => s.trim()).filter(Boolean)
const sliceArg = /^(\d+)\/(\d+)$/.exec(opt('slice') ?? '1/1'), SLICE = { i: Number(sliceArg?.[1] ?? 1), n: Number(sliceArg?.[2] ?? 1) }
/** This run's boards: the asked ones (or the default), every `n`th from the `i`th for `--slice i/n`. */
const BOARDS = firstDotsBoards(asked).filter((_, k) => k % SLICE.n === SLICE.i - 1)
const RATES = (opt('rates') ?? '4,6').split(',').map(Number).filter(n => n >= 1)
const SIGN = argv.includes('--sign')
/** Longest wait per screen for its cards to draw; a card still blank then counts as `> STEP_MS`. */
const STEP_MS = 6000
/** Cards that drew this soon after coming on screen must not show the sign at all. */
const QUICK_MS = 200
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
  const sign = b => { const o = +getComputedStyle(b, '::before').opacity; return Number.isFinite(o) ? o : 0 }
  if (${SIGN}) {
    const tick = () => {
      for (const b of fd.bodies) {
        if (!b.isConnected || b.__drawn !== undefined || b.__seen === undefined) continue
        const o = sign(b); if (o > (b.__sign ?? 0)) b.__sign = o
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  fd.rows = () => [...fd.bodies].map(b => ({ id: b.closest('[data-card-id]')?.dataset.cardId ?? '?', seen: b.__seen ?? null, drawn: b.__drawn ?? null, sign: b.__sign ?? 0,
    signNow: sign(b), wait: b.hasAttribute('data-wait') }))
  fd.pending = () => [...fd.bodies].filter(b => {
    if (!b.isConnected || b.__seen === undefined || b.__drawn !== undefined) return false
    const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight
  }).length
})()`

interface Row { id: string; seen: number | null; drawn: number | null; sign: number; signNow: number; wait: boolean }
interface Wait { board: string; id: string; rate: number; ms: number | null }
const waits: Wait[] = []

async function open(p: Page, path: string, rate: number, scheme = 'dark') {
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  await p.cdp('Page.navigate', { url: `${BASE}favicon.svg` }); await sleep(150)
  await p.js(`localStorage.setItem('dot480:theme', ${JSON.stringify(JSON.stringify({ scheme, accent: 'signal' }))})`).catch(() => {})
  await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  await p.cdp('Page.navigate', { url: new URL(path.slice(1), BASE).href })
  return p.waitFor(`!!globalThis.__fd && document.querySelectorAll('.dot-card-body').length > 0`, 45000)
}

/** One board at one CPU rate: every card's wait from on screen to first dots. */
async function board(p: Page, id: string, rate: number) {
  if (!(await open(p, `/${id}/`, rate))) { console.log(`${id} ${rate}x: no cards showed`); return }
  for (let step = 0; step < 14; step++) {
    const t0 = Date.now()
    await sleep(300)
    while (Date.now() - t0 < STEP_MS && (await p.js<number>('__fd.pending()').catch(() => 0)) > 0) await sleep(150)
    const end = await p.js<boolean>(`(() => { const e = scrollY + innerHeight >= document.documentElement.scrollHeight - 2; if (!e) scrollBy(0, Math.round(innerHeight * .85)); return e })()`).catch(() => true)
    if (end) break
  }
  const rows = await p.js<Row[]>('__fd.rows()').catch(() => [] as Row[])
  for (const r of rows) {
    if (r.seen === null) continue
    waits.push({ board: id, id: r.id, rate, ms: r.drawn === null ? null : Math.max(0, Math.round(r.drawn - r.seen)) })
  }
}

const fmt = (ms: number | null) => (ms === null ? `> ${STEP_MS}` : String(ms))
function report() {
  const lines: string[] = [`### Blank time per card: on screen to first dots (#919)`, '', `CPU: ${cpu()}. Boards: ${BOARDS.length}, 1280 x 800, a screen at a time.`, '']
  for (const rate of RATES) {
    const all = waits.filter(w => w.rate === rate), ms = all.map(w => w.ms ?? Infinity).sort((a, b) => a - b)
    const q = (f: number) => fmt(Number.isFinite(ms[Math.floor(f * (ms.length - 1))]) ? ms[Math.floor(f * (ms.length - 1))] : null)
    lines.push(`**${rate}x CPU**: ${all.length} cards, median ${q(.5)} ms, p90 ${q(.9)} ms, ${ms.filter(m => m > 300).length} over 300 ms, ${ms.filter(m => m > 1000).length} over 1 s`, '')
    lines.push('| # | card | board | ms |', '|---:|---|---|---:|')
    all.sort((a, b) => (b.ms ?? Infinity) - (a.ms ?? Infinity)).slice(0, 15).forEach((w, k) => lines.push(`| ${k + 1} | ${w.id} | ${w.board} | ${fmt(w.ms)} |`))
    lines.push('')
  }
  const md = lines.join('\n')
  console.log(md)
  writeFileSync(join(OUT, `waits-${SLICE.i}.json`), JSON.stringify({ cpu: cpu(), boards: BOARDS, rates: RATES, waits }, null, 1))
  writeFileSync(join(OUT, `waits-${SLICE.i}.md`), md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
}
function cpu() { try { return /model name\s*:\s*(.+)/.exec(readFileSync('/proc/cpuinfo', 'utf8'))?.[1] ?? '?' } catch { return '?' } }

/** The card's rectangle, for a clipped screenshot. */
const cardRect = (p: Page, id: string) => p.js<{ x: number; y: number; width: number; height: number } | null>(`(() => {
  const c = document.querySelector('[data-card-id="${id}"]'); if (!c) return null
  c.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = c.getBoundingClientRect()
  return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: r.height + 16 }
})()`)
async function clip(p: Page, file: string, id: string) {
  const r = await cardRect(p, id)
  if (!r) return
  const shot = await p.cdp('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 1 } })
  writeFileSync(join(OUT, file), Buffer.from(shot.result.data, 'base64'))
}

/** The sign's checks and pictures: WORLD TREE at 20x CPU is late; a light board at 1x draws its cards quickly. */
async function signChecks(p: Page) {
  const LATE = 'tree-timelines'
  for (const [w, h] of [[1280, 800], [390, 844]] as const) for (const scheme of ['dark', 'light']) {
    const phone = w < 600
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: phone })
    const tag = `${w}-${scheme}`
    if (!(await open(p, '/tree/', 20, scheme))) { assert(`sign:late ${tag}: the tree board shows its card`, false); continue }
    const body = `document.querySelector('[data-card-id="${LATE}"] .dot-card-body')`
    const shown = await p.waitFor(`(() => { const b = ${body}; return !!b && b.__drawn === undefined && +getComputedStyle(b, '::before').opacity >= .9 })()`, 20000)
    if (shown) await clip(p, `${tag}-waiting.png`, LATE)
    const drew = await p.waitFor(`(() => { const b = ${body}; return !!b && b.__drawn !== undefined })()`, 60000)
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    await sleep(800)
    const after = await p.js<Row | undefined>(`__fd.rows().find(r => r.id === '${LATE}')`).catch(() => undefined)
    assert(`sign:late ${tag}`, shown && (after?.sign ?? 0) >= .9, `highest sign opacity before the first dots ${after?.sign?.toFixed(2)}`)
    assert(`sign:gone ${tag}`, drew && after?.signNow === 0 && after?.wait === false, `opacity ${after?.signNow}, data-wait ${after?.wait}`)
    await clip(p, `${tag}-drawn.png`, LATE)
  }
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  for (const id of ['components', 'dashboard']) {
    if (!(await open(p, `/${id}/`, 1))) { assert(`sign:quick ${id}: the board shows its cards`, false); continue }
    await sleep(3000)
    const rows = (await p.js<Row[]>('__fd.rows()').catch(() => [] as Row[])).filter(r => r.seen !== null && r.drawn !== null && r.drawn - r.seen < QUICK_MS)
    const worst = rows.reduce((m, r) => Math.max(m, r.sign), 0)
    assert(`sign:quick ${id}`, rows.length > 0 && worst < .05, `${rows.length} cards drew within ${QUICK_MS} ms, the highest sign opacity among them ${worst.toFixed(3)}`)
  }
}

const p = await launch(W, H)
try {
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT })
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
  if (SIGN) await signChecks(p)
  for (const rate of RATES) for (const id of BOARDS) {
    const t = Date.now()
    await board(p, id, rate).catch(e => console.log(`${id} ${rate}x: ${(e as Error).message}`))
    console.log(`${id} ${rate}x (${((Date.now() - t) / 1000).toFixed(1)} s)`)
  }
  report()
} finally {
  await p.close()
}
done()
