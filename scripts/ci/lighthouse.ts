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
 *   npx tsx scripts/ci/lighthouse.ts --base https://matrix.reactopia.me/   → the live site
 *   npx tsx scripts/ci/lighthouse.ts --routes /,/henry/ --forms mobile --out lh
 *   npx tsx scripts/ci/lighthouse.ts --routes /mosaic/ --runs 3 --trace   → 3 runs each, the median-TBT one reported
 *   npx tsx scripts/ci/lighthouse.ts --routes /,/mosaic/ --forms mobile --timeout 90   → a PR push: bounded and quick
 *   npx tsx scripts/ci/lighthouse.ts --slice 1/4 --out lh     → shard 1 of 4 (balanced by measured route cost)
 *   npx tsx scripts/ci/lighthouse.ts --merge lh               → merge sharded `_shard-*.json` summaries into one table
 *
 * `--bin <path>` (or `$LIGHTHOUSE_BIN`) runs a pre-installed `lighthouse` CLI binary directly with `node` instead of
 * invoking `pnpm dlx` on every route. `--runs N` audits each route N times and reports the median-TBT run.
 * Writes `<out>/<route>-<form>.json` (the full report) and `<out>/summary.md`, and appends the summary to
 * $GITHUB_STEP_SUMMARY when it is set. Chrome comes from $CHROME or the usual paths (scripts/lib/cdp.ts).
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findChrome } from '../lib/cdp'
import { serveVercel } from '../site/serve'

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

interface ShardMeta { base: string; rows: { route: string; form: string; md: string }[]; losses: [string, string[]][] }
const renderSummary = (base: string, rows: string[], losses: Map<string, string[]>, label = '') => [
  `## Lighthouse (${LIGHTHOUSE}${label}) on ${base}`, '',
  '| Route | Form | Perf | A11y | SEO | BP | LCP | CLS | TBT | FCP | LCP element |', '|---|---|---|---|---|---|---|---|---|---|---|', ...rows, '',
  '### Audits that lost points', '', ...[...losses].sort((x, y) => y[1].length - x[1].length).map(([title, where]) => `- **${title}**: ${where.join(', ')}`), '',
].join('\n')

// Merge mode: combine `_shard-*.json` files produced by parallel `--slice` jobs into one unified Markdown table
const mergeDir = opt('--merge')
if (mergeDir) {
  const dir = resolve(mergeDir)
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /^_shard-.*\.json$/.test(f)).sort() : []
  if (!files.length) { console.log(`lighthouse merge: no _shard-*.json in ${dir}`); process.exit(0) }
  const metas = files.map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')) as ShardMeta)
  const order = new Map(ROUTES.flatMap((r, i) => [['mobile', i * 2], ['desktop', i * 2 + 1]].map(([f, k]) => [`${r}|${f}`, k as number])))
  const rows = metas.flatMap(m => m.rows).sort((a, b) => (order.get(`${a.route}|${a.form}`) ?? 999) - (order.get(`${b.route}|${b.form}`) ?? 999))
  const losses = new Map<string, string[]>()
  for (const m of metas) for (const [k, where] of m.losses) losses.set(k, [...(losses.get(k) ?? []), ...where])
  const md = renderSummary(metas[0].base, rows.map(r => r.md), losses)
  writeFileSync(join(dir, 'summary.md'), md)
  console.log(md)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
  process.exit(0)
}

const routes = (opt('--routes') ?? ROUTES.join(',')).split(',').map(s => s.trim()).filter(Boolean)
const forms = (opt('--forms') ?? 'mobile,desktop').split(',').filter(f => f === 'mobile' || f === 'desktop')
const sliceRaw = opt('--slice')
const SLICE = sliceRaw ? (() => { const m = /^(\d+)\/(\d+)$/.exec(sliceRaw); const i = Number(m?.[1]), n = Number(m?.[2]); if (!m || i < 1 || i > n) { console.error(`bad --slice ${sliceRaw} (want i/n)`); process.exit(2) } return { i, n } })() : undefined
const out = resolve(opt('--out') ?? join('.snapshots', 'lighthouse'))
const runs = Math.max(1, Math.min(9, Number(opt('--runs')) || 1)), trace = argv.includes('--trace')
const limit = Math.max(30, Math.min(600, Number(opt('--timeout')) || 180)) * 1000
const bin = opt('--bin') ?? process.env.LIGHTHOUSE_BIN
const lhBin = bin && existsSync(bin) ? resolve(bin) : undefined
const chrome = findChrome()
if (!chrome) { console.error('no Chrome found (set $CHROME)'); process.exit(2) }
mkdirSync(out, { recursive: true })

