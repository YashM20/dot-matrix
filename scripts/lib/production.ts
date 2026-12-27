/**
 * The one door from a script to the production site, and to anything else the Vercel team serves (docs/DEPLOY.md,
 * CDN budget). The free team has 1,000,000 CDN requests per 30 days, and going over pauses every project on it. On
 * 2026-12-22 it reached 779K, almost all from our own CI loading production. So no script loads these hosts unless a
 * person asks, and then only a few pages:
 *
 *  - `planLoads(url, n)` before a run: a run that would load the team's hosts more than it may fails before its first load;
 *  - `guardLoad(url)` before each page load, Lighthouse audit or fetch of a URL the script was given. A local URL
 *    passes. A team URL needs `DOT480_PRODUCTION_LOADS=<n>` (1 to MAX_LOADS) and uses one of those n; with none left,
 *    or without the variable, it throws `ProductionRefused`;
 *  - `guardedFetch(url, init)` is `fetch` behind `guardLoad`: every Node fetch in scripts/ that isn't to a local
 *    server or the GitHub API goes through it;
 *  - `chromeHostRules()` is the `--host-resolver-rules` switch scripts/lib/chrome.ts gives every Chrome it starts,
 *    so the team's hosts don't resolve and a page a probe opens can't reach them either. With the variable set, the
 *    production host resolves (its loads are counted where scripts/lib/cdp.ts navigates).
 *
 * A Lighthouse audit or a probe's page load is about REQUESTS_PER_LOAD CDN requests (a sweep of 361 pages made about
 * 50K), so MAX_LOADS is at most about 4K requests a run. scripts/verify/production-loads.ts checks that every workflow
 * and script goes through here.
 */

export const PRODUCTION_HOST = 'matrix.reactopia.me'
export const PRODUCTION_ORIGIN = `https://${PRODUCTION_HOST}`
/** The variable a person (or a manual dispatch) sets to approve that many loads of the team's hosts. */
export const LOADS_ENV = 'DOT480_PRODUCTION_LOADS'
/** The most loads one process may ever make on the team's hosts, whatever `LOADS_ENV` says. */
export const MAX_LOADS = 20
/** CDN requests one page load or Lighthouse audit costs, rounded up from the 2026-12-16 sweeps. */
export const REQUESTS_PER_LOAD = 200
/** The Vercel team's free CDN requests per 30 days; over it, every project on the team pauses. */
export const CDN_CAP = 1_000_000

/** Hosts the Vercel team serves: the site, the other reactopia.me sites, and any deployment URL. */
const TEAM: RegExp[] = [/^(.+\.)?reactopia\.me$/i, /\.vercel\.app$/i]

export class ProductionRefused extends Error {
  constructor(message: string) { super(message); this.name = 'ProductionRefused' }
}

/** Whether `url` is served by the Vercel team (and so spends its CDN budget). A relative or bad URL is not. */
export function isTeamHost(url: string | URL): boolean {
  let host: string
  try { host = new URL(url).hostname } catch { return false }
  return TEAM.some(r => r.test(host))
}

/** The loads approved for this process: `LOADS_ENV` when it is a whole number from 1 to MAX_LOADS, else 0. */
export function approvedLoads(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[LOADS_ENV]?.trim() ?? ''
  const n = /^\d+$/.test(raw) ? Number(raw) : 0
  return n >= 1 && n <= MAX_LOADS ? n : 0
}

let used = 0
/** Team-host loads this process has made. */
export const loadsUsed = () => used

const why = (url: string | URL, n: number) =>
  `${String(url)} is served by the Vercel team, whose free CDN budget is ${CDN_CAP.toLocaleString('en')} requests per 30 days ` +
  `(over it, every project on the team pauses). ${n} load(s) would be about ${(n * REQUESTS_PER_LOAD).toLocaleString('en')} requests. ` +
  `Measure a local build instead, or set ${LOADS_ENV}=<1 to ${MAX_LOADS}> to approve that many loads (docs/DEPLOY.md, CDN budget).`

/** Throws unless a run of `n` loads of `url` fits what is approved and not yet used. A local `url` always fits. */
export function planLoads(url: string | URL, n: number): void {
  if (!isTeamHost(url)) return
  const ok = approvedLoads()
  if (!ok) throw new ProductionRefused(`refused: ${why(url, n)}`)
  if (n > ok - used) throw new ProductionRefused(`refused: ${n} load(s) planned but ${ok - used} of ${LOADS_ENV}=${ok} left. ${why(url, n)}`)
}

/** Counts one load of `url` against the approved ones; throws when none is left. A local `url` always passes. */
export function guardLoad(url: string | URL): void {
  if (!isTeamHost(url)) return
  planLoads(url, 1)
  used++
}

/** `fetch` behind `guardLoad`. */
export function guardedFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  guardLoad(input instanceof Request ? input.url : input)
  return fetch(input, init)
}

/** Chrome's `--host-resolver-rules` value: the team's hosts don't resolve. With loads approved, the production host does. */
export function chromeHostRules(env: NodeJS.ProcessEnv = process.env): string {
  const hosts = ['reactopia.me', '*.reactopia.me', '*.vercel.app']
  const rules = hosts.map(h => `MAP ${h} ~NOTFOUND`)
  return (approvedLoads(env) ? [`EXCLUDE ${PRODUCTION_HOST}`, ...rules] : rules).join(', ')
}
