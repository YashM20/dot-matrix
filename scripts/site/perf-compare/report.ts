/**
 * The report of scripts/site/perf-compare.ts: samples by key, summarised as median, p25 and p75 (nearest rank on the
 * sorted samples; with 9 runs those are the 3rd, 5th and 7th), written as JSON and a markdown table. The JSON is what
 * scripts/site/perf-compare-table.ts reads; keep `version` in step with it (1: one build, 2: A/B, see `ab.ts`).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { cpus, platform, release } from 'node:os'

export type Better = 'lower' | 'higher'
/** `pairs[i]` is the run index of `values[i]` (`Report.pair` when it was added): A/B mode pairs base and head by it. */
export interface Metric { scenario: string; metric: string; rate: number; unit: string; better: Better; values: number[]; pairs: number[] }
export interface Flag { scenario: string; flag: string; rate: number; values: boolean[]; pairs: number[] }
export interface Summary { n: number; median: number | null; p25: number | null; p75: number | null }

const rank = (s: number[], q: number) => s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]
export function summarise(values: number[]): Summary {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!s.length) return { n: 0, median: null, p25: null, p75: null }
  return { n: s.length, median: rank(s, 0.5), p25: rank(s, 0.25), p75: rank(s, 0.75) }
}

export class Report {
  readonly metrics = new Map<string, Metric>()
  readonly flags = new Map<string, Flag>()
  readonly notes: string[] = []
  readonly errors: string[] = []
  /** Browser.getVersion of the Chrome the runs used. */
  chrome = ''
  /** The run index the next samples belong to; the probe sets it before each run (and each frame window). */
  pair = 0
  readonly slice: string
  readonly runs: number
  readonly rates: number[]
  constructor(slice: string, runs: number, rates: number[]) { this.slice = slice; this.runs = runs; this.rates = rates }

  /** One sample; `null` (the thing never showed in time) is kept as a missed run, not a number. */
  add(scenario: string, metric: string, rate: number, value: number | null, unit = 'ms', better: Better = 'lower') {
    const key = `${scenario}/${metric}@${rate}x`
    const m = this.metrics.get(key) ?? { scenario, metric, rate, unit, better, values: [], pairs: [] }
    this.metrics.set(key, m)
    m.values.push(value === null || !Number.isFinite(value) ? NaN : Math.round(value * 100) / 100)
    m.pairs.push(this.pair)
  }
  flag(scenario: string, flag: string, rate: number, value: boolean) {
    const key = `${scenario}/${flag}@${rate}x`
    const f = this.flags.get(key) ?? { scenario, flag, rate, values: [], pairs: [] }
    this.flags.set(key, f)
    f.values.push(value)
    f.pairs.push(this.pair)
  }

  /** What every JSON shares: the harness's own ref and sha (the checkout this runs from), the runner and the plan. */
  meta(truncated: boolean) {
    const git = (args: string[]) => { try { return execFileSync('git', args, { encoding: 'utf8' }).trim() } catch { return '' } }
    return {
      ref: process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']),
      sha: process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']),
      run: process.env.GITHUB_RUN_ID ?? null,
      runner: { os: `${platform()} ${release()}`, cpus: cpus().length, model: cpus()[0]?.model ?? '', chrome: this.chrome },
      runs: this.runs, rates: this.rates, truncated, at: new Date().toISOString(),
    }
  }

  /** The samples: metrics with their summary, flags with their count, notes and page errors. */
  body() {
    return {
      metrics: Object.fromEntries([...this.metrics].map(([k, m]) => [k, { ...m, values: m.values.map(v => (Number.isNaN(v) ? null : v)), missed: m.values.filter(Number.isNaN).length, ...summarise(m.values) }])),
      flags: Object.fromEntries([...this.flags].map(([k, f]) => [k, { ...f, yes: f.values.filter(Boolean).length, n: f.values.length }])),
      notes: this.notes, errors: this.errors,
    }
  }

  json(truncated: boolean) {
    return { tool: 'perf-compare', version: 1, slice: this.slice, ...this.meta(truncated), ...this.body() }
  }

  markdown(): string {
    const f = (v: number | null, unit: string) => (v === null ? 'n/a' : unit === 'ms' ? `${v.toFixed(1)}` : unit === 'kB' ? v.toFixed(1) : String(+v.toFixed(3)))
    const lines = [`### perf-compare: ${this.slice}`, '', '| scenario | metric | CPU | median | p25 to p75 | n | missed |', '|---|---|---|---|---|---|---|']
    for (const m of this.metrics.values()) {
      const s = summarise(m.values)
      lines.push(`| ${m.scenario} | ${m.metric} (${m.unit}) | ${m.rate}× | ${f(s.median, m.unit)} | ${f(s.p25, m.unit)} to ${f(s.p75, m.unit)} | ${s.n} | ${m.values.filter(Number.isNaN).length} |`)
    }
    for (const fl of this.flags.values()) lines.push(`| ${fl.scenario} | ${fl.flag} (yes/runs) | ${fl.rate}× | ${fl.values.filter(Boolean).length}/${fl.values.length} | | | |`)
    if (this.notes.length) lines.push('', ...this.notes.map(n => `- ${n}`))
    if (this.errors.length) lines.push('', '**Page errors**', ...this.errors.slice(0, 10).map(e => `- ${e}`))
    return lines.join('\n') + '\n'
  }

  write(truncated: boolean) {
    const dir = '.snapshots/perf-compare'
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/${this.slice}.json`, JSON.stringify(this.json(truncated), null, 2))
    const md = this.markdown()
    writeFileSync(`${dir}/${this.slice}.md`, md)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md)
    return `${dir}/${this.slice}.json`
  }
}
