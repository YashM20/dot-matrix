/**
 * The live sweep without a browser (#786, scripts/ci/lighthouse-sweep.ts) for `pnpm verify`: how the pages split into
 * jobs, what a job does with a page over a limit or one that fails, what a job that runs out of time keeps, the ranking,
 * and what counts as worse than the sweep before. Lighthouse is a list of made-up readings and the clock counts audits.
 * The sweep measures a build served on the runner (#794): its report names paths, says when the sweep it compares with
 * measured the live site, and points at `lighthouse=build` for a closer look, never at the live site.
 * On its own: `tsx scripts/verify/lighthouse-sweep.ts`.
 */
import { pathToFileURL } from 'node:url'
import { compareSweeps, coverage, groupSlow, LIMITS, medianOf, mergeShards, rankSlow, renderSweep, sitemapRoutes, slicePart, slowdownFor, sweepJob, sweepJobs, typicalRun, type Reading, type Sweep, type SweepRow } from '../ci/lighthouse-sweep'
import { checker, type Assert } from '../lib/check'

const BASE = 'https://example.com/'
const read = (lcp: number, tbt = 0, cls = 0, el = 'p'): Reading => ({ lcp, tbt, cls, el })
const row = (route: string, ...runs: Reading[]): SweepRow => ({ route, runs })
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Runs a job over scripted readings (the last one repeats), with time for `time` audits, the last of them cut off when `cut`. */
async function job(script: Record<string, (Reading | 'failed')[]>, time = Infinity, cut = false) {
  const asked: string[] = [], saves: { rows: SweepRow[]; missed: string[] }[] = []
  const result = await sweepJob({
    routes: Object.keys(script),
    outOfTime: () => asked.length >= time,
    audit: async route => {
      const nth = asked.filter(r => r === route).length
      asked.push(route)
      return cut && asked.length >= time ? 'stopped' : script[route][Math.min(nth, script[route].length - 1)]
    },
    save: (rows, missed) => saves.push(structuredClone({ rows, missed })),
  })
  return { ...result, asked, saves }
}

