/**
 * The sweep's own parts (#786, docs/HARNESS.md › Live sweep): every sitemap page of a production build served on the
 * runner (#794: the live site's CDN has a monthly request cap, and one sweep of it cost about 50,000 requests), mobile,
 * spread over several jobs, then one ranked table of the slow ones and what got worse since the last sweep. `lighthouse.ts`
 * runs Lighthouse and reads the files; everything here is plain data in and out, so scripts/verify/lighthouse-sweep.ts
 * checks it in Node with a made-up clock.
 *
 * One sweep job, in order: a warm-up page nobody reports, loaded twice (a job's first page reads a false high TBT, the second
 * load tells how fast the runner is), every page of its slice once, then the second looks with the time left: pages that gave no number first, then pages over a limit, worst
 * first, up to three runs each. The table reads the median. The rows are saved after every audit, so a job that runs out
 * of time, or is killed, keeps what it finished.
 */

export type Metric = 'lcp' | 'tbt' | 'cls'
const METRICS: Metric[] = ['lcp', 'tbt', 'cls']
/** One Lighthouse run of one page: LCP and TBT in ms, and the LCP element's selector. */
export interface Reading { lcp: number; tbt: number; cls: number; el: string }
/** A page with every run it got. No runs: Lighthouse failed on it each time. */
export interface SweepRow { route: string; runs: Reading[] }
export interface SweepShard { base: string; rows: SweepRow[]; missed: string[] }
/** The merged sweep, kept as an artifact: the next sweep compares with it. `of`: what was measured (a build's commit). */
export interface Sweep extends SweepShard { at: string; of?: string }
/** A sweep of a build served on the runner, or (sweeps before #794's switch) of the live site. */
export const onRunner = (base: string) => ['localhost', '127.0.0.1'].includes(new URL(base).hostname)

/** A page over one of these is measured again, and listed when its median is still over (docs/HARNESS.md says how they were chosen). */
export const LIMITS: Record<Metric, number> = { lcp: 1500, tbt: 300, cls: 0.01 }
/** Where web.dev and Lighthouse call the metric poor: with the limit it gives the three metrics one scale to rank on. */
const POOR: Record<Metric, number> = { lcp: 4000, tbt: 600, cls: 0.25 }
/** The smallest rise that counts as worse, as an amount and as a share: past what two sweeps of one page differ by. */
const NOISE: Record<Metric, { by: number; share: number }> = { lcp: { by: 300, share: 0.2 }, tbt: { by: 150, share: 0.5 }, cls: { by: 0.01, share: 0.2 } }
/** Runs a page over a limit gets before it is listed. */
const RUNS = 3
/** Pages one job measures: about 7.4 s each, so 5 minutes of a job's 10, and the rest for the second looks. */
const PAGES_PER_JOB = 40
/** Slow pages with the same LCP element that make one row: they likely have one cause. */
const ALIKE = 3
/** Rows a list shows; the rest are counted, and every page is in sweep.json. */
const SHOWN = 40

/**
 * The CPU slowdown Lighthouse simulates on this runner, from its own benchmark of it (`environment.benchmarkIndex`).
 * Runners read 2,500 to 4,250, and with the default 4x everywhere one page's TBT read 183 ms on a fast one and 526 ms on
 * a slow one, so a sweep compared runners. A faster runner is slowed more, as if each page ran on one that reads 3,000.
 * `benchmarks`: the readings so far, whose median counts. The job's very first page doesn't belong in it: a cold runner
 * reads up to a third low there.
 */
export const slowdownFor = (benchmarks: number[]) => (benchmarks.length ? Math.round(Math.min(8, Math.max(2, (4 * middle(benchmarks)) / 3000)) * 100) / 100 : 4)

// ---- splitting ----

/**
 * Part `i` of `n` (from 1) of `items`: dearest first, each onto the part with the least cost so far, then back in the
 * list's own order. The same on every runner, and every item lands in exactly one part.
 */
export function slicePart<T>(items: T[], { i, n }: { i: number; n: number }, cost: (x: T) => number): T[] {
  const parts = Array.from({ length: n }, () => ({ load: 0, at: [] as number[] }))
  const order = items.map((x, at) => ({ at, cost: cost(x) })).sort((a, b) => b.cost - a.cost)
  for (const o of order) {
    let least = parts[0]
    for (const p of parts) if (p.load < least.load) least = p
    least.at.push(o.at)
    least.load += o.cost
  }
  return parts[i - 1].at.sort((a, b) => a - b).map(at => items[at])
}

