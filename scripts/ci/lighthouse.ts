/**
 * The one way Lighthouse runs: on the SEO routes, mobile and desktop, from the probes workflow's `lighthouse` job and
 * the on-demand seo-audit workflow (docs/HARNESS.md). The same engine and throttling as PageSpeed Insights, without
 * its API key: Performance, Accessibility, SEO and Best practices per route, the Core Web Vitals lab numbers (LCP,
 * CLS, TBT as the lab stand-in for INP), and every audit that lost points. A build is served the way Vercel serves it
 * (`scripts/site/serve.ts`: vercel.json redirects, headers, compression and real 404s).
 * A report: it exits 0 unless Lighthouse itself never ran, because shared runners are too noisy to gate on timings.
 * Two gates that aren't timings, on a build only: a run whose LCP element sits in the consent bar (`.consent`, #757),
 * and a page the back/forward cache didn't restore (the `bf-cache` audit, #772), exit 1. The cache's reasons are listed.
 *
 *   npx tsx scripts/ci/lighthouse.ts                          → dist/ (build first), served like Vercel
 *   DOT480_PRODUCTION_LOADS=6 npx tsx scripts/ci/lighthouse.ts --base https://matrix.reactopia.me/ --routes /,/mosaic/ --forms mobile --runs 3
 *     → the live site, only with loads approved: routes × forms × runs must fit (scripts/lib/production.ts, at most 20)
 *   npx tsx scripts/ci/lighthouse.ts --routes /,/henry/ --forms mobile --out lh
 *   npx tsx scripts/ci/lighthouse.ts --routes /mosaic/ --runs 3 --trace   → 3 runs each, the median-TBT one reported
 *   npx tsx scripts/ci/lighthouse.ts --routes /,/mosaic/ --forms mobile --timeout 90   → a PR push: bounded and quick
 *   npx tsx scripts/ci/lighthouse.ts --slice 1/4 --out lh     → shard 1 of 4 (balanced by measured route cost)
 *   npx tsx scripts/ci/lighthouse.ts --merge lh               → merge sharded `_shard-*.json` summaries into one table
 *   npx tsx scripts/ci/lighthouse.ts --plan                   → every page in dist/sitemap.xml and the jobs a sweep of them needs (#786)
 *   npx tsx scripts/ci/lighthouse.ts --sweep --routes <all> --slice 1/10 --budget 600   → one job of that sweep, on dist/ served like Vercel
 *   npx tsx scripts/ci/lighthouse.ts --merge lh --sweep --routes <all> --before sweep.json --of <commit>   → its ranked table; exits 1 when it missed a tenth of the pages
 * The sweep measures a build on the runner, never the live site (#794): one sweep of the live site cost about 50,000 of
 * the CDN's monthly requests.
 *
 * `--budget <s>` is the time this process may take: near its end no audit starts, the one running stops, and the table
 * lists the finished rows and the pages not reached. Set it under the CI step's own limit. The rows are also saved to
 * `_shard-*.json` after every page, so a killed job keeps them. On a build, a page not reached exits 1: its gates never ran.
 * `--bin <path>` (or `$LIGHTHOUSE_BIN`) runs a pre-installed `lighthouse` CLI binary directly with `node` instead of
 * invoking `pnpm dlx` on every route. `--runs N` audits each route N times and reports the median-TBT run.
 * Writes `<out>/<route>-<form>.json` (the full report) and `<out>/summary.md`, and appends the summary to
 * $GITHUB_STEP_SUMMARY when it is set. Chrome comes from $CHROME or the usual paths (scripts/lib/cdp.ts).
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findChrome } from '../lib/cdp'
import { guardLoad, planLoads } from '../lib/production'
import { serveVercel } from '../site/serve'
import { coverage, mergeShards, rankSlow, renderSweep, sitemapRoutes, slicePart, slowdownFor, sweepJob, sweepJobs, typicalRun, type Reading, type Sweep, type SweepShard } from './lighthouse-sweep'

const LIGHTHOUSE = 'lighthouse@13.6.0'
/** The SEO routes: home (ALL, #315), three boards (the first on its own path), two widget pages, the blog, the essay, a
 *  markdown post, about and the legal pages. The 404 is left out: Lighthouse refuses a page that answers 404
 *  (scripts/site/seo-check.ts checks it). */