export async function lighthouseSweepChecks(assert: Assert) {
  // splitting
  const pages = Array.from({ length: 361 }, (_, i) => `/p${i}/`), jobs = sweepJobs(pages.length)
  const cost = (p: string) => (p === '/p3/' ? 52 : 13)
  const parts = jobs.map(j => { const [i, n] = j.slice.split('/').map(Number); return slicePart(pages, { i, n }, cost) })
  assert('sweep: every page lands in exactly one job', same(parts.flat().sort(), [...pages].sort()), `${parts.length} jobs`)
  const loads = parts.map(p => p.reduce((s, x) => s + cost(x), 0))
  assert('sweep: the jobs differ by at most one page of work', Math.max(...loads) - Math.min(...loads) <= 13, `${Math.min(...loads)} to ${Math.max(...loads)} s`)
  assert('sweep: a job keeps the list\'s order', parts.every(p => same(p, pages.filter(x => p.includes(x)))))
  assert('sweep: one page still makes one job', same(sweepJobs(1), [{ id: 1, slice: '1/1' }]))
  assert('sweep: the sitemap gives paths on this site, once each', same(sitemapRoutes(`<urlset><url><loc>${BASE}</loc></url><url><loc>
    ${BASE}pond/</loc></url><url><loc>${BASE}pond/</loc></url><url><loc>https://other.com/x</loc></url></urlset>`, BASE), ['/', '/pond/']))

  assert('sweep: a faster runner is slowed more, an unknown one gets Lighthouse\'s own 4x', slowdownFor([3000]) === 4 && slowdownFor([4200, 900, 4200]) === 5.6 && slowdownFor([2500]) === 3.33 && slowdownFor([]) === 4 && slowdownFor([90000]) === 8)

  // one job
  const fine = read(700), slow = read(4000), noisy = [read(3509), read(1370), read(1400)]
  const full = await job({ '/a/': [fine], '/noisy/': noisy, '/broken/': ['failed', fine], '/slow/': [slow], '/dead/': ['failed'] })
  const runsOf = (route: string) => full.rows.find(r => r.route === route)!.runs.length
  assert('sweep: a page under the limits is measured once, one over them three times', runsOf('/a/') === 1 && runsOf('/noisy/') === 3 && runsOf('/slow/') === 3)
  assert('sweep: a page that failed gets another try and its number', runsOf('/broken/') === 1 && runsOf('/dead/') === 0)
  assert('sweep: second looks come after every page has its first, failures first, then the worst', same(full.asked.slice(0, 7), ['/a/', '/noisy/', '/broken/', '/slow/', '/dead/', '/broken/', '/dead/']) && full.asked.indexOf('/slow/', 5) < full.asked.indexOf('/noisy/', 5), full.asked.join(' '))
  assert('sweep: one noisy read does not list a page, a slow page is listed', same(rankSlow(full.rows).map(s => s.route), ['/slow/']))

  // the time limit
  const short = await job({ '/a/': [fine], '/b/': [slow], '/c/': [fine], '/d/': [fine] }, 2)
  assert('sweep: a job out of time keeps the rows it finished and names the rest', same(short.rows.map(r => r.route), ['/a/', '/b/']) && same(short.missed, ['/c/', '/d/']))
  const cut = await job({ '/a/': [fine], '/b/': [fine], '/c/': [fine] }, 2, true)
  assert('sweep: an audit the limit cut off counts as not reached', same(cut.rows.map(r => r.route), ['/a/']) && same(cut.missed, ['/b/', '/c/']))
  const late = await job({ '/a/': [slow], '/b/': [fine] }, 3)
  assert('sweep: out of time during the second looks, the first numbers stay', !late.missed.length && late.rows[0].runs.length === 2 && late.rows[1].runs.length === 1)
  assert('sweep: the rows are saved before the first audit and after each one', full.saves.length === full.asked.length + 1 && same(full.saves[0].missed, Object.keys({ '/a/': 0, '/noisy/': 0, '/broken/': 0, '/slow/': 0, '/dead/': 0 })) && short.saves.at(-1)!.rows.length === 2)

  // joining the jobs
  const merged = mergeShards([{ base: BASE, rows: full.rows, missed: [] }, { base: BASE, rows: short.rows.slice(0, 0), missed: ['/late/'] }], ['/a/', '/late/', '/lost/'], BASE, '2026-12-16T00:00:00.000Z')
  assert('sweep: pages of a job that left no file count as not reached', same(merged.missed, ['/late/', '/lost/']))
  assert('sweep: coverage counts the pages with a number', Math.abs(coverage(merged) - 4 / 7) < 1e-9 && coverage(mergeShards([], ['/a/'], BASE, '')) === 0)

  // medians and ranking
  const med = medianOf([read(3000, 10, 0.2, 'a'), read(2000, 900, 0, 'b'), read(1000, 500, 0.1, 'c')])!
  assert('sweep: each metric has its own median, the element is the median LCP run\'s', same(med, read(2000, 500, 0.1, 'b')))
  assert('sweep: the kept report is the run with the median of the worst metric', typicalRun([read(900, 100), read(900, 900), read(900, 500)]) === 2)
  const ranked = rankSlow([row('/shift/', read(700, 0, 0.02)), row('/tbt/', read(700, 900)), row('/lcp/', read(2750)), row('/at-limit/', read(LIMITS.lcp, LIMITS.tbt, LIMITS.cls)), row('/none/')])
  assert('sweep: pages over a limit rank by how close their worst metric is to poor', same(ranked.map(r => r.route), ['/tbt/', '/lcp/', '/shift/']), ranked.map(r => r.route).join(' '))

  const hero = (route: string, lcp: number, tbt = 0) => row(route, read(lcp, tbt, 0, `${route === '/b2/' ? 'div.essay > ' : ''}header.hero > img.post-hero`))
  const groups = groupSlow(rankSlow([hero('/b1/', 1700), hero('/b2/', 1800), hero('/b3/', 1600), hero('/b4/', 1700, 900), row('/x/', read(1750, 0, 0, 'a > b')), row('/y/', read(1650, 0, 0, 'a > b'))]))
  assert('sweep: three pages slow on the same LCP element share a row, two do not, nor a page that also blocks', same(groups.map(g => g.map(p => p.route)), [['/b4/'], ['/b2/', '/b1/', '/b3/'], ['/x/'], ['/y/']]), JSON.stringify(groups.map(g => g.map(p => p.route))))

  // against the sweep before
  const three = (r: Reading) => [r, r, r]
  const before = [row('/up/', read(1400)), row('/wobble/', read(1400)), row('/once/', read(700)), row('/fixed/', ...three(read(2900))), row('/still/', ...three(read(2900))), row('/gone/', read(700)), row('/flip/', read(900)), row('/blocked/', ...three(read(700, 400)))]
  const now = [row('/up/', ...three(read(2000))), row('/wobble/', ...three(read(1600))), row('/once/', read(2500)), row('/flip/', read(900), read(1700), read(1800)), row('/fixed/', read(900)), row('/still/', ...three(read(3000))), row('/new/', ...three(read(5000, 0, 0, 'h1'))), row('/blocked/', ...three(read(700, 700)))]
  const { worse, better } = compareSweeps(before, now)
  assert('sweep: worse is a confirmed rise past the noise, over the limit', same(worse.map(c => `${c.route} ${c.metric}`), ['/blocked/ tbt', '/up/ lcp']), worse.map(c => c.route).join(' '))
  assert('sweep: a page back under the limit is named', same(better.map(c => c.route), ['/fixed/']))

  // the report
  const sweep = (rows: SweepRow[], at: string, missed: string[] = []): Sweep => ({ base: BASE, at, rows, missed })
  const md = renderSweep(sweep([...now, row('/dead/')], '2026-12-23T00:00:00.000Z', ['/late/']), sweep(before, '2026-12-16T00:00:00.000Z'))
  assert('sweep: the report ranks with links, names what got worse, and the pages with no number', [
    '| 1 | [/new/](https://example.com/new/) | **5.00 s** |', 'Compared with 2026-12-16. The middle page: LCP 1.40 s → 1.70 s', '- [/up/](https://example.com/up/) LCP 1.40 s → 2.00 s',
    '### Not reached: 1', '### No result: 1', '8 of 10 sitemap pages measured'].every(s => md.includes(s)), md)
  const first = renderSweep(sweep([row('/a/', fine)], '2026-12-16T00:00:00.000Z'))
  assert('sweep: a first sweep with nothing slow says so', first.includes('**0 over a limit**') && first.includes('No earlier sweep') && !first.includes('| # |'))
  const many = renderSweep(sweep(Array.from({ length: 300 }, (_, i) => row(`/widget/p${i}/`, ...three(read(4000 + i, 400, 0, 'main > '.repeat(40))))), '2026-12-23T00:00:00.000Z'), sweep(Array.from({ length: 300 }, (_, i) => row(`/widget/p${i}/`, read(700))), '2026-12-16T00:00:00.000Z'))
  assert('sweep: with every page slow the report still fits a GitHub issue', many.length < 60_000 && many.includes('and 260 more'), `${many.length} characters`)

  // a sweep of a build on the runner (#794), compared with one of the live site
  const LOCAL = 'http://localhost:4319/'
  const built = renderSweep({ base: LOCAL, at: '2026-12-23T00:00:00.000Z', of: 'main at 4d1679f1', rows: [row('/slow/', ...three(read(900, 700)))], missed: [] }, sweep([row('/slow/', read(900, 100))], '2026-12-16T00:00:00.000Z'))
  assert('sweep: a build on the runner names its commit and its paths, and says LCP does not compare with a live sweep', [
    '## Sweep of a build of main at 4d1679f1, served on the runner', '| 1 | `/slow/` |', 'That sweep measured the live site, so LCP doesn\'t compare.', '- `/slow/` TBT 100 ms → 700 ms'].every(x => built.includes(x)) && !built.includes('localhost'), built)
  assert('sweep: the closer look runs Lighthouse on a build, never on the live site', built.includes('-f lighthouse=build ') && !/lighthouse=(live|both)/.test(built + md))
  const again = renderSweep({ base: LOCAL, at: '2026-12-30T00:00:00.000Z', rows: [row('/a/', fine)], missed: [] }, { base: LOCAL, at: '2026-12-23T00:00:00.000Z', rows: [row('/a/', fine)], missed: [] })
  assert('sweep: two sweeps of builds compare without that note', again.includes('Compared with 2026-12-23.') && !again.includes('doesn\'t compare'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { assert, done } = checker()
  await lighthouseSweepChecks(assert)
  done('Live sweep checks passed')
}
