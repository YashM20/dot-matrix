/**
 * A board's cards in a real page (#522): opens each board, taps a card, and times what the page spends per frame.
 * On a PR push CARD_BOARDS names the boards the PR's files reach (scripts/ci/affected.ts --boards). Up to six of them,
 * each of their animated cards also opens on its own page (`/widget/<id>/`), is tapped, and gets its frame timed
 * alone; past six (a bulk PR) each board gets one card, as on a full run, which opens every board and taps its first
 * animated card (scripts/ci/card-tap-plan.ts). A name in CARD_BOARDS that is no board fails the run.
 * The `worker` flag is off, so a card samples and draws on the main thread inside the clock's animation frame: a
 * frame's cost is the time spent in `requestAnimationFrame` callbacks for it (scripts/site/viewport-frames.ts reads the
 * same way); the median and p95 are over the frames that drew (≥ 0.1 ms), since a card draws at its own fps. The
 * window starts just before the tap, so the tap's answer counts. Timings are a report, never a failure: the Node frame
 * gate (scripts/frame-gate.ts) holds the budget.
 *
 * Checks (ids `<check>:<board or card>`, scripts/lib/check.ts `knownChecker`; exit 1 on a new failure):
 *  - `draws:<board>` the board shows its cards (a canvas or an SVG in each of the first row);
 *  - `tap:<board>`, `tap:<card>` no page error from loading or tapping it;
 *  - `boards:named` every name in CARD_BOARDS is a board;
 *  - `live:<card>` an animated card on its own page draws (at least one frame of ≥ 0.1 ms from the tap on).
 *
 *   npx tsx scripts/site/card-tap.ts <base> [--boards kinetic,desk] [--secs 1.5]
 * Report → `.snapshots/card-tap/report.json`, PNGs of failures there, and a table in the job summary.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boards } from '../../src/widgets'
import { boardReady, cardReady, cardTapPlan } from '../ci/card-tap-plan'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { knownChecker } from '../lib/check'

if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const argv = process.argv.slice(2)
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }
const BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4317/').replace(/\/?$/, '/')
const plan = cardTapPlan(opt('boards') ?? process.env.CARD_BOARDS ?? '')
const sliceRaw = opt('slice')
const SLICE = sliceRaw ? (() => { const m = /^(\d+)\/(\d+)$/.exec(sliceRaw); const i = Number(m?.[1]), n = Number(m?.[2]); if (!m || i < 1 || i > n) { console.error(`bad --slice ${sliceRaw}`); process.exit(2) } return { i, n } })() : undefined
const ids = SLICE && !plan.perCard ? plan.boards.filter((_, k) => k % SLICE.n === SLICE.i - 1) : plan.boards
const SECS = +(opt('secs') ?? 1.5)
const OUT = '.snapshots/card-tap'
mkdirSync(OUT, { recursive: true })
/** Failures we already know about (print as known, don't fail the run). */
const KNOWN: readonly string[] = []

/** Installed before any page script: the time spent in rAF callbacks per display frame, while `on`. */
const INSTRUMENT = `(() => {
  const ct = globalThis.__ct = { on: false, cost: new Map() }
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb => raf(ts => {
    if (!ct.on) return cb(ts)
    const a = performance.now()
    try { return cb(ts) } finally { ct.cost.set(ts, (ct.cost.get(ts) || 0) + performance.now() - a) }
  })
  ct.start = () => { ct.cost = new Map(); ct.on = true }
  ct.stop = () => {
    ct.on = false
    // a card draws at its own fps (12 to 30), so most display frames are an idle clock tick: time the ones that drew
    const all = [...ct.cost.values()], xs = all.filter(x => x >= .1).sort((a, b) => a - b)
    const q = p => xs.length ? +xs[Math.min(xs.length - 1, Math.floor(p * (xs.length - 1)))].toFixed(2) : 0
    return { frames: all.length, draws: xs.length, p50: q(.5), p95: q(.95), max: xs.length ? +xs[xs.length - 1].toFixed(2) : 0 }
  }
})()`

interface Read { frames: number; draws: number; p50: number; p95: number; max: number }
interface Row extends Read { kind: 'board' | 'card'; id: string; board: string; tapped: string }
const rows: Row[] = []
const { check, done } = knownChecker(KNOWN, 'card-tap')
check('boards:named', !plan.unknown.length, plan.unknown.length ? `no such board: ${plan.unknown.join(', ')}` : `${ids.length} board(s)${plan.perCard ? ', every animated card' : ', one card each'}`)
const errorsSince = (p: Page, from: number) => p.logs.slice(from).filter(l => l.startsWith('exception:'))

