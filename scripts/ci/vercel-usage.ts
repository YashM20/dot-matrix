/**
 * The CDN budget alarm (docs/DEPLOY.md, CDN budget): reads the Vercel team's CDN requests for the last 30 days from
 * the REST API (`GET /v1/billing/charges`, daily FOCUS rows) and says how much of the free 1,000,000 they are. It
 * talks to api.vercel.com only, never to the site, so it costs no CDN request. Run daily by .github/workflows/cdn-usage.yml.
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

export interface Charge { ServiceName?: string; ChargeDescription?: string; ConsumedQuantity?: number | null; ConsumedUnit?: string | null; ChargePeriodStart?: string }
export interface Usage { requests: number; share: number; level: 'ok' | 'warn' | 'alarm'; days: number; services: string[] }

/** CDN requests in the rows: the request-counted delivery rows (Edge Requests, also named CDN Requests). */
export function summarize(jsonl: string, cap = CDN_CAP): Usage {
  const rows = jsonl.split('\n').map(l => l.trim()).filter(Boolean).map(l => JSON.parse(l) as Charge)
  const cdn = rows.filter(r => /\b(edge|cdn)\s+requests?\b/i.test(r.ServiceName ?? r.ChargeDescription ?? '') && /request/i.test(r.ConsumedUnit ?? ''))
  const requests = cdn.reduce((s, r) => s + (r.ConsumedQuantity ?? 0), 0), share = requests / cap
  return {
    requests, share, level: share >= ALARM ? 'alarm' : share >= WARN ? 'warn' : 'ok',
    days: new Set(cdn.map(r => r.ChargePeriodStart?.slice(0, 10))).size,
    services: [...new Set(rows.map(r => r.ServiceName ?? r.ChargeDescription ?? '?'))].sort(),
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
    `Rows read: ${u.days} day(s) of CDN requests. Services in the reply: ${u.services.join(', ') || 'none'}.`,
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
  const url = `https://api.vercel.com/v1/billing/charges?teamId=${encodeURIComponent(team!)}&from=${from.toISOString()}&to=${to.toISOString()}`
  const res = await guardedFetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) }).catch((e: Error) => unavailable(`the request failed: ${e.message}`))
  const text = await res.text()
  if (!res.ok) unavailable(`GET /v1/billing/charges answered ${res.status}: ${text.replace(/\s+/g, ' ').slice(0, 300)}`)
  const u: Usage = (() => { try { return summarize(text) } catch (e) { return unavailable(`the reply is not JSONL: ${(e as Error).message}`) } })()
  if (!u.days) unavailable(`the reply has no CDN request rows (services: ${u.services.join(', ') || 'none'}). The endpoint may give no usage on this plan.`)
  const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : 'local'
  const body = issueBody(u, from, to, run)
  writeFileSync(join(out, 'body.md'), body + '\n')
  put('level', u.level); put('requests', u.requests); put('share', u.share.toFixed(4))
  summary(body)
}
