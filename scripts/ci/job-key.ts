/**
 * The pass marker key for one gated CI job (#559). A job that passed every step saves an empty cache entry under
 * `pass-<job>-<hash>`; a PR job that finds its key already saved skips its steps and still reports success to the
 * gate (.github/actions/job-pass). The risk is a skip that should have run, so the hash takes every tracked file
 * (its git blob id) except the DENY paths below, plus the job id, Node and the platform, and the build env
 * (SITE_URL, every VITE_*, as the dist key does). The lockfiles, package.json, ci.yml, the setup action and every
 * script a job runs are tracked files outside DENY, so they are in every key. DENY holds prose only: no job reads it,
 * which scripts/ci/job-key-check.ts proves from each job's import graph, and the prose checks run on every push. A
 * prose file only some jobs read is in those jobs' keys alone (a `keep` with `jobs`, #787), and the same check fails
 * when a job outside that list reads it.
 *
 *   node scripts/ci/job-key.ts --job <id>          prints key=, cacheable=, files= and reason= (for $GITHUB_OUTPUT)
 *   node scripts/ci/job-key.ts --job <id> --why    also lists on stderr what went into the key
 *   tsx scripts/ci/job-key-check.ts                proves the key from each job's imports (CI: the prose job)
 *
 * Plain `node` runs it (type stripping, no install needed), so the mcp job, which installs only mcp/, can run it too,
 * and so can scripts/ci/job-markers.ts, which works out every job's key before any of them starts.
 * When it can't vouch for the tree (an untracked or edited file outside DENY, a conflict, a submodule, a .env file,
 * git failing) it prints `cacheable=false`, and the job runs and saves nothing.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { envInKey, globRe } from './dist-key.ts'

/** One id per marker: each verify part passes on its own runner, so each has its own. */
export const JOB_IDS = ['static', 'verify-1', 'verify-2', 'verify-3', 'card-state', 'frames', 'build', 'mcp'] as const
export type JobId = (typeof JOB_IDS)[number]
/** The ci.yml job an id belongs to: the verify parts are one job. */
export const JOBS = ['static', 'verify', 'card-state', 'frames', 'build', 'mcp'] as const
export type Job = (typeof JOBS)[number]
export const jobOf = (id: JobId): Job => (id.startsWith('verify-') ? 'verify' : id as Job)

/** A path inside a DENY glob that is read: by every job, or only by `jobs`. */
export interface Keep { glob: string; jobs?: Job[] }
export interface Deny { glob: string; keep?: Keep[]; why: string }
/** Paths no gated job reads (`*` stays in a folder, `**` crosses folders), but for the `keep` ones. */
export const DENY: Deny[] = [
  { glob: 'changes/**', why: 'changelog fragments: only scripts/site/changes.ts reads them, which the prose job runs on every push' },
  { glob: 'docs/**', keep: [{ glob: 'docs/blog/**' }, { glob: 'docs/DEPLOY.md', jobs: ['verify'] }], why: 'project docs: the blog posts are site pages, and verify\'s flags group reads docs/DEPLOY.md; the rest only the prose checks read' },
  { glob: '*.md', keep: [{ glob: 'DESIGN.md', jobs: ['verify'] }], why: 'repo prose at the root: verify reads DESIGN.md\'s fps table (scripts/goldenkey.ts); the rest only the prose checks read' },
  { glob: '.github/**', keep: [{ glob: '.github/workflows/ci.yml' }, { glob: '.github/actions/setup/**' }, { glob: '.github/actions/job-pass/**' }, { glob: '.github/actions/job-markers/**' }, { glob: '.github/workflows/**', jobs: ['verify'] }], why: 'other workflows, templates and actions; the workflow, the setup action and the two marker actions stay in, and verify\'s production-loads group reads every workflow' },
]
/** Bump to drop every saved marker at once. */
const VERSION = 'job-key v2'

const DENY_RE = DENY.map(d => ({ ...d, re: globRe(d.glob), keepRe: (d.keep ?? []).map(k => ({ re: globRe(k.glob), jobs: k.jobs })) }))
const denied = new Map<string, Deny | undefined>()
/** The DENY entry that leaves `path` out of `job`'s key, if any; without a job, out of every key. */
export function deniedBy(path: string, job?: Job): Deny | undefined {
  const id = `${job ?? ''}\0${path}`
  if (!denied.has(id)) denied.set(id, DENY_RE.find(d => d.re.test(path) && !d.keepRe.some(k => k.re.test(path) && (!job || !k.jobs || k.jobs.includes(job)))))
  return denied.get(id)
}