const ROUTES = ['/', '/henry/', '/mosaic/', '/components/', '/widget/timer/', '/widget/weather/', '/blog/', '/blog/dot-matrix-essay/', '/blog/living-matter/', '/about/', '/privacy', '/terms']
const CATEGORIES = ['performance', 'accessibility', 'seo', 'best-practices']
/** Measured seconds per audit on a runner, so `--slice` balances heavy routes (`/blog/` ~52 s, `/` ~18 s) apart. */
const COST: Record<string, number> = { '/blog/': 52, '/': 18 }

const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }

interface Pair { route: string; form: string }
interface ShardMeta { base: string; rows: (Pair & { md: string })[]; losses: [string, string[]][]; missed?: Pair[] }
const renderSummary = (base: string, rows: string[], losses: Map<string, string[]>, missed: Pair[], label = '') => [
  `## Lighthouse (${LIGHTHOUSE}${label}) on ${base}`, '',
  '| Route | Form | Perf | A11y | SEO | BP | LCP | CLS | TBT | FCP | LCP element |', '|---|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
  ...(missed.length ? [`**Not reached before the time limit:** ${missed.map(p => `${p.route} ${p.form}`).join(', ')}`, ''] : []),
  '### Audits that lost points', '', ...[...losses].sort((x, y) => y[1].length - x[1].length).map(([title, where]) => `- **${title}**: ${where.join(', ')}`), '',
].join('\n')

const SWEEP = argv.includes('--sweep')
const toSummary = (md: string) => { console.log(md); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n') }
const shardFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(f => /^_shard-.*\.json$/.test(f)).sort().map(f => join(dir, f)) : [])

// Plan mode: what a sweep measures, as `routes=` and `jobs=` lines for $GITHUB_OUTPUT: the pages of the build's own
// sitemap. Its addresses name production (the build's SITE_URL); only their paths are kept, and nothing is fetched
if (argv.includes('--plan')) {
  const file = join('dist', 'sitemap.xml'), xml = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const site = /<loc>\s*([^<\s]+)/.exec(xml)?.[1]
  const all = site ? sitemapRoutes(xml, site) : []
  if (!all.length) { console.error(`no pages in ${file} (build first)`); process.exit(1) }
  console.log(`routes=${all.join(',')}\njobs=${JSON.stringify(sweepJobs(all.length))}`)
  process.exit(0)
}

// Merge mode of a sweep: every job's rows, ranked and compared with the sweep before. Writes `sweep.json` and `summary.md`
if (SWEEP && opt('--merge')) {
  const dir = resolve(opt('--merge')!), old = opt('--before')
  const shards = shardFiles(dir).map(f => JSON.parse(readFileSync(f, 'utf8')) as SweepShard)
  const sweep: Sweep = { ...mergeShards(shards, (opt('--routes') ?? '').split(',').filter(Boolean), opt('--base') ?? shards[0]?.base ?? '', new Date().toISOString()), of: opt('--of') }
  const before = old && existsSync(old) ? JSON.parse(readFileSync(old, 'utf8')) as Sweep : undefined
  const share = coverage(sweep)
  mkdirSync(dir, { recursive: true })
  const md = renderSweep(sweep, before)
  writeFileSync(join(dir, 'sweep.json'), JSON.stringify(sweep))
  writeFileSync(join(dir, 'summary.md'), md)
  toSummary(md)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `full=${share >= 0.9}\n`)
  // slow pages never fail a sweep, but missing a tenth of the site does: it is no baseline for the next one
  if (share < 0.9) console.log(`::error title=sweep::measured only ${Math.round(share * 100)} % of the pages (the table above has the ones it did)`)
  process.exit(share < 0.9 ? 1 : 0)
}