/** The sitemap's pages as paths, once each. A page on another origin than `base` is left out. */
export function sitemapRoutes(xml: string, base: string): string[] {
  const origin = new URL(base).origin, routes = new Set<string>()
  for (const [, loc] of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const url = new URL(loc.replace(/&amp;/g, '&'))
    if (url.origin === origin) routes.add(url.pathname)
  }
  return [...routes]
}

/** The jobs a sweep of `pages` pages needs, as the workflow's matrix. */
export const sweepJobs = (pages: number): { id: number; slice: string }[] => {
  const n = Math.max(1, Math.ceil(pages / PAGES_PER_JOB))
  return Array.from({ length: n }, (_, k) => ({ id: k + 1, slice: `${k + 1}/${n}` }))
}

// ---- reading a page ----

/** The middle value; of an even count, the lower of the two. */
const middle = (xs: number[]) => [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1]
/** Each metric's median over the page's runs, with the element of the run whose LCP it is. Undefined without a run. */
export function medianOf(runs: Reading[]): Reading | undefined {
  if (!runs.length) return undefined
  const [lcp, tbt, cls] = METRICS.map(m => middle(runs.map(r => r[m])))
  return { lcp, tbt, cls, el: runs.find(r => r.lcp === lcp)!.el }
}
export const overLimits = (r: Reading): Metric[] => METRICS.filter(m => r[m] > LIMITS[m])
/** How far past its limit one metric is: 0 at the limit, 1 where it turns poor. */
const past = (r: Reading, m: Metric) => (r[m] - LIMITS[m]) / (POOR[m] - LIMITS[m])
/** A reading ranks by its worst metric. */
const severity = (r: Reading) => Math.max(...METRICS.map(m => past(r, m)))
/** The run that holds the median of the page's worst metric: the report worth keeping. */
export function typicalRun(runs: Reading[]): number {
  const med = medianOf(runs)!
  const worst = METRICS.reduce((a, b) => (past(med, b) > past(med, a) ? b : a))
  return runs.findIndex(r => r[worst] === med[worst])
}

// ---- one job ----

export interface SweepJob {
  routes: string[]
  /** One audit with its retry. `failed`: Lighthouse gave no numbers. `stopped`: the time limit cut it off. */
  audit: (route: string) => Promise<Reading | 'failed' | 'stopped'>
  /** True once there is no time to start another audit. */
  outOfTime: () => boolean
  /** Called before the first audit and after each one, with all rows so far and the pages not reached yet. */
  save: (rows: SweepRow[], missed: string[]) => void
}

/** Measures one job's pages and returns its rows and the pages the time limit left out. The warm-up is the caller's. */
export async function sweepJob({ routes, audit, outOfTime, save }: SweepJob): Promise<{ rows: SweepRow[]; missed: string[] }> {
  const rows: SweepRow[] = []
  const missed = () => routes.slice(rows.length)
  save(rows, missed())
  for (const route of routes) {
    const r = outOfTime() ? 'stopped' : await audit(route)
    if (r === 'stopped') return { rows, missed: missed() }
    rows.push({ route, runs: r === 'failed' ? [] : [r] })
    save(rows, missed())
  }
  // second looks, once every page has its first: a page with no number comes before a firmer number
  const want = (r: SweepRow) => (r.runs.length && overLimits(r.runs[0]).length ? RUNS : 1)
  const urgency = (r: SweepRow) => (r.runs.length ? severity(r.runs[0]) : 1e9)
  for (const row of rows.filter(r => r.runs.length < want(r)).sort((a, b) => urgency(b) - urgency(a))) {
    for (let tries = 0; tries < RUNS && row.runs.length < want(row); tries++) {
      const r = outOfTime() ? 'stopped' : await audit(row.route)
      if (r === 'stopped') return { rows, missed: [] }
      if (r !== 'failed') row.runs.push(r)
      save(rows, [])
    }
  }
  return { rows, missed: [] }
}

// ---- the whole sweep ----

