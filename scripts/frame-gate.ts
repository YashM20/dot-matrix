/**
 * The live-card frame budget as a CI gate (#522, scripts/lib/frame-budget.ts). Times every animated CPU card in Node,
 * layers + sample, the way `pnpm bench` does, and reads each median in reference ms: what the card would take on the
 * reference runner, the one `scripts/lib/frame-baseline.json` was read on.
 *
 * The reference workload is the cards themselves. Runners differ by up to 2× and a plain float loop doesn't track that
 * (#522: three runners read the loop 1.21× and 1.42× apart, the cards 1.48× and 1.91×), but the cards track each other
 * closely, and closest within a cost band: a heavy card speeds up less on a fast runner than a 1 ms one. So the runner
 * factor k is the median, over the cards with a baseline of at least K_MIN_MS (about 33, the band the budget bites in),
 * of each card's time here over its baseline, and a card reads raw ms ÷ k. One card that slows down can't move that
 * median. A change that moves every card moves k with them, so k against the float loop (`drift`) is held to DRIFT.
 *
 * Then, per card:
 *  - ✓ under its budget (4 ms, or the card's written exception);
 *  - ⚠ over the budget, under budget × GATE_MARGIN (1.25): a warning, never a failure;
 *  - ◦ a card on WARN_ONLY (over on main when the gate landed; each names its issue), under its own ceiling;
 *  - ✗ past its fail line (budget × GATE_MARGIN, or its WARN_ONLY ceiling) on its first run and on two re-runs (the
 *    best of three counts): a failure.
 * Last, a self-test: the lightest card with a busy wait worth three times its fail line must read as a failure, so a
 * green run proves the gate can still go red on this runner.
 * Fails (exit 1) only on CI or with DOT_TIMING=strict (`gateTiming`, scripts/lib/check.ts); locally it warns.
 *
 *   npx tsx scripts/frame-gate.ts [--only id,id] [--warm 6] [--secs 12] [--strict]
 * `--only` judges those cards and still times the k cards, so k means the same. `--write-baseline` (CI only, every
 * card, the slower runner class) writes each card's raw median as its new baseline, k fixed at 1: see docs/HARNESS.md.
 * Report → `.snapshots/frame-gate.json`, and a table in the job summary.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { withChrome, type WidgetPreset } from '../src/widgets'
import { uniquePresets } from './lib/cards'
import { gateTiming } from './lib/check'
import { freezeWallClock } from './lib/freeze'
import { WARN_ONLY, failLine, isGpuCard, liveBudget, timeCardFrame, type CardFrame } from './lib/frame-budget'
import { median } from './lib/stats'

/** The cards k is read from: a baseline of at least this many ms. */
const K_MIN_MS = 1.5
/**
 * k over the float loop's speed: 0.93 to 1.25 on the runners of #522 (lowest on the fastest runner). Past `max` every
 * card got slower together; under `min` every card got faster together, and the baseline wants regenerating.
 */
const DRIFT = { min: .75, max: 1.5 }
/** The runner class a baseline may be written on: the slower one (loop speed about 0.8), where main's bench reads the same. */
const BASELINE_SPEED = { min: .75, max: .87 }
const BASELINE = 'scripts/lib/frame-baseline.json'

freezeWallClock()
const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const only = opt('--only')?.split(',').map(s => s.trim()).filter(Boolean)
const WARM_S = +(opt('--warm') ?? 6), FRAME_S = +(opt('--secs') ?? 12), RETRIES = 2
const strict = gateTiming || argv.includes('--strict'), write = argv.includes('--write-baseline')
const refuse = (why: string): never => { console.error(`frame gate: --write-baseline refused: ${why}`); process.exit(2) }
if (write && only) refuse('it writes every card, so it takes no --only')
if (write && process.env.GITHUB_ACTIONS !== 'true') refuse('run it on a runner (dispatch CI with frame_baseline=true), not on a laptop')
const base: Record<string, number> = JSON.parse(readFileSync(BASELINE, 'utf8'))

type Verdict = 'pass' | 'warn' | 'fail' | 'known'
interface Row extends CardFrame { budget: number; line: number; norm: number; verdict: Verdict; runs: number[] }

