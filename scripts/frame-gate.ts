/**
 * The live-card frame budget as a CI gate (#522, scripts/lib/frame-budget.ts). Times every animated CPU card in Node,
 * layers + sample, the way `pnpm bench` does, and reads each median in reference units (ms / speed, the speed taken
 * from a reference workload timed beside the frames, no floor: scripts/lib/frame-budget.ts). Then, per card:
 *  - ✓ under its budget (4 ms, or the card's written exception);
 *  - ⚠ over the budget, under budget × GATE_MARGIN (1.25): a warning, never a failure;
 *  - ✗ past budget × GATE_MARGIN on its first run and on two re-runs (the best of three counts): a failure;
 *  - ◦ a card on WARN_ONLY (over on main when the gate landed; each names its issue) prints, and never fails.
 * Last, a self-test: one card slowed by the reference workload itself must read as a failure, so a green run proves the
 * gate can still go red on this runner.
 * Fails (exit 1) only on CI or with DOT_TIMING=strict (`gateTiming`, scripts/lib/check.ts); locally it warns.
 *
 *   npx tsx scripts/frame-gate.ts [--only id,id] [--warm 6] [--secs 12] [--strict]
 * Report → `.snapshots/frame-gate.json`, and a table in the job summary. docs/HARNESS.md › Frame budgets in CI.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { withChrome, type WidgetPreset } from '../src/widgets'
import { uniquePresets } from './lib/cards'
import { gateTiming } from './lib/check'
import { freezeWallClock } from './lib/freeze'
import { GATE_MARGIN, WARN_ONLY, isGpuCard, liveBudget, timeCardFrame, type CardFrame } from './lib/frame-budget'
import { SPIN_MS, spin } from './lib/load'

freezeWallClock()
const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const only = opt('--only')?.split(',').map(s => s.trim()).filter(Boolean)
const WARM_S = +(opt('--warm') ?? 6), FRAME_S = +(opt('--secs') ?? 12), RETRIES = 2
const strict = gateTiming || argv.includes('--strict')

type Verdict = 'pass' | 'warn' | 'fail' | 'known'
interface Row extends CardFrame { budget: number; verdict: Verdict; runs: number[] }

/** Times a card; past the fail line it re-runs up to RETRIES times and keeps its best run. */
function judge(p: WidgetPreset): Row {
  const budget = liveBudget(p.id), line = budget * GATE_MARGIN
  let best = timeCardFrame(p, WARM_S, FRAME_S)
  const runs = [best.norm]
  for (let i = 0; i < RETRIES && best.norm > line; i++) {
    const r = timeCardFrame(p, WARM_S, FRAME_S)
    runs.push(r.norm)
    if (r.norm < best.norm) best = r
  }
  const over = best.norm > budget, failed = best.norm > line
  const verdict: Verdict = !over ? 'pass' : p.id in WARN_ONLY ? 'known' : failed ? 'fail' : 'warn'
  return { ...best, budget, verdict, runs }
}

const t0 = performance.now()
const cards = uniquePresets().filter(p => p.animated && (!only || only.includes(p.id)) && !isGpuCard(p))
const rows = cards.map(judge)
const f = (x: number) => x.toFixed(2)
const mark: Record<Verdict, string> = { pass: '✓', warn: '⚠', fail: '✗', known: '◦' }
const line = (r: Row) => `${mark[r.verdict]} ${r.id.padEnd(20)} ${f(r.norm).padStart(6)} ms of ${r.budget} (fails past ${f(r.budget * GATE_MARGIN)})   raw ${f(r.ms)} ms ÷ speed ${f(r.speed)}, ${r.frames} frames at ${r.fps} fps${r.runs.length > 1 ? `, runs ${r.runs.map(f).join(' / ')}` : ''}${r.id in WARN_ONLY ? `, warn-only: ${WARN_ONLY[r.id]}` : ''}`
const sorted = [...rows].sort((a, b) => b.norm / b.budget - a.norm / a.budget)
console.log(`Frame gate (#522): ${rows.length} animated CPU cards, layers + sample, median of ${FRAME_S} s of frames after ${WARM_S} s, in reference ms (raw ms ÷ the reference loop's speed here)`)
for (const r of sorted) console.log(line(r))

// the self-test: the lightest card plus spins worth three times the fail line, in reference units, must fail
const light = sorted.at(-1)
let caught = true, selfDetail = 'no card timed'
if (light) {
  const p = cards.find(c => c.id === light.id)!, n = Math.ceil((3 * liveBudget(p.id) * GATE_MARGIN) / SPIN_MS)
  const slow: WidgetPreset = { ...p, id: `${p.id}+slow`, chrome: undefined, layers: ctx => { for (let i = 0; i < n; i++) spin(); return withChrome(p)(ctx) } }
  const r = judge(slow)
  caught = r.verdict === 'fail'
  selfDetail = `${light.id} + ${n} reference spins reads ${f(r.norm)} ms: ${r.verdict}`
}

const by = (v: Verdict) => rows.filter(r => r.verdict === v)
const fails = by('fail'), warns = by('warn'), known = by('known')
const cleared = Object.keys(WARN_ONLY).filter(id => rows.some(r => r.id === id && r.verdict === 'pass'))
console.log(`\n${caught ? '✓' : '✗'} self-test: a card slowed past the line fails (${selfDetail})`)
console.log(`frame gate: ${by('pass').length} under budget, ${warns.length} within the margin (warning), ${known.length} warn-only, ${fails.length} over the line; ${((performance.now() - t0) / 1000).toFixed(0)} s`)
if (cleared.length) console.log(`warn-only cards under budget now (delete them from WARN_ONLY in scripts/lib/frame-budget.ts): ${cleared.join(', ')}`)
const gh = process.env.GITHUB_ACTIONS === 'true'
if (gh) {
  for (const r of fails) console.log(`::error title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, past ${f(r.budget * GATE_MARGIN)} ms (budget ${r.budget} ms × ${GATE_MARGIN}). docs/HARNESS.md › Frame budgets in CI`)
  for (const r of warns) console.log(`::warning title=frame budget ${r.id}::${r.id} reads ${f(r.norm)} ms a frame, over its ${r.budget} ms budget (fails past ${f(r.budget * GATE_MARGIN)} ms)`)
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const top = sorted.filter((r, i) => i < 15 || r.verdict !== 'pass')
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`### Frame gate (#522)`, '', `${fails.length} over the line, ${warns.length} warning(s), ${known.length} warn-only; self-test ${caught ? 'caught' : 'NOT caught'}. Reference ms = raw ms ÷ speed; fails past budget × ${GATE_MARGIN}.`, '',
    '| | card | ref ms | budget | raw ms | speed | fps |', '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
    ...top.map(r => `| ${mark[r.verdict]} | \`${r.id}\` | ${f(r.norm)} | ${r.budget} | ${f(r.ms)} | ${f(r.speed)} | ${r.fps} |`), '', ''].join('\n'))
}
mkdirSync('.snapshots', { recursive: true })
writeFileSync('.snapshots/frame-gate.json', JSON.stringify({ warmS: WARM_S, frameS: FRAME_S, margin: GATE_MARGIN, caught, rows: sorted }, null, 1))
const bad = fails.length > 0 || !caught
if (bad && !strict) console.warn('frame gate: not enforced here (CI=true or DOT_TIMING=strict enforces it)')
process.exit(bad && strict ? 1 : 0)
