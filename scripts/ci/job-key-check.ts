/**
 * Proves the pass marker key (scripts/ci/job-key.ts, #559) is honest:
 * - a change to any tracked file outside DENY (an edit, a new file, a removal, a mode change) changes every job's
 *   key, and so do Node, the platform, the build env and the job id; a change to a DENY path changes none;
 * - the lockfiles, package.json, ci.yml, the setup and marker actions and every script a gated job runs are inputs;
 * - no gated job reads a DENY path: from each job's entry points it follows imports and the paths files name
 *   (scripts/lib/import-graph.ts) and fails when one lands in DENY, unless LITERAL_OK says why that name isn't a read;
 *   a script that lists the repo (git ls-files, git diff, readdir of the root) needs a reason in LISTS_OK;
 * - the static job's checks that do read prose (or list the repo) are in `check:prose` plus the extra commands
 *   ci.yml runs beside it, so they still run when the static job's marker hits;
 * - no code or config file sits under DENY (the typecheck, oxlint and Vite pick those up by folder, not by import).
 *
 *   npx tsx scripts/ci/job-key-check.ts    (CI: the static job, on every push)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { reach, type Reach } from '../lib/import-graph'
import { checker } from '../lib/check'
import { DENY, deniedBy, hashInputs, JOB_IDS, type Entry, type Setting } from './job-key'
import { globRe } from './dist-key'

const { assert, done } = checker('job key')
const root = process.cwd()
const all: Entry[] = execFileSync('git', ['ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean)
  .map(l => /^(\d{6}) ([0-9a-f]+) \d\t(.+)$/s.exec(l)!).map(([, mode, blob, path]) => ({ mode, blob, path }))
const tracked = all.map(e => e.path)
const deniedFiles = tracked.filter(p => deniedBy(p))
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
const STATIC_ALL = [...parts('check:static'), ...extras('check:static')]
const STATIC_PROSE = [...parts('check:prose'), ...extras('check:prose')]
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
const JOB_ENTRIES: Record<string, string[]> = {
  verify: ['scripts/verify.ts'],
  'card-state': ['scripts/verify/card-state.ts'],
  frames: ['scripts/frame-gate.ts'],
  // the whole app (Vite takes the HTML pages' scripts, which the scanner doesn't read), the build's config and
  // scripts, and the site checks on the build
  build: ['vite.config.ts', 'scripts/ci/dist-key.ts', 'scripts/registry/generate.ts', ...siteChecks, ...code(/^src\//)],
  mcp: code(/^mcp\//),
  static: STATIC_ALL.flatMap(scriptOf),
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

/** What a job's entries reach that falls in DENY, and what it can't follow. The scanner fills `memo` with each
 * file's direct imports; the walk then follows them itself so EDGE_OK can drop a name that isn't a run. */
function audit(entries: string[], memo: Map<string, Reach>) {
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
    const d = deniedBy(f)
    if (d) reads.push(`${f} (in ${d.glob})`)
    for (const p of memo.get(f)?.prefixes ?? []) {
      const hit = deniedFiles.find(t => t.startsWith(p))
      if (hit && !LITERAL_OK[`${f}: ${p}`]) reads.push(`${f} names '${p}' (${hit} is in ${deniedBy(hit)!.glob})`)
    }
    for (const u of memo.get(f)?.unknown ?? []) if (!UNKNOWN_OK[f]) unknown.push(u)
    if (/\.(?:[cm]?[jt]sx?)$/.test(f) && LISTS.test(readFileSync(f, 'utf8')) && !LISTS_OK[f]) lists.push(f)
  }
  if (seen.size < entries.length) unknown.push(...r.unknown.filter(u => u.startsWith('entry ')))
  return { files: seen.size, reads, lists, unknown }
}

const memo = new Map<string, Reach>()
for (const [job, entries] of Object.entries(JOB_ENTRIES)) {
  if (job === 'static') continue
  const a = audit(entries, memo)
  assert(`${job}: its ${a.files} reachable files read no DENY path`, !a.reads.length, a.reads.slice(0, 12).join('\n  '))
  assert(`${job}: no file it reaches lists the repo without a reason in LISTS_OK`, !a.lists.length, a.lists.join(', '))
  assert(`${job}: every import it can't follow has a reason in UNKNOWN_OK`, !a.unknown.length, a.unknown.slice(0, 5).join('\n  '))
}

// the static job: on a hit it runs only the checks that read prose or list the repo, so each one must be among them
const prose = new Set(STATIC_PROSE)
const needProse: string[] = [], unread: string[] = []
for (const cmd of STATIC_ALL) {
  const scripts = scriptOf(cmd)
  if (!scripts.length && !TOOLS.has(cmd)) { unread.push(cmd); continue }
  const a = audit(scripts, memo)
  const why = [...a.reads, ...a.lists.map(f => `${f} lists the repo`), ...a.unknown][0]
  if (why && !prose.has(cmd)) needProse.push(`${cmd}: ${why}`)
}
assert('static: every command in the job is a tsx script or a known tool', !unread.length, unread.join(', '))
assert('static: every check that reads prose or lists the repo still runs on a hit (check:prose)', !needProse.length, needProse.join('\n  '))
assert('static: every check:prose command is also part of the full run', STATIC_PROSE.every(c => STATIC_ALL.includes(c)), STATIC_PROSE.filter(c => !STATIC_ALL.includes(c)).join(', '))
assert('static: ci.yml runs check:prose on a hit', extras('check:prose').length > 0 || ci.includes('parallel.ts --script check:prose'))

// ── the key: every input moves it, DENY moves nothing ───────────────────────────────────────────────────────────
const base: Setting = { node: 'v22.0.0', platform: 'linux-x64', env: [['SITE_URL', 'https://example.test']] }
const job = 'verify-1', ref = hashInputs(job, base, all).hash
const flip = (blob: string) => blob.slice(0, -1) + (blob.endsWith('0') ? '1' : '0')
const stuck: string[] = [], leaky: string[] = []
all.forEach((e, i) => {
  const next = [...all.slice(0, i), { ...e, blob: flip(e.blob) }, ...all.slice(i + 1)]
  const moved = hashInputs(job, base, next).hash !== ref
  if (deniedBy(e.path) ? moved : !moved) (deniedBy(e.path) ? leaky : stuck).push(e.path)
})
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
  '.github/actions/job-pass/action.yml', 'scripts/ci/job-key.ts', 'scripts/ci/dist-key.ts', 'scripts/ci/parallel.ts', 'DESIGN.md', 'docs/DEPLOY.md',
]
const MUST = [...new Set([...FIXED, ...Object.values(JOB_ENTRIES).flat()])]
const out = MUST.filter(f => !tracked.includes(f) || deniedBy(f))
assert(`the toolchain, the workflow, the actions and the ${MUST.length - FIXED.length} scripts the jobs run are all inputs`, !out.length, out.join(', '))

const codeInDeny = deniedFiles.filter(f => !/\.(md|yml|yaml|png|jpe?g|gif|svg|webp)$/.test(f))
assert('DENY holds prose, templates and images only, no code or config', !codeInDeny.length, codeInDeny.join(', '))
for (const d of DENY) assert(`DENY ${d.glob} still matches a tracked file`, tracked.some(f => globRe(d.glob).test(f)))

done(`job key: ${JOB_IDS.length} job keys, ${DENY.length} DENY entries hold`)