const t0 = performance.now()
const live = uniquePresets().filter(p => p.animated && !isGpuCard(p))
const unknown = only?.filter(id => !live.some(p => p.id === id)) ?? []
if (unknown.length) { console.error(`frame gate: not an animated CPU card: ${unknown.join(', ')}`); process.exit(2) }
const judged = live.filter(p => !only || only.includes(p.id))
// --only still times the k cards, so k reads the same as on a full run
const timed = only ? live.filter(p => only.includes(p.id) || (base[p.id] ?? 0) >= K_MIN_MS) : live
const first = new Map(timed.map(p => [p.id, timeCardFrame(p, WARM_S, FRAME_S)]))
const ratios = [...first.values()].filter(r => (base[r.id] ?? 0) >= K_MIN_MS).map(r => r.ms / base[r.id])
const speed = median([...first.values()].map(r => r.speed))
// writing a baseline reads raw ms (k = 1): the new file's units are this runner's
const k = write ? 1 : ratios.length >= 5 ? median(ratios) : 1, drift = k / speed
if (write && (speed < BASELINE_SPEED.min || speed > BASELINE_SPEED.max)) refuse(`this runner's loop speed is ${speed.toFixed(2)}; a baseline is read on the slower class (${BASELINE_SPEED.min} to ${BASELINE_SPEED.max}), so dispatch again`)

/** Reads a timed card in reference ms; past its fail line it re-runs up to RETRIES times and keeps its best run. */
function judge(p: WidgetPreset, r0: CardFrame): Row {
  const budget = liveBudget(p.id), line = failLine(p.id)
  let best = r0
  const runs = [r0.ms / k]
  for (let i = 0; i < RETRIES && best.ms / k > line; i++) {
    const r = timeCardFrame(p, WARM_S, FRAME_S)
    runs.push(r.ms / k)
    if (r.ms < best.ms) best = r
  }
  const norm = best.ms / k
  const verdict: Verdict = norm > line ? 'fail' : norm <= budget ? 'pass' : p.id in WARN_ONLY ? 'known' : 'warn'
  return { ...best, budget, line, norm, verdict, runs }
}
const rows = judged.map(p => judge(p, first.get(p.id)!))

const f = (x: number) => x.toFixed(2)
const mark: Record<Verdict, string> = { pass: '✓', warn: '⚠', fail: '✗', known: '◦' }
const line = (r: Row) => `${mark[r.verdict]} ${r.id.padEnd(20)} ${f(r.norm).padStart(6)} ms of ${r.budget} (fails past ${f(r.line)})   raw ${f(r.ms)} ms${base[r.id] ? `, baseline ${f(base[r.id])}` : ', no baseline'}, ${r.frames} frames at ${r.fps} fps${r.runs.length > 1 ? `, runs ${r.runs.map(f).join(' / ')}` : ''}${r.id in WARN_ONLY ? `, warn-only: ${WARN_ONLY[r.id].issue}` : ''}`
const sorted = [...rows].sort((a, b) => b.norm / b.budget - a.norm / a.budget)
console.log(`Frame gate (#522): ${rows.length} animated CPU cards, layers + sample, median of ${FRAME_S} s of frames after ${WARM_S} s`)
console.log(`runner factor k = ${f(k)}${write ? ' (fixed: writing a baseline)' : ` (median of ${ratios.length} cards with a baseline ≥ ${K_MIN_MS} ms)`}; reference loop speed ${f(speed)}; drift k / speed = ${f(drift)} (holds within ${DRIFT.min} to ${DRIFT.max})`)
for (const r of sorted) console.log(line(r))

// the self-test: the lightest card plus a busy wait worth three times its fail line, in reference ms, must fail
const light = sorted.at(-1)
let caught = true, selfDetail = 'no card timed'
if (light) {
  const p = judged.find(c => c.id === light.id)!, wait = 3 * failLine(p.id) * k
  const slow: WidgetPreset = { ...p, id: `${p.id}+slow`, chrome: undefined, layers: ctx => { const end = performance.now() + wait; while (performance.now() < end) { /* busy */ } return withChrome(p)(ctx) } }
  const r = judge(slow, timeCardFrame(slow, 1, 2))
  caught = r.verdict === 'fail'
  selfDetail = `${light.id} + a ${f(wait)} ms busy wait reads ${f(r.norm)} ms: ${r.verdict}`
}