// Merge mode: combine `_shard-*.json` files produced by parallel `--slice` jobs into one unified Markdown table
const mergeDir = opt('--merge')
if (mergeDir) {
  const dir = resolve(mergeDir)
  const files = shardFiles(dir)
  if (!files.length) { console.log(`lighthouse merge: no _shard-*.json in ${dir}`); process.exit(0) }
  const metas = files.map(f => JSON.parse(readFileSync(f, 'utf8')) as ShardMeta)
  const order = new Map(ROUTES.flatMap((r, i) => [['mobile', i * 2], ['desktop', i * 2 + 1]].map(([f, k]) => [`${r}|${f}`, k as number])))
  const rows = metas.flatMap(m => m.rows).sort((a, b) => (order.get(`${a.route}|${a.form}`) ?? 999) - (order.get(`${b.route}|${b.form}`) ?? 999))
  const losses = new Map<string, string[]>()
  for (const m of metas) for (const [k, where] of m.losses) losses.set(k, [...(losses.get(k) ?? []), ...where])
  const md = renderSummary(metas[0].base, rows.map(r => r.md), losses, metas.flatMap(m => m.missed ?? []))
  writeFileSync(join(dir, 'summary.md'), md)
  toSummary(md)
  process.exit(0)
}

const routes = (opt('--routes') ?? ROUTES.join(',')).split(',').map(s => s.trim()).filter(Boolean)
const forms = (opt('--forms') ?? (SWEEP ? 'mobile' : 'mobile,desktop')).split(',').filter(f => f === 'mobile' || f === 'desktop')
const sliceRaw = opt('--slice')
const SLICE = sliceRaw ? (() => { const m = /^(\d+)\/(\d+)$/.exec(sliceRaw); const i = Number(m?.[1]), n = Number(m?.[2]); if (!m || i < 1 || i > n) { console.error(`bad --slice ${sliceRaw} (want i/n)`); process.exit(2) } return { i, n } })() : undefined
const out = resolve(opt('--out') ?? join('.snapshots', 'lighthouse'))
const runs = Math.max(1, Math.min(9, Number(opt('--runs')) || 1)), trace = argv.includes('--trace')
const limit = Math.max(30, Math.min(600, Number(opt('--timeout')) || 180)) * 1000
/** ms left of `--budget`, counted from this process's start. */
const budget = Number(opt('--budget')) || Infinity, left = () => budget * 1000 - performance.now()
/** No audit starts with less than this left: the quickest takes about 10 s. */
const outOfTime = () => left() < 10_000
const bin = opt('--bin') ?? process.env.LIGHTHOUSE_BIN
const lhBin = bin && existsSync(bin) ? resolve(bin) : undefined
const chrome = findChrome()
if (!chrome) { console.error('no Chrome found (set $CHROME)'); process.exit(2) }
mkdirSync(out, { recursive: true })

// Balanced LPT sharding across `(route, form)` pairs so heavy routes (/blog/ mobile & desktop) run on different shards
const allPairs = routes.flatMap(route => forms.map(form => ({ route, form })))
const pairs = SLICE ? slicePart(allPairs, SLICE, p => (SWEEP ? 1 : COST[p.route] ?? 13)) : allPairs
if (!pairs.length) { console.log(`lighthouse slice ${SLICE?.i}/${SLICE?.n}: no routes`); process.exit(0) }

// the routes to audit, compressed before the first run (scripts/site/serve.ts, #641: the first run paid for it)
const server = opt('--base') ? undefined : await serveVercel(4319, pairs.map(p => p.route))
const base = opt('--base') ?? server!.url
// the Vercel team's hosts only with that many loads approved (retries use what is left): CDN budget, docs/DEPLOY.md
try { planLoads(base, SWEEP ? pairs.length + 2 : pairs.length * runs) } catch (e) { server?.stop(); console.error((e as Error).message); process.exit(2) }

interface Audit { id: string; title: string; score: number | null; scoreDisplayMode: string; displayValue?: string; numericValue?: number; details?: unknown }
interface Report { categories: Record<string, { score: number | null; auditRefs: { id: string; weight: number }[] }>; audits: Record<string, Audit>; runtimeError?: { message: string }; environment?: { benchmarkIndex?: number } }

