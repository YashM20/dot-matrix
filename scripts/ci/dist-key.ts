/**
 * The cache key for a built dist/ (#560): ci.yml's "build + site checks" job and probes.yml's build job restore dist/
 * under this key and skip the build when it hits. The risk is a stale dist that should have been rebuilt, so the key
 * hashes every tracked file (its git blob id) except the DENY paths below, which provably can't reach the build
 * (scripts/ci/dist-key-check.ts proves it on every PR), plus the build-time environment, Node and the platform.
 * The lockfile and package.json are tracked files, so they are in the key with everything else.
 *
 *   npx tsx scripts/ci/dist-key.ts --kind ci|probes    prints `key=…` and `cacheable=true|false` (for $GITHUB_OUTPUT)
 *   npx tsx scripts/ci/dist-key.ts --kind ci --why     also lists on stderr what went into the key
 *
 * When it can't vouch for the tree (an untracked or edited file outside DENY, a conflict, a submodule, a .env file,
 * git failing) it prints `cacheable=false` and a random key, so nothing restores and nothing is saved.
 * The two kinds are separate keys: probes builds with SITE_POSTBUILD=0 and one OG image, CI builds every page.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync } from 'node:fs'

export type Kind = 'ci' | 'probes'
/** The workflow that runs each kind's build: its own build steps and env live there, so it stays in the key. */
export const WORKFLOW: Record<Kind, string> = { ci: '.github/workflows/ci.yml', probes: '.github/workflows/probes.yml' }

export interface Deny { glob: string; keep?: string[]; why: string }
/**
 * Paths the build never reads. `*` stays within a folder, `**` crosses folders. Each entry says why; the check
 * walks the build's imports and file reads from its entry points and fails if any reaches one of these.
 */
export const DENY: Deny[] = [
  { glob: 'changes/**', why: 'changelog fragments, folded into CHANGELOG.md and src/changelog.ts by hand at release; scripts/site/changes.ts (a PR check) reads them' },
  { glob: 'docs/**', keep: ['docs/blog/**'], why: 'project docs; the blog posts in docs/blog/ are a build input (src/blog/Doc.tsx, blogMeta in vite.config.ts) and stay in the key' },
  { glob: '*.md', why: 'repo prose at the root (README, AGENTS, DESIGN, CHANGELOG, …); the site\'s changelog is src/changelog.ts' },
  { glob: '.github/**', keep: ['.github/actions/setup/**', '{workflow}'], why: 'other workflows and actions; the setup action (the install) and the workflow that runs this build stay in the key' },
  { glob: 'mcp/**', why: 'the MCP package, with its own lockfile and build; the site never imports it' },
  { glob: 'packages/**', why: 'the npm packages, built by their own script from src/; the site never imports them' },
  { glob: 'targets/**', why: 'hardware targets (awtrix), outside the site' },
  { glob: 'examples/**', why: 'example specs for the MCP and the tests' },
  { glob: 'api/**', why: 'Vercel functions, deployed beside the site; vite build never reads them' },
  { glob: 'scripts/verify.ts', why: 'the headless check harness' },
  { glob: 'scripts/verify/**', why: 'the headless check harness' },
  { glob: 'scripts/ci/**', why: 'CI plumbing (probe picking, shards, Lighthouse, this key); affected.ts --check runs in its own step' },
  { glob: 'scripts/**/*-browser.ts', why: 'browser probes, run against a built dist' },
  { glob: 'scripts/editor-browser/**', why: 'the editor\'s browser probe' },
  { glob: '.oxlintrc.json', why: 'lint settings' },
  { glob: 'doctor.config.ts', why: 'React Doctor settings (a report)' },
]

