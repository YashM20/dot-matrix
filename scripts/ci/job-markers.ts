/**
 * Every gated CI job's pass marker in one go (#787), so a job whose inputs already passed never asks for a runner.
 * scripts/ci/job-key.ts makes the keys; this asks the Actions cache API which of them exist. Plain `node` runs it,
 * through .github/actions/job-markers, with the Node the setup action picks.
 *
 *   node scripts/ci/job-markers.ts --skip     `force=false` on a PR without the `no-skip` label; then
 *                                             `hits=,static,verify,…,` names the jobs ci.yml skips. The verify parts
 *                                             are one job here, so all three markers must exist. One found marker
 *                                             is left out of `hits` and re-run (`audit=,build,`, `verify-parts=[2]`
 *                                             for a verify part), to prove the skip (scripts/ci/verify-hits.ts, #825).
 *   node scripts/ci/job-markers.ts --record   on a push to main that skips because its PR passed the same tree (#562):
 *                                             `<id>=<key>` for each marker the PR's runs saved and main lacks. A full
 *                                             run on main would have saved the same keys, and other PRs read only main's.
 *
 * It reads markers the way the cache action would: a PR's own, its base branch's and main's, never another PR's. When
 * a key or a lookup fails it names nothing. The jobs then start, and each looks up its own marker (job-pass).
 */
import { appendFileSync } from 'node:fs'
import { currentSetting, hashInputs, JOB_IDS, jobOf, JOBS, trackedEntries, type JobId } from './job-key.ts'
import { audit } from './verify-hits.ts'

/** Build env only ci.yml's build job sets: in its key and no other (job-key-check.ts holds this to ci.yml). */
export const BUILD_ENV = ['SITE_URL']

/** Every job's key on this checkout, or why there is none. */
export function allKeys(): Map<JobId, string> | string {
  const entries = trackedEntries()
  if (typeof entries === 'string') return entries
  const s = currentSetting()
  return new Map(JOB_IDS.map(id => {
    const env = id === 'build' ? s.env : s.env.filter(([name]) => !BUILD_ENV.includes(name))
    return [id, `pass-${id}-${hashInputs(id, { ...s, env }, entries).hash}`]
  }))
}

/** The jobs a PR can skip: every one of the job's keys is in `have`. */
export const skippable = (keys: Map<JobId, string>, have: Set<string>) =>
  JOBS.filter(job => { const ids = JOB_IDS.filter(id => jobOf(id) === job); return ids.length > 0 && ids.every(id => have.has(keys.get(id) ?? '')) })

/** The markers to copy to main: saved by the merged PR's runs, not on main yet. */
export const missing = (keys: Map<JobId, string>, main: Set<string>, pr: Set<string>) => [...keys].filter(([, key]) => !main.has(key) && pr.has(key))

