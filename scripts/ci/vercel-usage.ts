/**
 * The CDN budget alarm (docs/DEPLOY.md, CDN budget): reads the Vercel team's CDN requests for the last 30 days from
 * `GET /v2/usage?type=requests` (one row per day) and says how much of the free 1,000,000 they are. Its total
 * matches the dashboard's usage page. Vercel doesn't document it: the documented one, `/v1/billing/charges`, answers
 * 404 `costs_not_found` for a free team (2026-12-27). If Vercel changes it, this run fails and says so. It talks to
 * api.vercel.com only, never to the site, so it costs no CDN request. Run daily by .github/workflows/cdn-usage.yml.
 *
 *   VERCEL_TOKEN=… VERCEL_ORG_ID=team_… pnpm exec tsx scripts/ci/vercel-usage.ts [--out <dir>]
 *
 * Writes `level=ok|warn|alarm|unavailable`, `requests=` and `share=` to $GITHUB_OUTPUT, the issue body to
 * `<out>/body.md` and the same text to the run summary. `warn` is 50 % of the budget, `alarm` 80 %. `unavailable`
 * (the API refused or gave no request rows) says why and exits 1, so a broken alarm is never silent.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CDN_CAP, guardedFetch } from '../lib/production'

export const WARN = 0.5, ALARM = 0.8
const DAY = 86_400_000

export interface UsageDay { date?: string; request_hit_count?: number | null; request_miss_count?: number | null }
export interface Usage { requests: number; share: number; level: 'ok' | 'warn' | 'alarm'; days: number; busiest: string }

/** CDN requests in the reply's daily rows: the ones the cache answered plus the ones it didn't. */
export function summarize(reply: { data?: UsageDay[] }, cap = CDN_CAP): Usage {
  const days = (reply.data ?? [])
    .filter(d => typeof d.request_hit_count === 'number' && typeof d.request_miss_count === 'number')
    .map(d => ({ date: d.date?.slice(0, 10) ?? '?', n: d.request_hit_count! + d.request_miss_count! }))
  const requests = days.reduce((s, d) => s + d.n, 0), share = requests / cap
  return {
    requests, share, level: share >= ALARM ? 'alarm' : share >= WARN ? 'warn' : 'ok', days: days.length,
    busiest: [...days].sort((a, b) => b.n - a.n).slice(0, 3).map(d => `${d.date} (${d.n.toLocaleString('en')})`).join(', '),
  }
}

const pct = (x: number) => `${(x * 100).toFixed(1)} %`

export function issueBody(u: Usage, from: Date, to: Date, run: string): string {
  return [
    '<!-- cdn-usage -->',
    `The Vercel team used **${u.requests.toLocaleString('en')} CDN requests** from ${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}: **${pct(u.share)}** of the free ${CDN_CAP.toLocaleString('en')}. Over the cap, every project on the team pauses.`,
    '',
    `The daily check opens or updates this issue at ${pct(WARN)} and fails its run at ${pct(ALARM)}. Last run: ${run}`,
    '',
    'What to do: stop any job that loads the production site (docs/DEPLOY.md, CDN budget), and look at the usage page on Vercel for which project and path the requests went to.',
    '',
    `Rows read: ${u.days} day(s). Busiest: ${u.busiest}. A day leaves the count 30 days later.`,
  ].join('\n')
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/ci/vercel-usage.ts')) {
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '.snapshots/cdn-usage'
  mkdirSync(out, { recursive: true })
  const put = (k: string, v: string | number) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`) }
  const summary = (md: string) => { console.log(md); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n') }
  const unavailable = (why: string): never => { put('level', 'unavailable'); summary(`**CDN usage unavailable:** ${why}`); process.exit(1) }
  const token = process.env.VERCEL_TOKEN, team = process.env.VERCEL_ORG_ID
  if (!token || !team) unavailable('VERCEL_TOKEN or VERCEL_ORG_ID is not set')
  const to = new Date(Math.ceil(Date.now() / DAY) * DAY), from = new Date(to.getTime() - 30 * DAY)
  const url = `https://api.vercel.com/v2/usage?type=requests&teamId=${encodeURIComponent(team!)}&from=${from.toISOString()}&to=${to.toISOString()}`
  const res = await guardedFetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) }).catch((e: Error) => unavailable(`the request failed: ${e.message}`))
  const text = await res.text()
  if (!res.ok) unavailable(`GET /v2/usage answered ${res.status}: ${text.replace(/\s+/g, ' ').slice(0, 300)}`)
  const u: Usage = (() => { try { return summarize(JSON.parse(text)) } catch (e) { return unavailable(`the reply can't be read: ${(e as Error).message}`) } })()
  if (!u.days) unavailable('the reply has no daily request counts. Vercel may have changed /v2/usage, which it does not document.')
  const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : 'local'
  const body = issueBody(u, from, to, run)
  writeFileSync(join(out, 'body.md'), body + '\n')
  put('level', u.level); put('requests', u.requests); put('share', u.share.toFixed(4))
  summary(body)
}
