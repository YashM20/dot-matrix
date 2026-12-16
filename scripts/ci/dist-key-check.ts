/**
 * Proves the dist cache key's DENY list (scripts/ci/dist-key.ts, #560): nothing the build reads is denied. From the
 * build's entry points (the HTML pages, vite.config.ts, the postbuild, SEO, OG and registry scripts, the files
 * registry.json ships) it follows every relative and `@/` import, `import()`, `import.meta.glob` and
 * `new URL(…, import.meta.url)`, and fails when one lands on a denied path for either kind. In every file it reaches
 * it also fails on a string literal that names a denied path (a `readFileSync('docs/…')` the import walk can't see)
 * and on an environment variable the key doesn't hold, unless ENV_NOT_OUTPUT says why it can't change dist/.
 * Each DENY entry must still match a tracked file, so a stale entry shows up.
 *
 *   npx tsx scripts/ci/dist-key-check.ts    (CI: the static job)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { checker } from '../lib/check'
import { DENY, deniedBy, envInKey, globRe, WORKFLOW, type Kind } from './dist-key'

/** Environment variables the build's code reads that can't change what lands in dist/ (they are not in the key). */
const ENV_NOT_OUTPUT: Record<string, string> = {
  OG_CACHE: 'where postbuild keeps its OG image cache; a cached image is named by its own inputs',
  DEV: 'Vite\'s mode flag: always false in `vite build`', PROD: 'Vite\'s mode flag', MODE: 'Vite\'s mode flag', SSR: 'Vite\'s mode flag', BASE_URL: 'Vite\'s base, set in vite.config.ts',
}

/** A literal that names a denied path but isn't read from it, by `<file>: <literal>`, with the reason. */
const LITERAL_OK: Record<string, string> = {
  'scripts/site/blog-meta.ts: README.md': 'blogFacts skips docs/blog/README.md by name while it lists docs/blog/',
  'src/site/routes.ts: docs': 'a reserved URL segment, not a folder the build reads',
}

const { assert, done } = checker('dist key')
const KINDS: Kind[] = ['ci', 'probes']
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean))
const DIRS = new Set([...tracked].flatMap(f => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))
const denied = (p: string) => KINDS.map(k => deniedBy(p, k)).find(Boolean)

const ENTRIES = [
  ...[...tracked].filter(f => /^[^/]+\.html$/.test(f)),
  'vite.config.ts', 'scripts/site/postbuild.ts', 'scripts/site/seo.ts', 'scripts/og.ts', 'scripts/registry/generate.ts', 'registry.json',
  ...(JSON.parse(readFileSync('registry.json', 'utf8')) as { items: { files?: { path: string }[] }[] }).items.flatMap(i => i.files?.map(f => f.path) ?? []),
]

