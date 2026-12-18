/**
 * Verify hits (#825): proves the pass marker skips are honest by behaviour. On each PR run that would skip jobs on their
 * markers (scripts/ci/job-markers.ts), one of those markers is picked and its job runs anyway. If the key misses a file
 * the job reads, a change to that file still finds the marker, and this re-run fails where the marker said pass.
 *
 * The pick goes by marker id (a verify part is one runner, so one part is audited, not all three) and by run number:
 * the start point moves one id each run, so over 8 runs that skip everything each id is audited once. A re-run of the
 * same run picks the same id. Only ids whose marker was found are candidates.
 *
 * Timing checks (the frame budget, verify's `timing: true` groups) may reuse a pass from another runner: the code is
 * the same, and runner speed is not something a PR changes. They stay candidates for this pick like any job, and the
 * nightly run on main never skips them.
 *
 *   node scripts/ci/verify-hits.ts --failed <id> <key> <audited>   the error line for a job that found its marker and
 *                                                                  failed (.github/actions/job-pass prints it on failure)
 *   tsx scripts/ci/job-key-check.ts                                checks the pick and the message (CI: the prose job)
 */
import { JOB_IDS, jobOf, type JobId } from './job-key.ts'

/** Markers re-run per PR run: each costs one runner for one job's time. */
export const AUDITS = 1

/** The ids to re-run on run `run`: the first `n` candidates from a start point that moves one id per run. */
export function pick(candidates: readonly string[], run: number, n = AUDITS): JobId[] {
  const len = JOB_IDS.length, start = ((Math.trunc(run) % len) + len) % len || 0
  return [...JOB_IDS.slice(start), ...JOB_IDS.slice(0, start)].filter(id => candidates.includes(id)).slice(0, n)
}

/** What preflight hands on: the jobs to skip (the audited ones start), and the verify parts to start. */
export function audit(hits: readonly string[], run: number): { skip: string[]; audit: JobId[]; parts: number[] } {
  const ids = pick(JOB_IDS.filter(id => hits.includes(jobOf(id))), run)
  const skip = hits.filter(job => !ids.some(id => jobOf(id) === job))
  const verify = ids.filter(id => jobOf(id) === 'verify').map(id => Number(id.slice('verify-'.length)))
  return { skip, audit: ids, parts: verify.length ? verify : [1, 2, 3] }
}

/** Jobs with wall-clock checks: a slow runner can fail them on honest inputs. */
const TIMED: readonly string[] = ['frames', 'verify']

/** The error line for a job that found its marker and failed anyway. */
export function failedLine(id: string, key: string, audited: boolean): string {
  const job = (JOB_IDS as readonly string[]).includes(id) ? jobOf(id as JobId) : id
  const timed = TIMED.includes(job) ? ` If the failing check is a timing one (the frame budget, a verify group with \`timing: true\`), a slow runner can fail it too: re-run the job to tell.` : ''
  return audited
    ? `verify hits: ${id} failed on its audit re-run, but its marker ${key} says these inputs passed, so a PR run would have skipped it. A check is flaky or scripts/ci/job-key.ts misses an input ${job} reads.${timed}`
    : `${id}: these inputs passed before (${key}) and failed now. A check is flaky or scripts/ci/job-key.ts misses an input ${job} reads.${timed}`
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/ci/verify-hits.ts')) {
  const [flag, id, key, audited] = process.argv.slice(2)
  if (flag !== '--failed' || !id || !key) { console.error('usage: verify-hits.ts --failed <id> <key> <true|false>'); process.exit(2) }
  console.log(failedLine(id, key, audited === 'true'))
}