/** Build-time environment in the key: everything Vite exposes (VITE_*) and the variables the build's scripts read. */
export const ENV_IN_KEY = ['SITE_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'SITE_POSTBUILD', 'NODE_ENV']
export const envInKey = (name: string) => name.startsWith('VITE_') || ENV_IN_KEY.includes(name)

/** `*` within a folder, `**` across folders (as in affected.ts). */
export const globRe = (g: string) => new RegExp(`^${g.split(/(\*\*\/?|\*)/).map(p => (p.startsWith('**') ? '.*' : p === '*' ? '[^/]*' : p.replace(/[.+?^${}()|[\]\\]/g, c => `\\${c}`))).join('')}$`)
const compiled = (kind: Kind) => DENY.map(d => ({ ...d, re: globRe(d.glob), keepRe: (d.keep ?? []).map(k => (k === '{workflow}' ? globRe(WORKFLOW[kind]) : globRe(k))) }))

/** The DENY entry that drops `path` from `kind`'s key, if any. */
export function deniedBy(path: string, kind: Kind): Deny | undefined {
  return compiled(kind).find(d => d.re.test(path) && !d.keepRe.some(k => k.test(path)))
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20 })

export function distKey(kind: Kind, why = false): { key: string; cacheable: boolean; reason: string } {
  const never = (reason: string) => ({ key: `dist-${kind}-nohit-${randomUUID()}`, cacheable: false, reason })
  try {
    const envFiles = readdirSync('.').filter(f => /^\.env/.test(f))
    if (envFiles.length) return never(`${envFiles.join(', ')} present (Vite reads it)`)
    // untracked or edited files outside DENY: the index doesn't describe what the build would read
    const dirty = git('status', '--porcelain=v1', '-z', '--untracked-files=all').split('\0').filter(Boolean)
      .map(l => l.slice(3)).filter(p => p && !deniedBy(p, kind))
    if (dirty.length) return never(`untracked or edited: ${dirty.slice(0, 5).join(', ')}${dirty.length > 5 ? ', …' : ''}`)
    const h = createHash('sha256')
    h.update(`dist-key v1\0${kind}\0${process.version}\0${process.platform}-${process.arch}\0`)
    for (const name of Object.keys(process.env).filter(envInKey).sort()) h.update(`env ${name}=${process.env[name]}\0`)
    let files = 0, dropped = 0
    for (const line of git('ls-files', '-s', '-z').split('\0').filter(Boolean)) {
      const m = /^(\d{6}) ([0-9a-f]{40,64}) (\d)\t(.+)$/s.exec(line)
      if (!m) return never(`unreadable ls-files line: ${line.slice(0, 80)}`)
      const [, mode, blob, stage, path] = m
      if (deniedBy(path, kind)) { dropped++; continue }
      if (stage !== '0') return never(`unmerged: ${path}`)
      if (mode === '160000') return never(`submodule: ${path}`)
      h.update(`${mode} ${blob}\t${path}\0`)
      files++
    }
    if (!files) return never('no tracked files')
    if (why) console.error(`dist key (${kind}): ${files} files hashed, ${dropped} denied; Node ${process.version}; env ${Object.keys(process.env).filter(envInKey).sort().join(', ') || 'none'}`)
    return { key: `dist-${kind}-${process.platform}-${process.arch}-${h.digest('hex').slice(0, 40)}`, cacheable: true, reason: `${files} files hashed, ${dropped} denied` }
  } catch (e) {
    return never(`error: ${String((e as Error).message ?? e).split('\n')[0]}`)
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/ci/dist-key.ts')) {
  const args = process.argv.slice(2), i = args.indexOf('--kind'), kind = args[i + 1]
  if (i < 0 || (kind !== 'ci' && kind !== 'probes')) { console.error('usage: dist-key.ts --kind ci|probes [--why]'); process.exit(2) }
  const r = distKey(kind, args.includes('--why'))
  console.error(`${r.cacheable ? '✓' : '○'} dist cache (${kind}): ${r.reason}`)
  console.log(`key=${r.key}`)
  console.log(`cacheable=${r.cacheable}`)
}