/** Strings kept, comments blanked: one pass so a `//` inside a string stays a string. */
const STRIP = /('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g
const strip = (src: string) => src.replace(STRIP, (_m, s: string | undefined) => s ?? '')
const SPECS = [
  /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\(\s*['"`]([^'"`$]+)['"`]\s*\)/g,
  /new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g, /@import\s+['"]([^'"]+)['"]/g, /\burl\(\s*['"]?([^'")]+)/g, /\b(?:src|href)=["']([^"']+)["']/g,
]
const GLOB = /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|['"][^'"]+['"])/g
const ENV = [/process\.env\.([A-Za-z_]\w*)/g, /process\.env\[\s*['"](\w+)['"]\s*\]/g, /import\.meta\.env\??\.(\w+)/g, /\benv\??\.([A-Z][A-Z0-9_]+)/g]

const norm = (p: string) => posix.normalize(p).replace(/^\.\//, '')
/** A specifier → the repo path it names (unresolved extension), or undefined for a package or a URL. */
function target(from: string, spec: string): string | undefined {
  const s = spec.split(/[?#]/)[0]
  if (!s || /^[a-z]+:/i.test(s) || s.startsWith('//')) return undefined
  if (s.startsWith('@/')) return norm(`src/${s.slice(2)}`)
  if (s.startsWith('.')) return norm(posix.join(posix.dirname(from), s))
  if (s.startsWith('/')) return norm(s.slice(1))
  return undefined
}
const resolveFile = (p: string) => [p, `${p}.ts`, `${p}.tsx`, `${p}.js`, `${p}.mjs`, `${p}.json`, `${p}/index.ts`, `${p}/index.tsx`, p.replace(/\.js$/, '.ts'), `public/${p}`].find(f => tracked.has(f))

const seen = new Set<string>(), queue = [...ENTRIES], env = new Map<string, string>()
const problems: string[] = [], literals: string[] = []
const follow = (from: string, p: string, how: string) => {
  const d = denied(p)
  if (d) problems.push(`${from} → ${p} (${how}) is denied by ${d.glob}`)
  const f = resolveFile(p)
  if (f && !seen.has(f)) queue.push(f)
}
while (queue.length) {
  const file = queue.pop()!
  if (seen.has(file)) continue
  seen.add(file)
  const d = denied(file)
  if (d) problems.push(`build file ${file} is denied by ${d.glob}`)
  if (!/\.(tsx?|m?js|css|html)$/.test(file)) continue
  const src = file.endsWith('.html') ? readFileSync(file, 'utf8') : strip(readFileSync(file, 'utf8'))
  for (const re of SPECS) for (const m of src.matchAll(re)) { const p = target(file, m[1]); if (p) follow(file, p, m[1]) }
  for (const m of src.matchAll(GLOB)) {
    for (const g of m[1].matchAll(/['"]([^'"]+)['"]/g)) {
      const p = target(file, g[1])
      if (!p) continue
      const re = globRe(p)
      for (const f of tracked) if (re.test(f)) follow(file, f, g[1])
    }
  }
  if (!/\.(tsx?|m?js)$/.test(file)) continue
  for (const re of ENV) for (const m of src.matchAll(re)) if (!env.has(m[1])) env.set(m[1], file)
  // string literals that name a denied path: `./x` and `../x` from the file's folder, a bare path from the repo root
  // (the build's cwd). A file is denied as itself, a folder when listing it would read a denied file.
  for (const m of src.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`$]*)/g)) {
    const lit = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (!lit || /\s|^[a-z]+:|^@|^#/.test(lit) || LITERAL_OK[`${file}: ${lit}`]) continue
    const p = lit.startsWith('.') ? norm(posix.join(posix.dirname(file), lit)) : norm(lit), dir = p.replace(/\/$/, '')
    if (!p || p.startsWith('..')) continue
    const hit = tracked.has(p) ? denied(p) : DIRS.has(dir) ? denied(`${dir}/x`) : undefined
    if (hit) literals.push(`${file}: '${lit}' names ${p}, denied by ${hit.glob}`)
  }
}

assert(`no import from the build's ${seen.size} files reaches a denied path`, !problems.length, problems.slice(0, 20).join('\n  '))
assert('no string literal in the build\'s files names a denied path', !literals.length, literals.slice(0, 20).join('\n  '))
const loose = [...env].filter(([n]) => !envInKey(n) && !(n in ENV_NOT_OUTPUT)).map(([n, f]) => `${n} (${f})`)
assert('every environment variable the build reads is in the key or can\'t change dist/', !loose.length, loose.length ? loose.join(', ') : [...env.keys()].sort().join(', '))
for (const d of DENY) assert(`DENY ${d.glob} still matches a tracked file`, [...tracked].some(f => globRe(d.glob).test(f)))
for (const k of KINDS) assert(`the ${k} key keeps ${WORKFLOW[k]} and the setup action`, !deniedBy(WORKFLOW[k], k) && !deniedBy('.github/actions/setup/action.yml', k))
assert('the ci key denies probes.yml and the probes key denies ci.yml', !!deniedBy(WORKFLOW.probes, 'ci') && !!deniedBy(WORKFLOW.ci, 'probes'))
for (const f of ['pnpm-lock.yaml', 'package.json', 'vite.config.ts', 'docs/blog/faster-ci.md', 'goldens/mosaic.json', 'src/main.tsx'])
  assert(`${f} is in both keys`, KINDS.every(k => !deniedBy(f, k)))
done(`dist key: ${seen.size} build files walked, ${DENY.length} DENY entries hold`)