/** Run a command without blocking this process's event loop; resolves its exit code (null when killed at `--timeout` or at the end of `--budget`). */
const exec = (cmd: string, args: string[]) => new Promise<number | null>(done => {
  const env = { ...process.env, CHROME_PATH: chrome }
  const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'], env, shell: process.platform === 'win32' && !lhBin })
  const timer = setTimeout(() => child.kill('SIGKILL'), Math.max(0, Math.min(limit, left())))
  child.on('error', () => { clearTimeout(timer); done(null) })
  child.on('close', code => { clearTimeout(timer); done(code) })
})
const invoke = (lhArgs: string[]) => (lhBin
  ? (/\.[cm]?js$/i.test(lhBin) ? exec(process.execPath, [lhBin, ...lhArgs]) : exec(lhBin, lhArgs))
  : exec('pnpm', ['dlx', LIGHTHOUSE, ...lhArgs]))
const ms = (a?: Audit) => (a?.numericValue === undefined ? '-' : `${(a.numericValue / 1000).toFixed(2)} s`)
/** The LCP element's CSS selector: its node in `lcp-breakdown-insight` (Lighthouse 13), else `largest-contentful-paint-element`. */
const lcpElement = (r: Report): string => {
  const find = (v: unknown): string | undefined => {
    if (!v || typeof v !== 'object') return undefined
    const o = v as { type?: string; selector?: string }
    if (o.type === 'node' && typeof o.selector === 'string') return o.selector
    for (const x of Object.values(o)) { const s = find(x); if (s) return s }
    return undefined
  }
  return find(r.audits['lcp-breakdown-insight']?.details) ?? find(r.audits['largest-contentful-paint-element']?.details) ?? '-'
}
/** The consent bar (src/site/analytics/banner.ts) must never be the page's largest paint (#757). */
const inConsent = (sel: string) => /(^|[\s>.])consent\b/.test(sel)
/** Why the back/forward cache didn't restore the page (the `bf-cache` audit's rows), e.g. `Internal error (IgnoreEventAndEvict)`. */
const bfReasons = (r: Report): string[] => {
  const a = r.audits['bf-cache'], items = (a?.details as { items?: { reason?: string; protocolReason?: string }[] } | undefined)?.items ?? []
  if (!a || a.score === null || a.score >= 1) return []
  return items.length ? items.map(i => `${i.reason ?? '?'}${i.protocolReason ? ` (${i.protocolReason})` : ''}`) : [a.displayValue ?? 'failed']
}
const pct = (s: number | null | undefined) => (s === null || s === undefined ? '-' : String(Math.round(s * 100)))

if (!lhBin) {
  // `pnpm dlx` resolves Lighthouse's own dependencies fresh, so a registry hiccup fails every audit. Install once up front
  let installed = false
  for (let i = 1; i <= 3 && !installed; i++) {
    installed = await invoke(['--version']) === 0
    if (!installed && i < 3) { console.log(`${LIGHTHOUSE} did not install (try ${i} of 3), trying again in 20 s`); await new Promise(r => setTimeout(r, 20_000)) }
  }
  if (!installed) { server?.stop(); console.error(`${LIGHTHOUSE} did not install (pnpm's error is above): no audit ran`); process.exit(1) }
}

const chromeFlags = '--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --disable-background-networking --password-store=basic'
const label = SLICE ? `, shard ${SLICE.i}/${SLICE.n}` : ''
const shardFile = join(out, `_shard-${SLICE ? SLICE.i : 'all'}.json`)
/** One Lighthouse run of `route` into `f`, undefined when it left no report. One retry: a run on a shared runner now and
 *  then loses its trace (NO_NAVSTART). Without a report, `outOfTime()` tells the caller whether the budget ended or Lighthouse failed. */