/** Joins the jobs' files. An expected page that no file has (its job never started) is missed too. */
export function mergeShards(shards: SweepShard[], expected: string[], base: string, at: string): Sweep {
  const rows = shards.flatMap(s => s.rows), have = new Set(rows.map(r => r.route))
  const all = new Set([...expected, ...shards.flatMap(s => s.missed)])
  return { base, at, rows, missed: [...all].filter(r => !have.has(r)) }
}

/** The share of the pages asked for that gave a number. */
export const coverage = (s: Sweep) => s.rows.filter(r => r.runs.length).length / Math.max(1, s.rows.length + s.missed.length)

export interface Slow { route: string; runs: number; med: Reading; over: Metric[] }
/** The pages whose median is over a limit, worst first. */
export function rankSlow(rows: SweepRow[]): Slow[] {
  return rows.flatMap(({ route, runs }) => {
    const med = medianOf(runs), over = med ? overLimits(med) : []
    return med && over.length ? [{ route, runs: runs.length, med, over }] : []
  }).sort((a, b) => severity(b.med) - severity(a.med) || a.route.localeCompare(b.route))
}

/** The last two parts of a selector: `div.essay > header.hero > img.post-hero` and `header.hero > img.post-hero` are one element. */
const tail = (el: string) => el.split(' > ').slice(-2).join(' > ')
/** The ranked pages as rows: pages over on LCP alone, with the same LCP element, share the worst one's row. */
export function groupSlow(slow: Slow[]): Slow[][] {
  const rows = new Map<string, Slow[]>(), key = (p: Slow) => (p.over.join() === 'lcp' ? tail(p.med.el) : p.route)
  for (const p of slow) rows.set(key(p), [...(rows.get(key(p)) ?? []), p])
  return [...rows.values()].flatMap(g => (g.length >= ALIKE ? [g] : g.map(p => [p]))).sort((a, b) => slow.indexOf(a[0]) - slow.indexOf(b[0]))
}

export interface Change { route: string; metric: Metric; before: number; now: number }
/**
 * What moved since the sweep before. Worse: over the limit on each of three runs, and up by more than NOISE; two of three
 * isn't enough, since one page's LCP can read 0.9 s and 1.8 s in turn. Better: it was over the limit and is under it now. A page only one of the two sweeps has says nothing.
 */
export function compareSweeps(before: SweepRow[], now: SweepRow[]): { worse: Change[]; better: Change[] } {
  const old = new Map(before.map(r => [r.route, medianOf(r.runs)])), worse: Change[] = [], better: Change[] = []
  for (const { route, runs } of now) {
    const a = old.get(route), b = medianOf(runs)
    if (!a || !b) continue
    for (const metric of METRICS) {
      const change = { route, metric, before: a[metric], now: b[metric] }, over = b[metric] > LIMITS[metric]
      const rose = b[metric] - a[metric] >= Math.max(NOISE[metric].by, a[metric] * NOISE[metric].share)
      if (rose && runs.length >= RUNS && runs.every(r => r[metric] > LIMITS[metric])) worse.push(change)
      else if (!over && a[metric] > LIMITS[metric]) better.push(change)
    }
  }
  const size = (c: Change) => Math.abs(c.now - c.before) / (POOR[c.metric] - LIMITS[c.metric])
  const largest = (cs: Change[]) => cs.sort((x, y) => size(y) - size(x))
  return { worse: largest(worse), better: largest(better) }
}

const show = (m: Metric, v: number) => (m === 'lcp' ? `${(v / 1000).toFixed(2)} s` : m === 'tbt' ? `${Math.round(v)} ms` : v.toFixed(3))
const NAME: Record<Metric, string> = { lcp: 'LCP', tbt: 'TBT', cls: 'CLS' }
const more = (n: number) => (n > SHOWN ? [`- and ${n - SHOWN} more, in \`sweep.json\``] : [])

/** The middle page's LCP and TBT in both sweeps, over the pages both have: a slide of the whole site shows here. */
function drift(before: Sweep, now: Sweep): string {
  const a = new Map(before.rows.map(r => [r.route, medianOf(r.runs)])), b = new Map(now.rows.map(r => [r.route, medianOf(r.runs)]))
  const both = [...b.keys()].filter(r => a.get(r) && b.get(r))
  if (!both.length) return ''
  const mid = (x: typeof a, m: Metric) => show(m, middle(both.map(r => x.get(r)![m])))
  return ` The middle page: LCP ${mid(a, 'lcp')} → ${mid(b, 'lcp')}, TBT ${mid(a, 'tbt')} → ${mid(b, 'tbt')}.`
}