export interface Entry { mode: string; blob: string; path: string }
export interface Setting { node: string; platform: string; env: [string, string][] }

/** The hash of one job's inputs: pure, so the check can change one input at a time. */
export function hashInputs(job: JobId, s: Setting, entries: Entry[]): { hash: string; files: number; dropped: number } {
  const h = createHash('sha256'), of = jobOf(job)
  h.update(`${VERSION}\0${job}\0${s.node}\0${s.platform}\0`)
  for (const [name, value] of [...s.env].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) h.update(`env ${name}=${value}\0`)
  const lines: string[] = []
  for (const e of entries) if (!deniedBy(e.path, of)) lines.push(`${e.mode} ${e.blob}\t${e.path}\0`)
  h.update(lines.join(''))
  const files = lines.length, dropped = entries.length - files
  return { hash: h.digest('hex').slice(0, 40), files, dropped }
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20 })

/** This checkout's tracked files, or why it can't vouch for them. */
export function trackedEntries(): Entry[] | string {
  const envFiles = readdirSync('.').filter(f => /^\.env/.test(f))
  if (envFiles.length) return `${envFiles.join(', ')} present (the build reads it)`
  const dirty = git('status', '--porcelain=v1', '-z', '--untracked-files=all').split('\0').filter(Boolean)
    .map(l => l.slice(3)).filter(p => p && !deniedBy(p))
  if (dirty.length) return `untracked or edited: ${dirty.slice(0, 5).join(', ')}${dirty.length > 5 ? ', …' : ''}`
  const out: Entry[] = []
  for (const line of git('ls-files', '-s', '-z').split('\0').filter(Boolean)) {
    const m = /^(\d{6}) ([0-9a-f]{40,64}) (\d)\t(.+)$/s.exec(line)
    if (!m) return `unreadable ls-files line: ${line.slice(0, 80)}`
    const [, mode, blob, stage, path] = m
    if (deniedBy(path)) continue
    if (stage !== '0') return `unmerged: ${path}`
    if (mode === '160000') return `submodule: ${path}`
    out.push({ mode, blob, path })
  }
  return out.length ? out : 'no tracked files'
}

export const currentSetting = (): Setting => ({
  node: process.version, platform: `${process.platform}-${process.arch}`,
  env: Object.keys(process.env).filter(envInKey).map(n => [n, process.env[n] ?? '']),
})

export function jobKey(job: JobId, why = false): { key: string; cacheable: boolean; files: number; reason: string } {
  try {
    const entries = trackedEntries()
    if (typeof entries === 'string') return { key: '', cacheable: false, files: 0, reason: entries }
    const s = currentSetting(), r = hashInputs(job, s, entries)
    if (why) console.error(`job key (${job}): ${r.files} files; Node ${s.node} ${s.platform}; env ${s.env.map(([n]) => n).sort().join(', ') || 'none'}`)
    return { key: `pass-${job}-${r.hash}`, cacheable: true, files: r.files, reason: `${r.files} tracked files hashed, prose left out` }
  } catch (e) {
    return { key: '', cacheable: false, files: 0, reason: `error: ${String((e as Error).message ?? e).split('\n')[0]}` }
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/ci/job-key.ts')) {
  const args = process.argv.slice(2), i = args.indexOf('--job'), job = args[i + 1]
  if (i < 0 || !(JOB_IDS as readonly string[]).includes(job)) {
    console.error(`usage: job-key.ts --job ${JOB_IDS.join('|')} [--why]`)
    process.exit(2)
  } else {
    const r = jobKey(job as JobId, args.includes('--why'))
    console.error(`${r.cacheable ? '✓' : '○'} pass marker (${job}): ${r.reason}`)
    console.log(`key=${r.key}`)
    console.log(`cacheable=${r.cacheable}`)
    console.log(`files=${r.files}`)
    console.log(`reason=${r.reason.replace(/\n/g, ' ')}`)
  }
}
