/**
 * Proves the pass marker key (scripts/ci/job-key.ts, #559) is honest:
 * - a change to any tracked file outside DENY (an edit, a new file, a removal, a mode change) changes every job's
 *   key, and so do Node, the platform, the build env and the job id; a change to a DENY path changes none;
 * - the lockfiles, package.json, ci.yml, the setup and marker actions and every script a gated job runs are inputs;
 * - no gated job reads a path its own key leaves out: from each job's entry points it follows imports and the paths
 *   files name (scripts/lib/import-graph.ts) and fails when one lands in DENY, unless LITERAL_OK says why that name
 *   isn't a read; a script that lists the repo (git ls-files, git diff, readdir of the root) needs a reason in
 *   LISTS_OK. A prose file kept for some jobs only (DESIGN.md for verify, #787) fails for any other job that reads it,
 *   and a job on that list that no longer reads it fails too;
 * - the checks that do read prose (or list the repo) are in the prose job, which has no marker and runs on every push;
 * - ci.yml skips a job on its own marker only, the gate knows every job by that id, and the preflight job hashes the
 *   same build env as the build job (scripts/ci/job-markers.ts, #787);
 * - verify hits (#825, scripts/ci/verify-hits.ts): each run re-runs one found marker, the pick rotates by run number
 *   and never takes a marker that wasn't found, and a job that fails on it names itself and its key;
 * - no code or config file sits under DENY (the typecheck, oxlint and Vite pick those up by folder, not by import).
 *
 *   npx tsx scripts/ci/job-key-check.ts    (CI: the prose job, on every push)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { reach, type Reach } from '../lib/import-graph'
import { checker } from '../lib/check'
import { DENY, deniedBy, hashInputs, JOB_IDS, jobOf, JOBS, type Entry, type Job, type JobId, type Setting } from './job-key'
import { envInKey, globRe } from './dist-key'
import { BUILD_ENV, missing, skippable } from './job-markers'
import { audit as auditPick, AUDITS, failedLine, pick } from './verify-hits'

const { assert, done } = checker('job key')
const root = process.cwd()
const all: Entry[] = execFileSync('git', ['ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean)
  .map(l => /^(\d{6}) ([0-9a-f]+) \d\t(.+)$/s.exec(l)!).map(([, mode, blob, path]) => ({ mode, blob, path }))
const tracked = all.map(e => e.path)
/** The tracked files `job`'s key leaves out; without a job, the ones every key leaves out. */
const deniedFor = (job?: Job) => tracked.filter(p => deniedBy(p, job))
const deniedFiles = deniedFor()
const code = (glob: RegExp) => tracked.filter(f => glob.test(f) && /\.(?:[cm]?[jt]sx?)$/.test(f))

// ── what each job runs: the scripts its steps start (ci.yml) and what they import ────────────────────────────────
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
const ci = readFileSync('.github/workflows/ci.yml', 'utf8')
const parts = (name: string) => (pkg.scripts[name] ?? '').split('&&').map(s => s.trim()).filter(Boolean)
/** The quoted commands after `--script <name> --` on the line of ci.yml that runs that script with parallel.ts. */
const extras = (name: string) => {
  const line = ci.split('\n').find(l => l.includes(`parallel.ts --script ${name} --`)) ?? ''
  return [...line.slice(line.indexOf(' -- ')).matchAll(/"([^"]+)"/g)].map(m => m[1])
}
const STATIC = [...parts('check:code'), ...extras('check:code')]
const PROSE = [...parts('check:prose'), ...extras('check:prose')]
/** The script a command runs (`tsx scripts/x.ts --flag` → scripts/x.ts); tools map to what starts them. */
const scriptOf = (cmd: string): string[] => {
  const m = /\btsx\s+(\S+\.ts)\b/.exec(cmd)
  if (m) return [m[1]]
  if (cmd === 'pnpm typecheck') return [/\btsx\s+(\S+\.ts)/.exec(pkg.scripts.typecheck)![1]]
  return []
}
/** Tools that pick files by folder or glob, not by import: they need no prose, which the code-file check below holds. */
const TOOLS = new Set(['pnpm typecheck', 'oxlint'])

