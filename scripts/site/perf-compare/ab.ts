/**
 * A/B mode of scripts/site/perf-compare.ts (#701): two builds measured by one probe on one runner, run by run, so every
 * pair of samples shares the CPU, the Chrome build and whatever state the machine is in. The base side runs first on
 * even runs and the head side first on odd ones, so neither always runs second.
 *
 * The JSON (version 2) holds both sides with their own ref and sha; the runner, Chrome and the harness's own ref are
 * recorded once. Each sample carries its run index (`pairs`), and the paired statistic matches base and head by it:
 * per pair the ratio head / base (for counts, the difference head - base, since a count is often 0), then the median
 * with p25 to p75 of those. "Within noise" when that band holds 1 (for counts, 0).
 * scripts/site/perf-compare-table.ts reads this JSON too and repeats `paired` (it imports nothing); keep them in step.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { summarise, type Metric, type Report } from './report'

export interface Side { name: 'base' | 'head'; ref: string; sha: string; dir: string; report: Report }
export interface Paired { n: number; kind: 'ratio' | 'diff'; median: number | null; p25: number | null; p75: number | null }

/** The ref and sha of one side: `PC_BASE_REF` / `PC_BASE_SHA` (or `HEAD`) from the workflow, else the folder. */
export function sideOf(name: 'base' | 'head', dir: string, report: Report): Side {
  const env = (k: string) => process.env[`PC_${name.toUpperCase()}_${k}`] || ''
  return { name, ref: env('REF') || dir, sha: env('SHA'), dir, report }
}

const rank = (s: number[], q: number) => s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]

/** Per-pair ratio (or difference, for counts) of head to base, matched by run index; the first sample of a pair counts. */
export function paired(a: Pick<Metric, 'unit' | 'pairs'> & { values: (number | null)[] }, b: Pick<Metric, 'pairs'> & { values: (number | null)[] }): Paired {
  const kind = a.unit === 'count' ? 'diff' : 'ratio'
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
  const base = new Map<number, number>()
  a.values.forEach((v, i) => { if (ok(v) && !base.has(a.pairs[i])) base.set(a.pairs[i], v) })
  const seen = new Set<number>(), out: number[] = []
  b.values.forEach((h, i) => {
    const p = b.pairs[i], x = base.get(p)
    if (!ok(h) || x === undefined || seen.has(p)) return
    seen.add(p)
    out.push(kind === 'diff' ? h - x : x === 0 ? (h === 0 ? 1 : Infinity) : h / x)
  })
  const s = out.sort((x, y) => x - y)
  return s.length ? { n: s.length, kind, median: rank(s, 0.5), p25: rank(s, 0.25), p75: rank(s, 0.75) } : { n: 0, kind, median: null, p25: null, p75: null }
}

/** "×0.82 faster", "×1.03 within noise", "+1 more (worse)": by the band and the metric's own direction. */
export function pairedVerdict(p: Paired, unit: string, better: 'lower' | 'higher'): string {
  if (p.median === null || p.p25 === null || p.p75 === null) return 'n/a'
  const one = p.kind === 'diff' ? 0 : 1
  const num = (v: number) => (p.kind === 'diff' ? `${v >= 0 ? '+' : ''}${+v.toFixed(2)}` : v === Infinity ? '×∞' : `×${v.toFixed(2)}`)
  const band = `${num(p.median)} (${num(p.p25)} to ${num(p.p75)}, ${p.n} pairs)`
  if (p.p25 <= one && one <= p.p75) return `${band} within noise`
  const up = p.median > one, good = better === 'higher' ? up : !up
  const word = unit === 'ms' ? (good ? 'faster' : 'slower') : unit === 'count' ? (up ? 'more' : 'fewer') : up ? 'higher' : 'lower'
  return `${band} ${word}${unit === 'ms' ? '' : good ? ' (better)' : ' (worse)'}`
}

export function abJson(base: Side, head: Side, slice: string, truncated: boolean) {
  const meta = base.report.meta(truncated)
  const runner = { ...meta.runner, chrome: base.report.chrome || head.report.chrome }
  const side = (s: Side) => ({ ref: s.ref, sha: s.sha, ...s.report.body() })
  return {
    tool: 'perf-compare', version: 2, mode: 'ab', slice,
    harness: { ref: meta.ref, sha: meta.sha }, run: meta.run, runner, runs: meta.runs, rates: meta.rates, truncated, at: meta.at,
    order: 'base first on even runs, head first on odd runs',
    sides: { base: side(base), head: side(head) },
  }
}

export function abMarkdown(base: Side, head: Side, slice: string): string {
  const f = (v: number | null) => (v === null ? 'n/a' : `${+v.toFixed(2)}`)
  const cell = (m?: Metric) => { const s = summarise(m?.values ?? []); return s.n ? `${f(s.median)} (${f(s.p25)} to ${f(s.p75)})` : 'n/a' }
  const lines = [`### perf-compare A/B: ${slice}`, '', `base ${base.ref} ${base.sha.slice(0, 7)}, head ${head.ref} ${head.sha.slice(0, 7)}, one runner`, '',
    '| scenario | metric | CPU | base median (p25 to p75) | head median (p25 to p75) | head vs base, per pair |', '|---|---|---|---|---|---|']
  for (const [k, a] of base.report.metrics) {
    const b = head.report.metrics.get(k)
    lines.push(`| ${a.scenario} | ${a.metric} (${a.unit}) | ${a.rate}× | ${cell(a)} | ${cell(b)} | ${b ? pairedVerdict(paired(a, b), a.unit, a.better) : 'n/a'} |`)
  }
  for (const [k, a] of base.report.flags) {
    const b = head.report.flags.get(k), yes = (v: boolean[]) => `${v.filter(Boolean).length}/${v.length}`
    lines.push(`| ${a.scenario} | ${a.flag} (yes/runs) | ${a.rate}× | ${yes(a.values)} | ${b ? yes(b.values) : 'n/a'} | |`)
  }
  for (const s of [base, head]) {
    if (s.report.notes.length) lines.push('', `${s.name} notes:`, ...s.report.notes.map(n => `- ${n}`))
    if (s.report.errors.length) lines.push('', `**${s.name} page errors**`, ...s.report.errors.slice(0, 10).map(e => `- ${e}`))
  }
  return lines.join('\n') + '\n'
}

export function writeAb(base: Side, head: Side, slice: string, truncated: boolean) {
  const dir = '.snapshots/perf-compare'
  mkdirSync(dir, { recursive: true })
  const file = `${dir}/ab-${slice}.json`
  writeFileSync(file, JSON.stringify(abJson(base, head, slice, truncated), null, 2))
  const md = abMarkdown(base, head, slice)
  writeFileSync(`${dir}/ab-${slice}.md`, md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md)
  return { file, md }
}