// Balanced LPT sharding across `(route, form)` pairs so heavy routes (/blog/ mobile & desktop) run on different shards
const allPairs = routes.flatMap(route => forms.map(form => ({ route, form })))
const pairs = (() => {
  if (!SLICE) return allPairs
  const bins = Array.from({ length: SLICE.n }, () => ({ load: 0, items: [] as { route: string; form: string }[] }))
  const sorted = [...allPairs].sort((a, b) => (COST[b.route] ?? 13) - (COST[a.route] ?? 13))
  for (const item of sorted) {
    bins.sort((a, b) => a.load - b.load)
    bins[0].items.push(item)
    bins[0].load += COST[item.route] ?? 13
  }
  const byIdx = new Map(allPairs.map((p, i) => [`${p.route}|${p.form}`, i]))
  return bins[SLICE.i - 1].items.sort((a, b) => (byIdx.get(`${a.route}|${a.form}`) ?? 0) - (byIdx.get(`${b.route}|${b.form}`) ?? 0))
})()
if (!pairs.length) { console.log(`lighthouse slice ${SLICE?.i}/${SLICE?.n}: no routes`); process.exit(0) }

// the routes to audit, compressed before the first run (scripts/site/serve.ts, #641: the first run paid for it)
const server = opt('--base') ? undefined : await serveVercel(4319, pairs.map(p => p.route))
const base = opt('--base') ?? server!.url

interface Audit { id: string; title: string; score: number | null; scoreDisplayMode: string; displayValue?: string; numericValue?: number; details?: unknown }
interface Report { categories: Record<string, { score: number | null; auditRefs: { id: string; weight: number }[] }>; audits: Record<string, Audit>; runtimeError?: { message: string } }

/** Run a command without blocking this process's event loop; resolves its exit code (null when killed at `--timeout`). */
const exec = (cmd: string, args: string[]) => new Promise<number | null>(done => {
  const env = { ...process.env, CHROME_PATH: chrome }
  const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'], env, shell: process.platform === 'win32' && !lhBin })
  const timer = setTimeout(() => child.kill('SIGKILL'), limit)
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
const rows: { route: string; form: string; md: string }[] = [], losses = new Map<string, string[]>(), consentLcp: string[] = [], bfMiss: string[] = []
let ran = 0
try {
  for (const { route, form } of pairs) {
    const slug = `${route.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'home'}-${form}`, file = join(out, `${slug}.json`)
    const url = new URL(route.replace(/^\//, ''), base).href
    const lhArgs = (f: string) => [url, '--quiet', '--output=json', `--output-path=${f}`, `--only-categories=${CATEGORIES.join(',')}`,
      `--chrome-flags=${chromeFlags}`, '--max-wait-for-load=45000', ...(form === 'desktop' ? ['--preset=desktop'] : []), ...(trace ? ['--save-assets'] : [])]
    // async on purpose: the server above lives in this process, and a blocking spawnSync leaves it unable to answer
    const run = async (f: string) => { rmSync(f, { force: true }); const status = await invoke(lhArgs(f)); return status === 0 && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as Report : undefined }
    const done: Report[] = []
    let lhr: Report | undefined
    for (let i = 1; i <= runs; i++) {
      const f = runs > 1 ? join(out, `${slug}-${i}.json`) : file
      // one retry: a run on a shared runner now and then loses its trace (NO_NAVSTART)
      lhr = await run(f)
      if (!lhr || lhr.runtimeError) lhr = await run(f)
      if (lhr && !lhr.runtimeError) done.push(lhr)
      console.log(`${route} ${form} run ${i}: TBT ${lhr?.audits['total-blocking-time']?.numericValue?.toFixed(0) ?? 'failed'} ms`)
    }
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

const label = SLICE ? `, shard ${SLICE.i}/${SLICE.n}` : ''
if (consentLcp.length) losses.set('performance: The consent bar was the LCP element (#757)', consentLcp)
if (bfMiss.length) losses.set('performance: Why the back/forward cache missed (#772)', bfMiss)
const md = renderSummary(base, rows.map(r => r.md), losses, label)
writeFileSync(join(out, 'summary.md'), md)
writeFileSync(join(out, `_shard-${SLICE ? SLICE.i : 'all'}.json`), JSON.stringify({ base, rows, losses: [...losses] } satisfies ShardMeta))
console.log(md)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
const gate = !opt('--base')
if (consentLcp.length && gate) console.error(`the consent bar was the LCP element: ${consentLcp.join(', ')} (#757)`)
if (bfMiss.length && gate) console.error(`the back/forward cache missed: ${bfMiss.join(', ')} (#772)`)
process.exit(ran && (!gate || (!consentLcp.length && !bfMiss.length)) ? 0 : 1)
