/**
 * The live-card frame budget as a CI gate (#522, scripts/lib/frame-budget.ts). Times every animated CPU card in Node,
 * layers + sample, the way `pnpm bench` does, and reads each median in reference ms: what the card would take on the
 * reference runner, the one `scripts/lib/frame-baseline.json` was read on.
 *
 * The reference workload is the cards themselves. Runners differ by up to 2× and a plain float loop doesn't track that
 * (#522: three runners read the loop 1.21× and 1.42× apart, the cards 1.48× and 1.91×), but the cards track each other
 * within about ±5 %. So the runner factor k is the median, over every card with a baseline of at least 0.5 ms, of its
 * time here over its baseline, and a card reads raw ms ÷ k. One card that slows down can't move a median of a hundred.
 * An engine-wide slowdown would: it moves every card and k with them, so k against the float loop (`drift`) has a
 * ceiling, ENGINE_DRIFT, and past it the gate fails as a slowdown of every card.
 *
 * Then, per card:
 *  - ✓ under its budget (4 ms, or the card's written exception);
 *  - ⚠ over the budget, under budget × GATE_MARGIN (1.25): a warning, never a failure;
 *  - ✗ past budget × GATE_MARGIN on its first run and on two re-runs (the best of three counts): a failure;
 *  - ◦ a card on WARN_ONLY (over on main when the gate landed; each names its issue) prints, and never fails.
 * Last, a self-test: the lightest card with a busy wait worth three times its fail line must read as a failure, so a
 * green run proves the gate can still go red on this runner.
 * Fails (exit 1) only on CI or with DOT_TIMING=strict (`gateTiming`, scripts/lib/check.ts); locally it warns.
 *
 *   npx tsx scripts/frame-gate.ts [--only id,id] [--warm 6] [--secs 12] [--strict] [--write-baseline]
 * `--write-baseline` rewrites the baseline from this run in reference ms (so its units hold): after an engine change
 * that moves every card on purpose, or to add new cards (a card with no baseline is timed and judged, it just
 * doesn't count toward k). Report → `.snapshots/frame-gate.json`, and a table in the job summary.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { withChrome, type WidgetPreset } from '../src/widgets'
import { uniquePresets } from './lib/cards'
import { gateTiming } from './lib/check'
import { freezeWallClock } from './lib/freeze'
import { GATE_MARGIN, WARN_ONLY, isGpuCard, liveBudget, timeCardFrame, type CardFrame } from './lib/frame-budget'
import { median } from './lib/stats'

/** k over the float loop's speed: 0.88 to 1.24 on the runners of #522. Past this every card ran slower: the engine. */
const ENGINE_DRIFT = 1.6
const BASELINE = 'scripts/lib/frame-baseline.json'

freezeWallClock()
const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const only = opt('--only')?.split(',').map(s => s.trim()).filter(Boolean)
const WARM_S = +(opt('--warm') ?? 6), FRAME_S = +(opt('--secs') ?? 12), RETRIES = 2
const strict = gateTiming || argv.includes('--strict')
const base: Record<string, number> = JSON.parse(readFileSync(BASELINE, 'utf8'))

type Verdict = 'pass' | 'warn' | 'fail' | 'known'
interface Row extends CardFrame { budget: number; norm: number; verdict: Verdict; runs: number[] }

const t0 = performance.now()
const cards = uniquePresets().filter(p => p.animated && (!only || only.includes(p.id)) && !isGpuCard(p))
const first = cards.map(p => timeCardFrame(p, WARM_S, FRAME_S))
// the runner factor: the median card's time here over its baseline (header)
const ratios = first.filter(r => (base[r.id] ?? 0) >= .5).map(r => r.ms / base[r.id])
const k = ratios.length >= 5 ? median(ratios) : 1, speed = median(first.map(r => r.speed)), drift = k / speed

/** Reads a timed card in reference ms; past the fail line it re-runs up to RETRIES times and keeps its best run. */
function judge(p: WidgetPreset, r0: CardFrame): Row {
  const budget = liveBudget(p.id), line = budget * GATE_MARGIN
  let best = r0
  const runs = [r0.ms / k]
  for (let i = 0; i < RETRIES && best.ms / k > line; i++) {
    const r = timeCardFrame(p, WARM_S, FRAME_S)
    runs.push(r.ms / k)
    if (r.ms < best.ms) best = r
  }
  const norm = best.ms / k, over = norm > budget
  const verdict: Verdict = !over ? 'pass' : p.id in WARN_ONLY ? 'known' : norm > line ? 'fail' : 'warn'
  return { ...best, budget, norm, verdict, runs }
}
const rows = cards.map((p, i) => judge(p, first[i]))