const env = (name: string) => process.env[name] ?? ''
async function api<T>(path: string): Promise<T> {
  const r = await fetch(`${env('GITHUB_API_URL')}/repos/${env('GITHUB_REPOSITORY')}/${path}`, {
    headers: { authorization: `Bearer ${env('GH_TOKEN')}`, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`${path.split('?')[0]}: HTTP ${r.status}`)
  return await r.json() as T
}
/** The marker keys a ref's runs saved, newest 100 (about 12 full runs). An older one is found by the job itself. */
async function saved(ref: string): Promise<Set<string>> {
  const { actions_caches: list } = await api<{ actions_caches: { key: string; ref: string }[] }>(`actions/caches?key=pass-&ref=${encodeURIComponent(ref)}&per_page=100&sort=created_at&direction=desc`)
  return new Set(list.filter(c => c.ref === ref).map(c => c.key))
}
const MAIN = 'refs/heads/main'
const out = (line: string) => appendFileSync(env('GITHUB_OUTPUT'), `${line}\n`)
const say = (text: string) => { console.log(text); appendFileSync(env('GITHUB_STEP_SUMMARY'), `${text}\n`) }

async function skip() {
  const force = (why: string) => {
    out(`force=${why !== ''}`)
    out(`force-reason=${why}`)
    if (why) say(`### Pass markers\n\nEvery job runs: ${why}.`)
  }
  if (env('GITHUB_EVENT_NAME') !== 'pull_request') return force(`a ${env('GITHUB_EVENT_NAME')} run runs every job`)
  // the labels and the lookups at once: each takes about a second on a runner
  const refs = [...new Set([env('GITHUB_REF'), `refs/heads/${env('GITHUB_BASE_REF') || 'main'}`, MAIN])]
  const lookups = Promise.all(refs.map(saved))
  lookups.catch(() => {}) // read below, after the labels; until then a failure must not end the process
  const labels = await api<{ labels: { name: string }[] }>(`pulls/${env('PR')}`).then(p => p.labels.map(l => l.name), () => undefined)
  force(!labels ? 'the PR\'s labels couldn\'t be read' : labels.includes('no-skip') ? 'the PR has the no-skip label' : '')
  if (!labels || labels.includes('no-skip')) return
  const keys = allKeys()
  if (typeof keys === 'string') return say(`### Pass markers\n\nNo keys (${keys}), so every job starts.`)
  const found = await lookups, where = new Map<string, string>()
  refs.forEach((ref, i) => found[i].forEach(key => { if (!where.has(key)) where.set(key, ref) }))
  const { skip: hits, audit: ids, parts } = audit(skippable(keys, new Set(where.keys())), Number(env('GITHUB_RUN_NUMBER')))
  out(`hits=,${hits.join(',')},`)
  out(`audit=,${ids.join(',')},`)
  out(`verify-parts=${JSON.stringify(parts)}`)
  const state = (id: JobId) => ids.includes(id) ? '🔍 re-runs to prove the skip' : hits.includes(jobOf(id)) ? '⏭ skipped' : ids.some(a => jobOf(a) === jobOf(id)) ? '⏭ skipped, no runner' : '▶ starts'
  say(['### Pass markers', '', 'A skipped job passed every step before on the same inputs (docs/DEPLOY.md › CI). To run it anyway, add the `no-skip` label and re-run all jobs. Each run re-runs one found marker anyway, to prove the skip (verify hits, #825).', '', '| Marker | Job | Saved by |', '|---|---|---|',
    ...[...keys].map(([id, key]) => `| \`${key}\` | ${state(id)} | ${where.get(key) ?? 'not found'} |`)].join('\n'))
}

async function record() {
  const keys = allKeys(), sha = env('GITHUB_SHA'), repo = env('GITHUB_REPOSITORY')
  if (typeof keys === 'string') return say(`### Pass markers\n\nNo keys (${keys}), so none are recorded.`)
  const pulls = await api<{ number: number; merge_commit_sha: string; head: { repo: { full_name: string } | null } }[]>(`commits/${sha}/pulls`)
  const pr = pulls.find(p => p.merge_commit_sha === sha && p.head.repo?.full_name === repo)
  if (!pr) return say('### Pass markers\n\nNo merged PR found for this commit, so none are recorded.')
  const [main, own] = await Promise.all([saved(env('GITHUB_REF')), saved(`refs/pull/${pr.number}/merge`)])
  const todo = missing(keys, main, own)
  for (const [id, key] of todo) out(`${id}=${key}`)
  say(['### Pass markers', '', `This push skipped because #${pr.number} passed the same tree.`, '', '| Marker | |', '|---|---|',
    ...[...keys].map(([id, key]) => `| \`${key}\` | ${main.has(key) ? 'already on main' : todo.some(([t]) => t === id) ? `recorded from #${pr.number}` : 'not found, left out'} |`)].join('\n'))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/ci/job-markers.ts')) {
  const run = { '--skip': skip, '--record': record }[process.argv[2] ?? '']
  if (!run) { console.error('usage: job-markers.ts --skip|--record'); process.exit(2) }
  console.log(`Node ${process.version}`)
  await run()
}