/** Scrolls card `id` to the middle, clicks the middle of its body, and times SECS of frames. */
async function tapAndTime(p: Page, id: string): Promise<Read | undefined> {
  const sel = JSON.stringify(`[data-card-id="${id}"] .dot-card-body`)
  const box = await p.js<{ x: number; y: number } | null>(`(() => {
    const e = document.querySelector(${sel}); if (!e) return null
    e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!box) return undefined
  await sleep(500)
  await p.js('__ct.start(), 1')
  await p.mouse('mouseMoved', box.x, box.y, 0); await p.mouse('mousePressed', box.x, box.y); await sleep(60); await p.mouse('mouseReleased', box.x, box.y)
  await sleep(SECS * 1000)
  return p.js<Read>('__ct.stop()')
}

const p = await launch(1280, 800, { flags: { worker: false }, mouse: true })
try {
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT })
  for (const id of ids) {
    const b = boards.find(x => x.id === id)
    if (!b) continue
    const live = b.items.filter(c => c.animated), first = live[0] ?? b.items[0]
    const from = p.logs.length
    // each wait asks for the new path too: the tab is reused, and the page being left can match the DOM (card-tap-plan.ts)
    const url = new URL(`${id}/`, BASE)
    await p.cdp('Page.navigate', { url: url.href })
    const drew = await p.waitFor(boardReady(url.pathname), 30000)
    check(`draws:${id}`, drew, drew ? '' : 'no card drew in 30 s')
    if (!drew) { await p.shot(join(OUT, `${id}.png`)); continue }
    const r = await tapAndTime(p, first.id)
    if (r) rows.push({ kind: 'board', id, board: id, tapped: first.id, ...r })
    const errs = errorsSince(p, from)
    check(`tap:${id}`, !!r && !errs.length, !r ? `card ${first.id} not found` : errs.slice(0, 2).join(' | '))
    console.log(`  ${id}: tapped ${first.id}; page frame ${r?.p50 ?? '-'} / ${r?.p95 ?? '-'} ms (median / p95 of ${r?.draws ?? 0} drawn of ${r?.frames ?? 0})`)
    if (!plan.perCard) continue
    // a named board: each animated card alone on its own page
    for (const c of live) {
      const at = p.logs.length
      const cardUrl = new URL(`widget/${c.id}/`, BASE)
      await p.cdp('Page.navigate', { url: cardUrl.href })
      const ok = await p.waitFor(cardReady(cardUrl.pathname, c.id), 30000)
      const cr = ok ? await tapAndTime(p, c.id) : undefined
      if (cr) rows.push({ kind: 'card', id: c.id, board: id, tapped: c.id, ...cr })
      const errs = errorsSince(p, at)
      check(`tap:${c.id}`, !!cr && !errs.length, !cr ? 'the card did not draw on its page' : errs.slice(0, 2).join(' | '))
      const drawn = (cr?.draws ?? 0) >= 1
      check(`live:${c.id}`, drawn, `${cr?.draws ?? 0} drawn of ${cr?.frames ?? 0} frames in ${SECS} s`)
      if (!cr || errs.length || !drawn) await p.shot(join(OUT, `${c.id}.png`))
      console.log(`    ${c.id}: frame ${cr?.p50 ?? '-'} / ${cr?.p95 ?? '-'} ms (median / p95 of ${cr?.draws ?? 0} drawn of ${cr?.frames ?? 0})`)
    }
  }
} finally { await p.close() }

writeFileSync(join(OUT, SLICE ? `report-${SLICE.i}.json` : 'report.json'), JSON.stringify({ base: BASE, boards: ids, secs: SECS, rows }, null, 1))
const md = ['| board | what | tapped | frames | drawn | median (ms) | p95 (ms) | max (ms) |', '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ...rows.map(r => `| ${r.board} | ${r.kind === 'board' ? 'board page' : `\`${r.id}\` alone`} | \`${r.tapped}\` | ${r.frames} | ${r.draws} | ${r.p50} | ${r.p95} | ${r.max} |`)]
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Card tap and page frame time (#522)\n\n${plan.perCard ? `Boards: ${ids.join(', ')}, every animated card` : `${ids.length} board(s), the first animated card of each`}. Worker off; frame = rAF time per display frame that drew (≥ 0.1 ms), software canvas on a runner (a report).\n\n${md.join('\n')}\n`)
done()