const f = (x: number) => x.toFixed(2)
const mark: Record<Verdict, string> = { pass: '✓', warn: '⚠', fail: '✗', known: '◦' }
const line = (r: Row) => `${mark[r.verdict]} ${r.id.padEnd(20)} ${f(r.norm).padStart(6)} ms of ${r.budget} (fails past ${f(r.budget * GATE_MARGIN)})   raw ${f(r.ms)} ms${base[r.id] ? `, baseline ${f(base[r.id])}` : ', no baseline'}, ${r.frames} frames at ${r.fps} fps${r.runs.length > 1 ? `, runs ${r.runs.map(f).join(' / ')}` : ''}${r.id in WARN_ONLY ? `, warn-only: ${WARN_ONLY[r.id]}` : ''}`
const sorted = [...rows].sort((a, b) => b.norm / b.budget - a.norm / a.budget)
console.log(`Frame gate (#522): ${rows.length} animated CPU cards, layers + sample, median of ${FRAME_S} s of frames after ${WARM_S} s`)
console.log(`runner factor k = ${f(k)} (median of ${ratios.length} cards over their baseline); reference loop speed ${f(speed)}; drift k / speed = ${f(drift)} (fails past ${ENGINE_DRIFT})`)
for (const r of sorted) console.log(line(r))

// the self-test: the lightest card plus a busy wait worth three times its fail line, in reference ms, must fail
const light = sorted.at(-1)
let caught = true, selfDetail = 'no card timed'
if (light) {
  const p = cards.find(c => c.id === light.id)!, wait = 3 * liveBudget(p.id) * GATE_MARGIN * k
  const slow: WidgetPreset = { ...p, id: `${p.id}+slow`, chrome: undefined, layers: ctx => { const end = performance.now() + wait; while (performance.now() < end) { /* busy */ } return withChrome(p)(ctx) } }
  const r = judge(slow, timeCardFrame(slow, 1, 2))
  caught = r.verdict === 'fail'
  selfDetail = `${light.id} + a ${f(wait)} ms busy wait reads ${f(r.norm)} ms: ${r.verdict}`
}

const by = (v: Verdict) => rows.filter(r => r.verdict === v)
const fails = by('fail'), warns = by('warn'), known = by('known'), drifted = drift > ENGINE_DRIFT
const cleared = Object.keys(WARN_ONLY).filter(id => rows.some(r => r.id === id && r.verdict === 'pass'))
console.log(`\n${caught ? '✓' : '✗'} self-test: a card slowed past the line fails (${selfDetail})`)
console.log(`${drifted ? '✗' : '✓'} engine drift: the median card against the reference loop reads ${f(drift)}, ceiling ${ENGINE_DRIFT}${drifted ? ': every card slowed down together' : ''}`)
console.log(`frame gate: ${by('pass').length} under budget, ${warns.length} within the margin (warning), ${known.length} warn-only, ${fails.length} over the line; ${((performance.now() - t0) / 1000).toFixed(0)} s`)
if (cleared.length) console.log(`warn-only cards under budget now (delete them from WARN_ONLY in scripts/lib/frame-budget.ts): ${cleared.join(', ')}`)
if (process.env.GITHUB_ACTIONS === 'true') {
  for (const r of fails) console.log(`::error title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, past ${f(r.budget * GATE_MARGIN)} ms (budget ${r.budget} ms × ${GATE_MARGIN}). docs/HARNESS.md › Frame budgets in CI`)
  for (const r of warns) console.log(`::warning title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, over its ${r.budget} ms budget (fails past ${f(r.budget * GATE_MARGIN)} ms)`)
  if (drifted) console.log(`::error title=frame budget: engine drift::every card reads ${f(drift)}× slower against the reference loop than the runners of #522 (ceiling ${ENGINE_DRIFT})`)
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const top = sorted.filter((r, i) => i < 15 || r.verdict !== 'pass')
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### Frame gate (#522)`, '', `${fails.length} over the line, ${warns.length} warning(s), ${known.length} warn-only; self-test ${caught ? 'caught' : 'NOT caught'}; runner factor ${f(k)}, drift ${f(drift)}. Reference ms = raw ms ÷ k; fails past budget × ${GATE_MARGIN}.`, '',
    '| | card | ref ms | budget | raw ms | baseline | fps |', '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
    ...top.map(r => `| ${mark[r.verdict]} | \`${r.id}\` | ${f(r.norm)} | ${r.budget} | ${f(r.ms)} | ${base[r.id] ? f(base[r.id]) : ''} | ${r.fps} |`), '', ''].join('\n'))
}
mkdirSync('.snapshots', { recursive: true })
writeFileSync('.snapshots/frame-gate.json', JSON.stringify({ warmS: WARM_S, frameS: FRAME_S, margin: GATE_MARGIN, k, speed, drift, caught, rows: sorted }, null, 1))
if (argv.includes('--write-baseline')) {
  const next = { ...base, ...Object.fromEntries(rows.map(r => [r.id, +r.norm.toFixed(3)])) }
  writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b))), null, 1) + '\n')
  console.log(`wrote ${BASELINE}`)
}
const bad = fails.length > 0 || !caught || drifted
if (bad && !strict) console.warn('frame gate: not enforced here (CI=true or DOT_TIMING=strict enforces it)')
process.exit(bad && strict ? 1 : 0)