/** The report: the ranked table, what got worse, and the pages with no number. */
export function renderSweep(s: Sweep, before?: Sweep): string {
  // a page on the runner's server has no address to visit: name its path
  const link = (route: string) => (onRunner(s.base) ? `\`${route}\`` : `[${route}](${new URL(route, s.base).href})`)
  const slow = rankSlow(s.rows), groups = groupSlow(slow), failed = s.rows.filter(r => !r.runs.length).map(r => r.route)
  const out = [
    onRunner(s.base) ? `## Sweep of ${s.of ? `a build of ${s.of}` : 'a build'}, served on the runner` : `## Live sweep of ${s.base}`, '',
    `Lighthouse on mobile, ${s.at.slice(0, 10)}. ${s.rows.length - failed.length} of ${s.rows.length + s.missed.length} sitemap pages measured, **${slow.length} over a limit** (${METRICS.map(m => `${NAME[m]} over ${show(m, LIMITS[m])}`).join(', ')}).`, '',
  ]
  if (slow.length) {
    out.push('| # | Page | LCP | TBT | CLS | Runs | LCP element |', '|---|---|---|---|---|---|---|')
    groups.slice(0, SHOWN).forEach(([p, ...rest], i) => {
      const cells = METRICS.map(m => (p.over.includes(m) ? `**${show(m, p.med[m])}**` : show(m, p.med[m])))
      out.push(`| ${i + 1} | ${link(p.route)}${rest.length ? ` and ${rest.length} more` : ''} | ${cells.join(' | ')} | ${p.runs} | \`${p.med.el.replace(/[|`]/g, ' ').slice(-60)}\` |`)
    })
    out.push('', ...more(groups.length), '', `Worst first, by how far the worst metric is from its limit to web.dev's poor mark. Bold is over the limit. Each number is the median of the page's runs. A page with fewer than ${RUNS} runs is one the job had no time to check again.`)
    for (const g of groups.slice(0, SHOWN).filter(g => g.length > 1)) {
      const lcp = g.map(p => p.med.lcp)
      out.push('', `**${g.length} pages have the same LCP element, \`${tail(g[0].med.el)}\`,** so they share row ${groups.indexOf(g) + 1} (LCP ${show('lcp', Math.min(...lcp))} to ${show('lcp', Math.max(...lcp))}): ${g.map(p => link(p.route)).join(', ')}`)
    }
  }
  if (s.missed.length) out.push('', `### Not reached: ${s.missed.length}`, '', `A job hit its time limit before these pages: ${s.missed.join(', ')}`)
  if (failed.length) out.push('', `### No result: ${failed.length}`, '', `Lighthouse failed on every try: ${failed.join(', ')}`)
  out.push('', '### Since the last sweep', '')
  if (before) {
    const { worse, better } = compareSweeps(before.rows, s.rows)
    const list = (title: string, cs: Change[]) => ['', `**${title}:** ${cs.length || 'none'}`, '',
      ...cs.slice(0, SHOWN).map(c => `- ${link(c.route)} ${NAME[c.metric]} ${show(c.metric, c.before)} → ${show(c.metric, c.now)}`), ...more(cs.length)]
    // a build on the runner has no CDN in front of it, so its LCP can read apart from the live site's: TBT and CLS compare
    const mixed = onRunner(before.base) !== onRunner(s.base) ? ` That sweep measured ${onRunner(before.base) ? 'a build on the runner' : 'the live site'}, so LCP doesn't compare.` : ''
    out.push(`Compared with ${before.at.slice(0, 10)}.${drift(before, s)}${mixed}`, ...list('Worse', worse), ...list('Back under the limit', better))
  } else out.push('No earlier sweep to compare with.')
  if (slow.length) {
    out.push('', '### Look closer', '', 'The `sweep-<n>` artifacts of this run hold one report for each listed page. For traces, run a few again:', '', '```bash',
      `gh workflow run probes -f lighthouse=build -f lighthouse_runs=3 -f lighthouse_routes=/privacy,${groups.slice(0, 5).map(([p]) => p.route).join(',')}`, '```')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}
