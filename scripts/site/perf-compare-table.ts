/**
 * Before/after table for scripts/site/perf-compare.ts. Plain Node 24 runs it as is (type stripping, no imports from
 * the repo), so it works on a folder of downloaded artifacts without an install.
 *
 *   node scripts/site/perf-compare-table.ts <before> <after> [<after2> ...] [--rate 4] [--only menus,card]
 *
 * Each argument is a JSON file or a folder (searched for perf-compare JSON at any depth, so a folder of downloaded
 * `probe-captures-*` artifacts works), optionally named: `main=dl/main np1=dl/np1`. Without a name a set takes the
 * branch from its JSON. The first set is the baseline. Several files in one set are merged: the slices add up, and a
 * metric seen twice (two dispatches on one branch) pools its samples.
 *
 * Per metric and CPU rate it prints each set's median with its p25 to p75 band, then each later set's ratio of medians
 * to the baseline. The verdict is "within noise" when the two p25 to p75 bands overlap; otherwise it says which way it
 * moved, by the metric's own direction (fps is better higher). Flags print as yes/runs.
 * Quantiles use the probe's nearest-rank rule (report.ts `summarise`); keep them in step.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

interface Metric { scenario: string; metric: string; rate: number; unit: string; better: 'lower' | 'higher'; values: (number | null)[] }
interface Flag { scenario: string; flag: string; rate: number; values: boolean[] }
interface Doc {
  tool: string; version: number; slice: string; ref: string; sha: string; run: string | null; truncated: boolean
  runner: { os: string; cpus: number; model: string; chrome: string }
  metrics: Record<string, Metric>; flags: Record<string, Flag>; notes: string[]; errors: string[]
}
interface Group { label: string; files: string[]; metrics: Map<string, Metric>; flags: Map<string, Flag>; docs: Doc[] }
interface Sum { n: number; missed: number; median: number | null; p25: number | null; p75: number | null }

const argv = process.argv.slice(2)
const opt = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv.splice(i, 2)[1] : undefined }
const rateOnly = opt('rate')
const onlyRaw = opt('only')
const only = onlyRaw ? onlyRaw.split(',').filter(Boolean) : []
if (argv.length < 2 || argv.some(a => a.startsWith('--'))) {
  console.error('usage: node scripts/site/perf-compare-table.ts <before> <after> [<after2> ...] [--rate 4] [--only menus,card]\n  each set: a perf-compare JSON file or a folder of them, optionally `name=path`')
  process.exit(2)
}

function jsonFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { withFileTypes: true }).flatMap(e => {
    const p = join(path, e.name)
    return e.isDirectory() ? jsonFiles(p) : e.name.endsWith('.json') ? [p] : []
  })
}

function load(arg: string): Group {
  const m = /^([^=]+)=(.+)$/.exec(arg)
  const path = m ? m[2] : arg
  const set: Group = { label: m ? m[1] : '', files: [], metrics: new Map(), flags: new Map(), docs: [] }
  for (const f of jsonFiles(path)) {
    let d: Doc
    try { d = JSON.parse(readFileSync(f, 'utf8')) } catch { continue }
    if (d?.tool !== 'perf-compare') continue
    if (d.version !== 1) { console.error(`${f}: perf-compare JSON version ${d.version}, this table reads version 1`); process.exit(2) }
    set.files.push(f); set.docs.push(d)
    for (const [k, x] of Object.entries(d.metrics)) {
      const had = set.metrics.get(k)
      set.metrics.set(k, had ? { ...had, values: [...had.values, ...x.values] } : { ...x })
    }
    for (const [k, x] of Object.entries(d.flags)) {
      const had = set.flags.get(k)
      set.flags.set(k, had ? { ...had, values: [...had.values, ...x.values] } : { ...x })
    }
  }
  if (!set.files.length) { console.error(`${arg}: no perf-compare JSON found`); process.exit(2) }
  if (!set.label) {
    const refs = [...new Set(set.docs.map(d => `${d.ref}@${d.sha.slice(0, 7)}`))]
    set.label = refs.length === 1 ? refs[0] : basename(path)
  }
  return set
}

const rank = (s: number[], q: number) => s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]
function sum(values: (number | null)[]): Sum {
  const s = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b)
  const missed = values.length - s.length
  if (!s.length) return { n: 0, missed, median: null, p25: null, p75: null }
  return { n: s.length, missed, median: rank(s, 0.5), p25: rank(s, 0.25), p75: rank(s, 0.75) }
}

const sets = argv.map(load)
const base = sets[0]

const fmt = (v: number | null, unit: string) =>
  v === null ? 'n/a' : unit === 'count' ? String(Math.round(v * 10) / 10) : unit === 'score' ? v.toFixed(3) : unit === 'ms' && Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)
const cell = (s: Sum, unit: string) => s.n === 0 ? `n/a${s.missed ? ` (${s.missed} missed)` : ''}` : `${fmt(s.median, unit)} (${fmt(s.p25, unit)} to ${fmt(s.p75, unit)})${s.missed ? `, ${s.missed} missed` : ''}`

function verdict(a: Sum, b: Sum, m: Metric): string {
  if (a.median === null || b.median === null || a.p25 === null || a.p75 === null || b.p25 === null || b.p75 === null) return 'n/a'
  const ratio = a.median === 0 ? (b.median === 0 ? '×1.00' : 'from 0') : `×${(b.median / a.median).toFixed(2)}`
  if (b.p25 <= a.p75 && a.p25 <= b.p75) return `${ratio} within noise`
  const up = b.median > a.median
  const better = m.better === 'higher' ? up : !up
  const word = m.unit === 'ms' ? (better ? 'faster' : 'slower') : m.unit === 'count' ? (up ? 'more' : 'fewer') : up ? 'higher' : 'lower'
  return `${ratio} ${word}${m.unit === 'ms' ? '' : better ? ' (better)' : ' (worse)'}`
}

const keep = (scenario: string, rate: number) =>
  (rateOnly === undefined || String(rate) === rateOnly) && (!only.length || only.some(o => scenario.startsWith(o)))
const order = (a: { scenario: string; rate: number; name: string }, b: { scenario: string; rate: number; name: string }) =>
  a.scenario.localeCompare(b.scenario) || a.rate - b.rate || a.name.localeCompare(b.name)

const keys = [...new Set(sets.flatMap(s => [...s.metrics.keys()]))]
  .map(k => { const m = sets.map(s => s.metrics.get(k)).find(Boolean)!; return { k, m, scenario: m.scenario, rate: m.rate, name: m.metric } })
  .filter(x => keep(x.scenario, x.rate)).sort(order)

const head = ['scenario', 'metric', 'CPU', ...sets.map(s => `${s.label} median (p25 to p75)`), ...sets.slice(1).map(s => `${s.label} vs ${base.label}`)]
const out = [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`]
for (const { k, m } of keys) {
  const sums = sets.map(s => sum(s.metrics.get(k)?.values ?? []))
  const rows = [m.scenario, `${m.metric} (${m.unit})`, `${m.rate}×`, ...sums.map(s => cell(s, m.unit)), ...sums.slice(1).map(s => verdict(sums[0], s, m))]
  out.push(`| ${rows.join(' | ')} |`)
}

const fkeys = [...new Set(sets.flatMap(s => [...s.flags.keys()]))]
  .map(k => { const f = sets.map(s => s.flags.get(k)).find(Boolean)!; return { k, f, scenario: f.scenario, rate: f.rate, name: f.flag } })
  .filter(x => keep(x.scenario, x.rate)).sort(order)
if (fkeys.length) {
  out.push('', `| scenario | flag | CPU | ${sets.map(s => `${s.label} yes/runs`).join(' | ')} |`, `|---|---|---|${sets.map(() => '---').join('|')}|`)
  for (const { k, f } of fkeys) out.push(`| ${f.scenario} | ${f.flag} | ${f.rate}× | ${sets.map(s => { const v = s.flags.get(k)?.values ?? []; return v.length ? `${v.filter(Boolean).length}/${v.length}` : 'n/a' }).join(' | ')} |`)
}

// what could make the comparison unfair or thin
const warn: string[] = []
const of = (s: Group, pick: (d: Doc) => string) => [...new Set(s.docs.map(pick))]
for (const [what, pick] of [['CPU model', (d: Doc) => d.runner.model], ['Chrome', (d: Doc) => d.runner.chrome]] as const) {
  const all = new Set(sets.flatMap(s => of(s, pick)))
  if (all.size > 1) warn.push(`runs used more than one ${what}: ${sets.map(s => `${s.label}: ${of(s, pick).join(', ')}`).join('; ')}`)
}
for (const s of sets) {
  const slices = new Set(s.docs.map(d => d.slice))
  const missing = sets.flatMap(o => o.docs.map(d => d.slice)).filter(x => !slices.has(x))
  if (missing.length) warn.push(`${s.label} has no ${[...new Set(missing)].join(', ')} slice: those rows show n/a`)
  for (const d of s.docs) {
    if (d.truncated) warn.push(`${s.label} ${d.slice}: stopped early at the deadline, fewer runs than asked`)
    if (d.errors.length) warn.push(`${s.label} ${d.slice}: ${d.errors.length} page error(s), first: ${d.errors[0]}`)
  }
}
const thin = keys.filter(({ k }) => sets.some(s => { const v = sum(s.metrics.get(k)?.values ?? []); return v.n > 0 && v.n < 5 }))
if (thin.length) warn.push(`${thin.length} row(s) have fewer than 5 samples in a set: read those as a hint, not a number`)

console.log(`perf-compare: ${sets.map(s => `${s.label} (${s.files.length} file${s.files.length === 1 ? '' : 's'}, runs ${of(s, d => d.run ?? 'local').join(', ')})`).join(' vs ')}\n`)
console.log(out.join('\n'))
if (warn.length) console.log(['', '**Read with care**', ...warn.map(w => `- ${w}`)].join('\n'))
