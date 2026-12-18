/**
 * Runs the `check + build` gate's own shell (ci.yml, the "Every job passed" step) against made-up answers from the jobs
 * API (#787). The gate lets a PR merge, and it counts a skipped job as passed when preflight found its marker, so each
 * way that could go wrong has a case here: a skip nobody vouched for, a failed or missing job, preflight failing, a
 * claim from a step that didn't succeed, a marker skip on main. `gh` is a stub that prints one answer per call (then
 * repeats the last), and `sleep` only moves the clock.
 *
 *   tsx scripts/ci/gate-check.ts    (CI: the static job; needs bash and jq)
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { checker } from '../lib/check'

const { assert, done } = checker('gate')
const ci = readFileSync('.github/workflows/ci.yml', 'utf8').replace(/\r/g, '')
const step = ci.slice(ci.indexOf('\n  gate:\n')).split(/^(?= {6}- )/m).find(s => s.startsWith('      - name: Every job passed\n')) ?? ''
const script = step.slice(step.indexOf('        run: |\n') + 15).split('\n').map(l => l.slice(10)).join('\n')
const env = Object.fromEntries([...step.matchAll(/^ {10}(PREFLIGHT|REQUIRED): (.+)$/gm)].map(m => [m[1], m[2]]))

interface Job { name: string; status: string; conclusion: string | null; started_at: string; steps: { name: string; conclusion: string }[] }
const job = (name: string, conclusion: string | null = 'success', steps: string[] = [], stepResult = 'success'): Job =>
  ({ name, status: conclusion ? 'completed' : 'in_progress', conclusion, started_at: '2026-01-01T00:00:00Z', steps: steps.map(n => ({ name: n, conclusion: stepResult })) })
const NAMES = ['prose checks', 'typecheck + lint', 'verify (1/3)', 'verify (2/3)', 'verify (3/3)', 'card state', 'frame budget', 'build + site checks', 'mcp + react doctor']
const pre = (...steps: string[]) => job('check tree', 'success', steps)
/** Every gated job green, but for the ones named in `over` (null: still running, undefined: not listed). */
const rest = (over: Record<string, string | null | undefined> = {}) => NAMES.filter(n => !(n in over) || over[n] !== undefined).map(n => job(n, n in over ? over[n] : 'success'))
const skipped = Object.fromEntries(NAMES.slice(1).map(n => [n, 'skipped']))
const ALL = 'Passed before: ,static,verify,card-state,frames,build,mcp,', TREE = 'The whole tree passed before'

const dir = mkdtempSync(join(tmpdir(), 'gate-')), slash = (p: string) => p.replace(/\\/g, '/')
writeFileSync(join(dir, 'gh'), '#!/bin/bash\nn=$(cat "$SIM/n"); echo $((n + 1)) > "$SIM/n"\nwhile [ ! -f "$SIM/$n.json" ]; do n=$((n - 1)); done\n[ -s "$SIM/$n.json" ] && cat "$SIM/$n.json"\n')
chmodSync(join(dir, 'gh'), 0o755)
writeFileSync(join(dir, 'gate.sh'), `timeout() { shift; "$@"; }\nsleep() { SECONDS=$((SECONDS + $1)); }\n${script}`)

/** The gate's answer to a run of API replies; an empty reply is a failed request. */
function gate(event: string, ...replies: (Job[] | 'fails')[]) {
  const sim = mkdtempSync(join(dir, 'case-'))
  replies.forEach((r, i) => writeFileSync(join(sim, `${i}.json`), r === 'fails' ? '' : JSON.stringify({ jobs: r })))
  writeFileSync(join(sim, 'n'), '0'); writeFileSync(join(sim, 'out'), '')
  const r = spawnSync('bash', ['-e', slash(join(dir, 'gate.sh'))], { encoding: 'utf8', timeout: 120_000, env: {
    ...process.env, ...env, PATH: [dir, process.env.PATH].join(delimiter), SIM: slash(sim), GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: slash(join(sim, 'out')), GITHUB_STEP_SUMMARY: slash(join(sim, 'sum')) } })
  return { ok: r.status === 0, red: r.status === 1 && /^✗/m.test(r.stdout), log: `exit ${r.status}: ${(r.stdout + r.stderr).trim().split('\n').slice(-3).join(' / ')}` }
}
const passes = (what: string, event: string, ...replies: (Job[] | 'fails')[]) => { const g = gate(event, ...replies); assert(`passes: ${what}`, g.ok, g.log) }
const fails = (what: string, event: string, ...replies: (Job[] | 'fails')[]) => { const g = gate(event, ...replies); assert(`fails: ${what}`, g.red, g.log) }
const PR = 'pull_request'