const siteChecks = [...ci.matchAll(/^\s+"tsx (scripts\/\S+\.ts)[^"]*"$/gm)].map(m => m[1])
const JOB_ENTRIES: Record<Job, string[]> = {
  verify: ['scripts/verify.ts'],
  'card-state': ['scripts/verify/card-state.ts'],
  frames: ['scripts/frame-gate.ts'],
  // the whole app (Vite takes the HTML pages' scripts, which the scanner doesn't read), the build's config and
  // scripts, and the site checks on the build
  build: ['vite.config.ts', 'scripts/ci/dist-key.ts', 'scripts/registry/generate.ts', ...siteChecks, ...code(/^src\//)],
  mcp: code(/^mcp\//),
  static: STATIC.flatMap(scriptOf),
}

/** A name the scanner reads as a DENY path that isn't a read of one, by `<file>: <path prefix>`, with the reason. */
const LITERAL_OK: Record<string, string> = {
  'src/site/routes.ts: docs/': '\'docs\' is a reserved URL segment, not a folder the site reads',
  'scripts/site/seo.ts: docs/': 'join(\'docs\', \'blog\', …): reads docs/blog/ only, which every key keeps',
  'scripts/site/seo-check.ts: docs/': 'join(\'docs\', \'blog\', …): reads docs/blog/ only, which every key keeps',
  'scripts/site/blog-meta.ts: README.md': 'skips docs/blog/README.md by name while it lists docs/blog/',
  'scripts/verify/dead-ends.ts: README.md': 'skips docs/blog/README.md by name while it lists docs/blog/',
  'scripts/verify/blog-prepared.ts: README.md': 'skips docs/blog/README.md by name while it lists docs/blog/',
  'scripts/verify/blog-posts.ts: README.md': 'skips docs/blog/README.md by name while it lists docs/blog/',
  'scripts/verify/select-check.ts: docs/HARNESS.md': 'a made-up changed path fed to the group selector, never read',
  'scripts/ci/dist-key.ts: docs/': 'its own DENY globs, the paths it leaves out of the dist key',
  'scripts/ci/dist-key.ts: changes/': 'its own DENY globs, the paths it leaves out of the dist key',
  'scripts/ci/dist-key.ts: .github/': 'its own DENY globs, the paths it leaves out of the dist key',
  'scripts/ci/dist-key.ts: .github/workflows/probes.yml': 'names the probes workflow, which the ci kind leaves out',
  'scripts/ci/job-key.ts: docs/': 'its own DENY globs, the paths it leaves out of every key',
  'scripts/ci/job-key.ts: changes/': 'its own DENY globs, the paths it leaves out of every key',
  'scripts/ci/job-key.ts: .github/': 'its own DENY globs, the paths it leaves out of every key',
}
/** Imports the scanner can't follow, by the file they are in, with why they can't reach a DENY path. */
const UNKNOWN_OK: Record<string, string> = {
  'scripts/site/browsers.ts': 'imports a browser package from node_modules, outside the repo',
  'mcp/test/http.ts': 'imports the bundle mcp/scripts/bundle-http.ts just wrote, built from mcp/src',
  'scripts/verify/board-load.ts': 'imports fresh copies of modules in src/widgets/boards (a query on the URL), none of them in DENY',
}
/** Files that list the repo, with why what they list can't change a gated job's result. */
const LISTS = /\bls-files\b|['"]diff['"]\s*,\s*['"]--name-only['"]|readdirSync\(\s*(?:['"]\.['"]|root)\s*\)/
const LISTS_OK: Record<string, string> = {
  'scripts/ci/job-key.ts': 'lists the tracked files to hash them and leaves DENY out',
  'scripts/ci/dist-key.ts': 'lists the tracked files to hash them and leaves its own DENY out, which holds every path in this one',
  'scripts/lib/import-graph.ts': 'reads the root\'s entry names to tell a repo path from a word, never their contents',
  'scripts/verify/select.ts': 'the PR\'s diff picks which verify groups run; a group\'s result never reads the list',
  'scripts/site/headers.ts': 'lists the root\'s .html pages, none of which is in DENY',
}

/** A file the scanner reads as run by another (a path in a comment or a message) that it never runs, with why. */
const EDGE_OK: Record<string, string> = {
  'scripts/ci/dist-key.ts -> *': 'imports nothing from the repo: the globs in its DENY list (`scripts/ci/**`, `scripts/**/*-browser.ts`) name folders it leaves out of the dist key',
}
/** `<file> -> *` drops every edge, so it holds only for a file with no relative import of its own. */
const importsNothing = (f: string) => !/\bfrom\s*['"]\.{1,2}\/|\bimport\(\s*['"]\.{1,2}\//.test(readFileSync(f, 'utf8'))
const edgeOk = (f: string, t: string) => !!EDGE_OK[`${f} -> ${t}`] || (!!EDGE_OK[`${f} -> *`] && importsNothing(f))

/** What a job's entries reach that its key leaves out, and what it can't follow. The scanner fills `memo` with each
 * file's direct imports; the walk then follows them itself so EDGE_OK can drop a name that isn't a run. */
function audit(job: Job, entries: string[], memo: Map<string, Reach>) {
  const left = deniedFor(job)
  const r = reach(root, entries.map(e => resolve(root, e)), memo)
  const seen = new Set<string>(), queue = entries.filter(e => tracked.includes(e))
  while (queue.length) {
    const f = queue.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    for (const t of memo.get(f)?.files ?? []) if (!edgeOk(f, t)) queue.push(t)
  }
  const reads: string[] = [], lists: string[] = [], unknown: string[] = []
  for (const f of seen) {
    const d = deniedBy(f, job)
    if (d) reads.push(`${f} (in ${d.glob})`)
    for (const p of memo.get(f)?.prefixes ?? []) {
      const hit = left.find(t => t.startsWith(p))
      if (hit && !LITERAL_OK[`${f}: ${p}`]) reads.push(`${f} names '${p}' (${hit} is in ${deniedBy(hit, job)!.glob})`)
    }
    for (const u of memo.get(f)?.unknown ?? []) if (!UNKNOWN_OK[f]) unknown.push(u)
    if (/\.(?:[cm]?[jt]sx?)$/.test(f) && LISTS.test(readFileSync(f, 'utf8')) && !LISTS_OK[f]) lists.push(f)
  }
  if (seen.size < entries.length) unknown.push(...r.unknown.filter(u => u.startsWith('entry ')))
  return { files: seen.size, seen, reads, lists, unknown }
}

const memo = new Map<string, Reach>()
const reached = new Map<Job, Set<string>>()
for (const job of JOBS) {
  const a = audit(job, JOB_ENTRIES[job], memo)
  reached.set(job, a.seen)
  assert(`${job}: its ${a.files} reachable files read no path its key leaves out`, !a.reads.length, a.reads.slice(0, 12).join('\n  '))
  assert(`${job}: no file it reaches lists the repo without a reason in LISTS_OK`, !a.lists.length, a.lists.join(', '))
  assert(`${job}: every import it can't follow has a reason in UNKNOWN_OK`, !a.unknown.length, a.unknown.slice(0, 5).join('\n  '))
}
// a prose file kept for some jobs: the audit above fails a job that reads it without being listed, this one a stale listing
for (const k of DENY.flatMap(d => d.keep ?? [])) {
  for (const job of k.jobs ?? []) assert(`${job} still reads ${k.glob}, which its key keeps`, [...reached.get(job)!].some(f => memo.get(f)?.prefixes.has(k.glob)))
}

// the static job is skipped whole on a hit, so a check that reads prose or lists the repo belongs to the prose job
const unread = STATIC.filter(cmd => !scriptOf(cmd).length && !TOOLS.has(cmd))
assert('static: every command in the job is a tsx script or a known tool', STATIC.length > 5 && !unread.length, unread.join(', '))
assert('`pnpm check:static` is check:code and check:prose', parts('check:static').join() === 'pnpm check:code,pnpm check:prose')

// ── ci.yml: who skips, who the gate waits for, and the env in the keys ──────────────────────────────────────────
const blocks = new Map(ci.slice(ci.indexOf('\njobs:\n')).split(/^(?= {2}[\w-]+:\n)/m).slice(1).map(b => [b.slice(2, b.indexOf(':')), b]))
const skips = (b: string) => [...b.matchAll(/contains\(needs\.preflight\.outputs\.hits, ',([\w-]+),'\)/g)].map(m => m[1]).join()
const wrong = [...blocks].filter(([id, b]) => skips(b) !== ((JOBS as readonly string[]).includes(id) ? id : '')).map(([id]) => id)
assert('ci.yml: each gated job skips on its own marker, and no other job does', JOBS.every(j => blocks.has(j)) && !wrong.length, wrong.join(', '))
const prose = blocks.get('prose') ?? ''
const proseStep = prose.split(/^(?= {6}- )/m).find(step => step.includes('parallel.ts --script check:prose')) ?? ''
assert('the prose job runs check:prose on every push: no marker, no condition, no wait for preflight',
  PROSE.length > 3 && proseStep !== '' && !/job-pass|needs:/.test(prose) && !/^ +(?:if|continue-on-error):/m.test(proseStep))
assert('the prose job runs this check, the probe map and the dist key check', ['job-key-check.ts', 'affected.ts --check', 'dist-key-check.ts'].every(c => extras('check:prose').includes(`tsx scripts/ci/${c}`)))
const nameOf = (id: string) => /^ {4}name: (.+)$/m.exec(blocks.get(id) ?? '')?.[1].replace(/\$\{\{.*$/, '*')
const required = (/REQUIRED: (.+)/.exec(ci)?.[1] ?? '').split('|'), listed = ['prose', ...JOBS].map(id => `${id}=${nameOf(id)}`)
assert('the gate waits for the prose job and every gated job, by id and name', required.join('|') === listed.join('|'), `REQUIRED is ${required.join('|')}, the jobs are ${listed.join('|')}`)
const gate = blocks.get('gate') ?? '', pre = blocks.get('preflight') ?? ''
assert('the gate reads the preflight job\'s two skip steps by the names they have, and only a PR skips on a marker',
  pre.includes("- name: 'Passed before: ${{ steps.markers.outputs.hits }}'") && pre.includes('- name: The whole tree passed before\n') && gate.includes(`PREFLIGHT: ${nameOf('preflight')}\n`)
  && gate.includes("[ \"$GITHUB_EVENT_NAME\" = pull_request ] && hits=$(sed -n 's/^Passed before: //p'") && gate.includes("[ \"$GITHUB_EVENT_NAME\" = push ] && grep -qx 'The whole tree passed before'"))
// job-markers.ts hashes the build env for the build job only: the other jobs must set none, or their keys never match
const envOf = (b: string) => [...b.matchAll(/^ {6}([A-Z]\w*): (.+)$/gm)].filter(m => envInKey(m[1])).map(m => `${m[1]}: ${m[2]}`)
const jobEnv = [...blocks].flatMap(([id, b]) => envOf(b).map(e => `${id} ${e}`)), siteUrl = jobEnv[0]?.replace(/^build SITE_URL: /, '')
assert('only the build job sets a build env variable, and it is the one job-markers.ts knows', jobEnv.length === 1 && BUILD_ENV.join() === 'SITE_URL' && jobEnv[0].startsWith('build SITE_URL: '), jobEnv.join('; '))
const passed = [...ci.matchAll(/^ +site-url: (.+)$/gm)].map(m => m[1])
assert('the marker lookups pass the build job\'s SITE_URL', passed.length === 2 && passed.every(v => v === siteUrl), passed.join('; '))

const keys = new Map<JobId, string>(JOB_IDS.map(id => [id, `pass-${id}-x`])), have = (...ids: JobId[]) => new Set(ids.map(id => keys.get(id)!))
assert('a job is skipped only when its marker exists, and verify only with all three', skippable(keys, have('static', 'verify-1', 'verify-2')).join() === 'static'
  && skippable(keys, have(...JOB_IDS)).join() === JOBS.join() && !skippable(keys, new Set()).length && !skippable(new Map(), have(...JOB_IDS)).length && !skippable(keys, new Set(['pass-static-y'])).length)
assert('a skipped main push records what its PR saved and main lacks, nothing else', missing(keys, have('mcp'), have('mcp', 'build')).map(([id]) => id).join() === 'build')

// ── verify hits: which found marker each run re-runs, and what a failure says ──────────────────────────────────────
const week = Array.from({ length: 7 * 24 }, (_, i) => 4000 + i)
assert('verify hits: the pick is the same for the same run and candidates', week.every(r => pick(JOB_IDS, r).join() === pick([...JOB_IDS].reverse(), r).join()))
assert(`verify hits: ${AUDITS} marker per run, and ${JOB_IDS.length} runs in a row that skip everything audit every one`,
  week.every(r => pick(JOB_IDS, r).length === AUDITS) && new Set(week.slice(0, JOB_IDS.length).flatMap(r => pick(JOB_IDS, r))).size === JOB_IDS.length)
const some: JobId[] = ['static', 'verify-2', 'mcp']
assert('verify hits: only found markers are picked, every one of them in time, and none from nothing',
  week.every(r => pick(some, r).every(id => some.includes(id))) && some.every(id => week.some(r => pick(some, r).includes(id)))
  && week.every(r => !pick([], r).length) && !pick(['nope'], 1).length && pick(JOB_IDS, Number.NaN).length === AUDITS)
const at = (id: JobId) => week.find(r => pick(JOB_IDS, r)[0] === id)!
const one = auditPick([...JOBS], at('build')), part = auditPick([...JOBS], at('verify-2')), none = auditPick([], 7)
assert('verify hits: the audited job starts and every other found job still skips',
  one.audit.join() === 'build' && one.skip.join() === JOBS.filter(j => j !== 'build').join() && one.parts.join() === '1,2,3')
assert('verify hits: an audited verify part starts alone; the other two stay skipped on their markers',
  part.audit.join() === 'verify-2' && !part.skip.includes('verify') && part.parts.join() === '2')
assert('verify hits: nothing found, nothing audited', !none.audit.length && !none.skip.length && none.parts.join() === '1,2,3')
const line = failedLine('build', 'pass-build-abc', true), plain = failedLine('verify-3', 'pass-verify-3-def', false)
assert('verify hits: an audited job that fails names itself, its key and why the run fails',
  line.includes('build failed') && line.includes('pass-build-abc') && /would have skipped/.test(line) && /job-key\.ts misses an input build reads/.test(line) && !/timing/.test(line))
assert('verify hits: a timing job\'s failure says a slow runner can do it too; a forced run names its key',
  /timing/.test(failedLine('frames', 'k', true)) && plain.startsWith('verify-3: these inputs passed before (pass-verify-3-def)') && /timing/.test(plain) && !/[\r\n]/.test(line + plain))
const gated = JOBS.map(j => blocks.get(j) ?? ''), passStep = (b: string) => b.split(/^(?= {6}- )/m).find(x => x.includes('uses: ./.github/actions/job-pass')) ?? ''
const failStep = (b: string) => b.split(/^(?= {6}- )/m).find(x => x.includes('name: Marker found but the job failed')) ?? ''
assert('ci.yml: every gated job hands preflight\'s audit to its marker lookup and prints the lookup\'s failure line',
  gated.every(b => passStep(b).includes('audit: ${{ needs.preflight.outputs.audit }}') && failStep(b).includes('WHY: ${{ steps.pass.outputs.failed }}') && failStep(b).includes("if: failure() && steps.pass.outputs.found == 'true'")))
const verify = blocks.get('verify') ?? ''
assert('ci.yml: preflight hands on the audit, verify starts only an audited part, and that part runs every group',
  pre.includes('audit: ${{ steps.markers.outputs.audit }}') && pre.includes('verify_parts: ${{ steps.markers.outputs.verify-parts }}')
  && verify.includes("part: ${{ fromJSON(needs.preflight.outputs.verify_parts || '[1, 2, 3]') }}") && verify.includes("steps.pass.outputs.audited != 'true' && 'HEAD^1'"))

// ── the key: every input moves it, DENY moves nothing ───────────────────────────────────────────────────────────
const base: Setting = { node: 'v22.0.0', platform: 'linux-x64', env: [['SITE_URL', 'https://example.test']] }
const job: JobId = 'verify-1', ref = hashInputs(job, base, all).hash
const flip = (blob: string) => blob.slice(0, -1) + (blob.endsWith('0') ? '1' : '0')
const stuck: string[] = [], leaky: string[] = []
all.forEach((e, i) => {
  const next = [...all.slice(0, i), { ...e, blob: flip(e.blob) }, ...all.slice(i + 1)]
  const moved = hashInputs(job, base, next).hash !== ref
  if (deniedBy(e.path) ? moved : !moved) (deniedBy(e.path) ? leaky : stuck).push(e.path)
})
// one verify key stands for all in the loop above; the files only some jobs read are checked on every job's key
const partial = all.filter(e => !deniedBy(e.path) && JOBS.some(j => deniedBy(e.path, j)))
for (const id of JOB_IDS) {
  const own = hashInputs(id, base, all).hash
  for (const e of partial) {
    const moved = hashInputs(id, base, all.map(x => (x === e ? { ...e, blob: flip(e.blob) } : x))).hash !== own, reads = !deniedBy(e.path, jobOf(id))
    assert(`an edit to ${e.path} ${reads ? 'changes' : 'leaves alone'} the ${id} key`, moved === reads)
  }
}
assert(`an edit to any of the ${tracked.length - deniedFiles.length} tracked files outside DENY changes the key`, !stuck.length, stuck.slice(0, 10).join(', '))
assert(`an edit to any of the ${deniedFiles.length} DENY files leaves the key alone`, !leaky.length, leaky.slice(0, 10).join(', '))
const variant = (entries: Entry[], s = base, j = job) => hashInputs(j, s, entries).hash !== ref
const sorted = (entries: Entry[]) => [...entries].sort((a, b) => (a.path < b.path ? -1 : 1))
assert('a new file outside DENY changes the key', variant(sorted([...all, { mode: '100644', blob: 'a'.repeat(40), path: 'src/new-file.ts' }])))
assert('a new file in DENY leaves the key alone', !variant(sorted([...all, { mode: '100644', blob: 'a'.repeat(40), path: 'docs/new-note.md' }])))
assert('a removed file changes the key', variant(all.filter(e => e.path !== 'package.json')))
assert('a mode change (chmod +x) changes the key', variant(all.map(e => (e.path === 'package.json' ? { ...e, mode: '100755' } : e))))
assert('a renamed file changes the key', variant(sorted(all.map(e => (e.path === 'src/main.tsx' ? { ...e, path: 'src/main2.tsx' } : e)))))
assert('another Node version changes the key', variant(all, { ...base, node: 'v22.0.1' }))
assert('another platform changes the key', variant(all, { ...base, platform: 'linux-arm64' }))
assert('another SITE_URL changes the key', variant(all, { ...base, env: [['SITE_URL', 'https://other.test']] }))
assert('a new VITE_ variable changes the key', variant(all, { ...base, env: [...base.env, ['VITE_FLAG_X', '1']] }))
assert('each job has its own key', new Set(JOB_IDS.map(j => hashInputs(j, base, all).hash)).size === JOB_IDS.length)

const FIXED = ['pnpm-lock.yaml', 'mcp/pnpm-lock.yaml', 'package.json', 'mcp/package.json', '.github/workflows/ci.yml', '.github/actions/setup/action.yml',
  '.github/actions/job-pass/action.yml', '.github/actions/job-markers/action.yml', 'scripts/ci/job-key.ts', 'scripts/ci/job-markers.ts', 'scripts/ci/verify-hits.ts', 'scripts/ci/dist-key.ts', 'scripts/ci/parallel.ts', 'DESIGN.md', 'docs/DEPLOY.md',
]
const MUST = [...new Set([...FIXED, ...Object.values(JOB_ENTRIES).flat()])]
const out = MUST.filter(f => !tracked.includes(f) || deniedBy(f))
assert(`the toolchain, the workflow, the actions and the ${MUST.length - FIXED.length} scripts the jobs run are all inputs`, !out.length, out.join(', '))

const codeInDeny = deniedFiles.filter(f => !/\.(md|yml|yaml|png|jpe?g|gif|svg|webp)$/.test(f))
assert('DENY holds prose, templates and images only, no code or config', !codeInDeny.length, codeInDeny.join(', '))
for (const d of DENY) assert(`DENY ${d.glob} still matches a tracked file`, tracked.some(f => globRe(d.glob).test(f)))

done(`job key: ${JOB_IDS.length} job keys, ${DENY.length} DENY entries hold`)