const by = (v: Verdict) => rows.filter(r => r.verdict === v)
const fails = by('fail'), warns = by('warn'), known = by('known')
// drift means nothing with k fixed (a baseline write) or read from too few cards
const driftOn = !write && ratios.length >= 5
const slower = driftOn && drift > DRIFT.max, faster = driftOn && drift < DRIFT.min
const driftMsg = slower ? 'every card got slower together (an engine change): find it, or regenerate the baseline if it was meant'
  : faster ? 'every card got faster together: regenerate the baseline (docs/HARNESS.md › Frame budgets in CI)' : ''
const cleared = Object.keys(WARN_ONLY).filter(id => rows.some(r => r.id === id && r.verdict === 'pass'))
console.log(`\n${caught ? '✓' : '✗'} self-test: a card slowed past the line fails (${selfDetail})`)
console.log(`${slower || faster ? '✗' : '✓'} engine drift: k against the reference loop reads ${f(drift)}, within ${DRIFT.min} to ${DRIFT.max}${driftOn ? '' : ' (not checked: k is fixed or read from under 5 cards)'}${driftMsg ? `: ${driftMsg}` : ''}`)
console.log(`frame gate: ${by('pass').length} under budget, ${warns.length} within the margin (warning), ${known.length} warn-only under their ceiling, ${fails.length} over the line; ${((performance.now() - t0) / 1000).toFixed(0)} s`)
if (cleared.length) console.log(`warn-only cards under budget now (delete them from WARN_ONLY in scripts/lib/frame-budget.ts): ${cleared.join(', ')}`)
if (process.env.GITHUB_ACTIONS === 'true') {
  for (const r of fails) console.log(`::error title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, past its ${f(r.line)} ms line (${r.id in WARN_ONLY ? 'its warn-only ceiling' : `budget ${r.budget} ms × 1.25`}). docs/HARNESS.md › Frame budgets in CI`)
  for (const r of warns) console.log(`::warning title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, over its ${r.budget} ms budget (fails past ${f(r.line)} ms)`)
  if (driftMsg) console.log(`::error title=frame budget: engine drift::k against the reference loop reads ${f(drift)}, outside ${DRIFT.min} to ${DRIFT.max}: ${driftMsg}`)
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const top = sorted.filter((r, i) => i < 15 || r.verdict !== 'pass')
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### Frame gate (#522)`, '', `${fails.length} over the line, ${warns.length} warning(s), ${known.length} warn-only; self-test ${caught ? 'caught' : 'NOT caught'}; runner factor ${f(k)}, drift ${f(drift)}. Reference ms = raw ms ÷ k.`, '',
    '| | card | ref ms | budget | fails past | raw ms | baseline | fps |', '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...top.map(r => `| ${mark[r.verdict]} | \`${r.id}\` | ${f(r.norm)} | ${r.budget} | ${f(r.line)} | ${f(r.ms)} | ${base[r.id] ? f(base[r.id]) : ''} | ${r.fps} |`), '', ''].join('\n'))
}
mkdirSync('.snapshots', { recursive: true })
writeFileSync('.snapshots/frame-gate.json', JSON.stringify({ warmS: WARM_S, frameS: FRAME_S, k, speed, drift, caught, rows: sorted }, null, 1))
if (write) {
  writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(rows.map(r => [r.id, +r.ms.toFixed(3)]).sort(([a], [b]) => String(a).localeCompare(String(b)))), null, 1) + '\n')
  console.log(`wrote ${BASELINE}: ${rows.length} cards, raw medians on a runner with loop speed ${f(speed)}`)
  process.exit(0)
}
const bad = fails.length > 0 || !caught || slower || faster
if (bad && !strict) console.warn('frame gate: not enforced here (CI=true or DOT_TIMING=strict enforces it)')
process.exit(bad && strict ? 1 : 0)