const audit = async (route: string, form: string, f: string, extra: string[]): Promise<Report | undefined> => {
  const url = new URL(route.replace(/^\//, ''), base).href
  const lhArgs = [url, '--quiet', '--output=json', `--output-path=${f}`, `--chrome-flags=${chromeFlags}`, '--max-wait-for-load=45000', ...(form === 'desktop' ? ['--preset=desktop'] : []), ...extra]
  // async on purpose: the server above lives in this process, and a blocking spawnSync leaves it unable to answer
  const run = async () => {
    try { guardLoad(url) } catch (e) { console.log((e as Error).message); return undefined }
    rmSync(f, { force: true }); const status = await invoke(lhArgs); return status === 0 && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as Report : undefined
  }
  const lhr = await run()
  return (!lhr || lhr.runtimeError) && !outOfTime() ? await run() : lhr
}
const slugOf = (route: string, form: string) => `${route.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'home'}-${form}`

// one job of a sweep (scripts/ci/lighthouse-sweep.ts): performance only, and a report kept only for a page still over a limit
if (SWEEP) {
  const tmp = join(out, '_run.json'), reports = new Map<string, Report[]>()
  const benchmarks: number[] = [] // how fast this runner is, read by every report
  const measure = async (route: string) => {
    const r = await audit(route, 'mobile', tmp, ['--only-categories=performance', '--skip-audits=bf-cache', '--disable-full-page-screenshot', `--throttling.cpuSlowdownMultiplier=${slowdownFor(benchmarks)}`])
    if (r?.environment?.benchmarkIndex) benchmarks.push(r.environment.benchmarkIndex)
    return r
  }
  const started = performance.now()
  await measure('/')
  const cold = benchmarks.splice(0)[0]
  await measure('/')
  console.log(`warm-up: / twice in ${((performance.now() - started) / 1000).toFixed(0)} s, not reported; runner benchmark ${cold ?? '-'} cold, ${benchmarks[0] ?? '-'} warm`)
  const { rows, missed } = await sweepJob({
    routes: pairs.map(p => p.route), outOfTime,
    audit: async route => {
      const t0 = performance.now(), r = await measure(route), v = (id: string) => r?.audits[id]?.numericValue
      const lcp = v('largest-contentful-paint'), tbt = v('total-blocking-time'), cls = v('cumulative-layout-shift')
      const ok = r && !r.runtimeError && lcp !== undefined && tbt !== undefined && cls !== undefined
      const reading: Reading | undefined = ok ? { lcp, tbt, cls, el: lcpElement(r) } : undefined
      console.log(`${route} ${reading ? `LCP ${lcp!.toFixed(0)} ms, TBT ${tbt!.toFixed(0)} ms, CLS ${cls!.toFixed(3)}` : outOfTime() ? 'stopped at the time limit' : `failed (${r?.runtimeError?.message.slice(0, 80) ?? 'no report'})`} in ${((performance.now() - t0) / 1000).toFixed(0)} s`)
      if (!reading) return outOfTime() ? 'stopped' : 'failed'
      reports.set(route, [...(reports.get(route) ?? []), r!])
      return reading
    },
    save: (rows, missed) => writeFileSync(shardFile, JSON.stringify({ base, rows, missed } satisfies SweepShard)),
  })
  rmSync(tmp, { force: true })
  for (const p of rankSlow(rows)) writeFileSync(join(out, `${slugOf(p.route, 'mobile')}.json`), JSON.stringify(reports.get(p.route)![typicalRun(rows.find(r => r.route === p.route)!.runs)]))
  if (missed.length) console.log(`::warning title=sweep::the time limit came before ${missed.length} of ${pairs.length} pages${label}`)
  console.log(`${rows.length} of ${pairs.length} pages in ${(performance.now() / 1000).toFixed(0)} s, CPU slowdown ${slowdownFor(benchmarks)}x (benchmark ${Math.round(Math.min(...benchmarks))} to ${Math.round(Math.max(...benchmarks))})${missed.length ? `; not reached: ${missed.join(', ')}` : ''}`)
  process.exit(0)
}

const rows: ShardMeta['rows'] = [], losses = new Map<string, string[]>(), consentLcp: string[] = [], bfMiss: string[] = []
let ran = 0
const missed = () => pairs.slice(rows.length)
const save = () => writeFileSync(shardFile, JSON.stringify({ base, rows, losses: [...losses], missed: missed() } satisfies ShardMeta))
try {
  for (const { route, form } of pairs) {
    save()
    if (outOfTime()) break
    const slug = slugOf(route, form), file = join(out, `${slug}.json`)
    const done: Report[] = []
    let lhr: Report | undefined
    for (let i = 1; i <= runs && !outOfTime(); i++) {
      const f = runs > 1 ? join(out, `${slug}-${i}.json`) : file
      lhr = await audit(route, form, f, [`--only-categories=${CATEGORIES.join(',')}`, ...(trace ? ['--save-assets'] : [])])
      if (lhr && !lhr.runtimeError) done.push(lhr)
      console.log(`${route} ${form} run ${i}: TBT ${lhr?.audits['total-blocking-time']?.numericValue?.toFixed(0) ?? 'failed'} ms`)
    }
    if (!done.length && outOfTime()) break // cut off, or no time for its retry: it counts as not reached
    if (!done.length && !lhr) { rows.push({ route, form, md: `| ${route} | ${form} | failed | | | | | | | | |` }); continue }
    if (!done.length) { rows.push({ route, form, md: `| ${route} | ${form} | ${lhr!.runtimeError!.message.slice(0, 60)} | | | | | | | | |` }); continue }
    const tbt = (r: Report) => r.audits['total-blocking-time']?.numericValue ?? 0
    done.sort((x, y) => tbt(x) - tbt(y))
    lhr = done[(done.length - 1) >> 1]
    if (runs > 1) writeFileSync(file, JSON.stringify(lhr))
    ran++
    const hit = done.filter(d => inConsent(lcpElement(d))).length
    if (hit) consentLcp.push(`${route} ${form} (${hit} of ${done.length} runs)`)
    const bf = bfReasons(lhr)
    if (bf.length) bfMiss.push(`${route} ${form}: ${bf.join('; ')}`)
    const a = lhr.audits, c = lhr.categories
    rows.push({
      route, form,
      md: `| ${route} | ${form} | ${pct(c.performance?.score)} | ${pct(c.accessibility?.score)} | ${pct(c.seo?.score)} | ${pct(c['best-practices']?.score)} | ${ms(a['largest-contentful-paint'])} | ${a['cumulative-layout-shift']?.displayValue ?? '-'} | ${a['total-blocking-time']?.displayValue ?? '-'}${done.length > 1 ? ` (${done.map(d => Math.round(tbt(d))).join(', ')})` : ''} | ${ms(a['first-contentful-paint'])} | \`${lcpElement(lhr).replace(/\|/g, '\\|').slice(-60)}\`${hit ? ` (consent bar in ${hit} of ${done.length})` : ''} |`,
    })
    for (const cat of CATEGORIES) for (const ref of c[cat]?.auditRefs ?? []) {
      const au = a[ref.id]
      if (!au || au.score === null || au.score >= 0.9 || au.scoreDisplayMode === 'manual' || au.scoreDisplayMode === 'notApplicable') continue
      const key = `${cat}: ${au.title}`, where = losses.get(key) ?? []
      where.push(`${route} ${form}${au.displayValue ? ` (${au.displayValue})` : ''}`)
      losses.set(key, where)
    }
  }
} finally { server?.stop() }

if (consentLcp.length) losses.set('performance: The consent bar was the LCP element (#757)', consentLcp)
if (bfMiss.length) losses.set('performance: Why the back/forward cache missed (#772)', bfMiss)
const md = renderSummary(base, rows.map(r => r.md), losses, missed(), label)
writeFileSync(join(out, 'summary.md'), md)
save()
toSummary(md)
if (missed().length) console.log(`::warning title=lighthouse::the time limit came before ${missed().length} of ${pairs.length} audits${label}`)
const gate = !opt('--base')
if (consentLcp.length && gate) console.error(`the consent bar was the LCP element: ${consentLcp.join(', ')} (#757)`)
if (bfMiss.length && gate) console.error(`the back/forward cache missed: ${bfMiss.join(', ')} (#772)`)
process.exit(ran && (!gate || (!consentLcp.length && !bfMiss.length && !missed().length)) ? 0 : 1)