assert('the gate step and its env were read from ci.yml', script.length > 500 && !!env.PREFLIGHT && !!env.REQUIRED)
passes('every job passed', PR, [pre(), ...rest()])
passes('jobs start after preflight and finish in turn', PR, [job('check tree', null)], [pre()], [pre(), ...rest({ 'frame budget': null })], [pre(), ...rest()])
passes('every job skipped on its marker, prose still running at first', PR, [pre(ALL), ...rest({ ...skipped, 'prose checks': null })], [pre(ALL), ...rest(skipped)])
passes('some jobs skipped on their markers, verify ran', PR, [pre('Passed before: ,static,frames,'), ...rest({ 'typecheck + lint': 'skipped', 'frame budget': 'skipped' })])
// verify hits (#825): one verify part re-runs despite its marker, the matrix holds only that part, the rest skip
const lone = { ...skipped, 'verify (1/3)': undefined, 'verify (2/3)': 'success', 'verify (3/3)': undefined }
passes('verify hits: one verify part re-ran on its own, the other jobs skipped on their markers', PR, [pre('Passed before: ,static,card-state,frames,build,mcp,'), ...rest(lone)])
fails('verify hits: the one verify part re-run failed', PR, [pre('Passed before: ,static,card-state,frames,build,mcp,'), ...rest({ ...lone, 'verify (2/3)': 'failure' })])
fails('verify hits: the audited job failed while the others skipped', PR, [pre('Passed before: ,static,verify,card-state,frames,mcp,'), ...rest({ ...skipped, 'build + site checks': 'failure' })])
passes('a failed API read in between', PR, 'fails', [job('check tree', null)], 'fails', [pre()], 'fails', [pre(), ...rest()])
passes('main: the PR passed the same tree', 'push', [pre(TREE), ...rest(skipped)])
passes('main, the nightly run and a dispatch with every job green', 'schedule', [pre(), ...rest()])

for (const n of NAMES) fails(`${n} failed`, PR, [pre(), ...rest({ [n]: 'failure' })])
fails('a job was cancelled', PR, [pre(), ...rest({ 'card state': 'cancelled' })])
fails('a job was skipped and preflight named no marker', PR, [pre(), ...rest({ 'frame budget': 'skipped' })])
fails('a job was skipped and preflight named others', PR, [pre('Passed before: ,static,build,'), ...rest({ 'typecheck + lint': 'skipped', 'frame budget': 'skipped' })])
fails('the step that names the markers did not succeed', PR, [job('check tree', 'success', [ALL], 'skipped'), ...rest(skipped)])
fails('prose failed on a docs-only PR', PR, [pre(ALL), ...rest({ ...skipped, 'prose checks': 'failure' })])
fails('a marker claim on main', 'push', [pre(ALL), ...rest(skipped)])
fails('a whole-tree claim on a PR', PR, [pre(TREE), ...rest(skipped)])
fails('a job never shows up', PR, [pre(), ...rest({ 'mcp + react doctor': undefined })])
fails('no verify part shows up', PR, [pre(), ...rest({ 'verify (1/3)': undefined, 'verify (2/3)': undefined, 'verify (3/3)': undefined })])
for (const c of ['failure', 'cancelled', 'skipped']) fails(`preflight: ${c}`, PR, [job('check tree', c, [ALL]), ...rest(skipped)])
fails('preflight never shows up', PR, rest())

rmSync(dir, { recursive: true, force: true })
done('gate: every case holds')
