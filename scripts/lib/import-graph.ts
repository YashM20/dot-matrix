/**
 * The repo files a script can reach, for `pnpm verify --base` (#561): a plain text scan, no parser and no new
 * dependency. From each entry it follows every relative or `@/` specifier in `import … from`, `export … from`,
 * `import('…')`, `require('…')` and `typeof import('…')`, and collects the data paths a file names in string
 * literals (`'goldens'`, `goldens/${board}.json`, `'../fixtures/a.json'`, `'.gitignore'`, a glob up to its first `*`) as
 * path prefixes. A literal that names a code file (a worker's `new URL('./w.ts', import.meta.url)`, a script it spawns,
 * the modules a glob matches) is scanned like an import.
 *
 * It errs toward reaching too much: specifiers in comments and strings count, a template import
 * (`import(\`../src/x/${k}.ts\`)`) reaches every file under its static prefix, and a specifier with no file behind it
 * (often generated code a script writes out) counts as a path prefix, so creating or deleting that file reaches the
 * script. What it can't follow makes the result `unknown`, and a caller must then treat every change as reaching the
 * script: `import(name)` or `require(name)` with a computed argument, a template import with no static directory, a
 * specifier outside the repo, or a file it can't read.
 * Bare specifiers (npm packages, `node:` builtins) are left out: package.json and the lockfile stand for them.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

export type Reach = {
  /** Repo-relative files, with `/` separators. */
  files: Set<string>
  /** Repo-relative path prefixes the scanned files name as data (a directory ends with `/`). */
  prefixes: Set<string>
  /** Why the scan can't vouch for the result; empty when it can. */
  unknown: string[]
}

const CODE = /\.(?:[cm]?[jt]sx?)$/
const EXTS = ['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs', '.jsx', '.json']
const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage'])

/** Specifiers in import positions: group 2 is a quoted literal's body, group 3 a template literal's. */
const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(?:(['"])([^'"\n]+)\1|`([^`]*)`)/gm
/** `import(name` or `require(name`: a computed path. Prose such as "import (the …" doesn't match. */
const COMPUTED = /\b(?:import|require)\(\s*[A-Za-z_$]/g
/** Every string or template literal body, for data paths. */
const LITERAL = /(['"`])((?:(?!\1)[^\\\n]|\\.){1,200})\1/g

const posix = (p: string) => p.split(sep).join('/')
const local = (spec: string) => spec.startsWith('.') || spec.startsWith('@/')

/** A specifier's absolute path, without its `?query`. */
function absOf(root: string, fromDir: string, spec: string) {
  const bare = spec.replace(/[?#].*$/, '')
  return bare.startsWith('@/') ? join(root, 'src', bare.slice(2)) : resolve(fromDir, bare)
}

/** Resolves a specifier from `fromDir` to a repo file the way tsx would, or undefined. */
function resolveSpec(root: string, fromDir: string, spec: string): string | undefined {
  const abs = absOf(root, fromDir, spec)
  const tries = [abs, ...EXTS.map(e => abs + e), ...EXTS.map(e => join(abs, 'index' + e))]
  // `./x.js` written for a `.ts` file
  if (/\.[cm]?js$/.test(abs)) tries.push(abs.replace(/\.([cm]?)js$/, '.$1ts'), abs.replace(/\.js$/, '.tsx'))
  return tries.find(p => existsSync(p) && statSync(p).isFile())
}

/** Every repo file whose absolute path starts with `absPrefix` (a directory, or a directory plus a name's start). */
function filesUnder(root: string, absPrefix: string): string[] {
  const dir = absPrefix.endsWith(sep) ? absPrefix : dirname(absPrefix)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
  const out: string[] = [], want = posix(absPrefix)
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (posix(p).startsWith(want)) out.push(posix(relative(root, p)))
    }
  }
  walk(dir)
  return out
}

/** What one file names directly: its imports, its data prefixes, and what it can't vouch for. */
function scanFile(root: string, rel: string, tops: Set<string>): Reach {
  const r: Reach = { files: new Set(), prefixes: new Set(), unknown: [] }
  let text: string
  try { text = readFileSync(join(root, rel), 'utf8') } catch (e) { r.unknown.push(`${rel}: unreadable (${(e as Error).message})`); return r }
  const dir = dirname(join(root, rel))
  const inRepo = (abs: string, why: string) => {
    const p = posix(relative(root, abs))
    if (p.startsWith('..')) { r.unknown.push(`${rel}: ${why} points outside the repo`); return undefined }
    return p
  }
  const file = (spec: string) => {
    const hit = resolveSpec(root, dir, spec)
    if (hit) { const p = inRepo(hit, spec); if (p) r.files.add(p); return }
    const p = inRepo(absOf(root, dir, spec), spec)
    if (p) r.prefixes.add(p)
  }
  for (const m of text.matchAll(SPEC)) {
    const quoted = m[2], tpl = m[3]
    if (quoted !== undefined) { if (local(quoted)) file(quoted); continue }
    const pre = tpl.split('${')[0]
    if (!local(pre)) { if (tpl.includes('${')) r.unknown.push(`${rel}: computed import \`${tpl}\``); continue }
    // no placeholder, or one only in the `?query`: a single file
    if (!tpl.includes('${') || pre.includes('?')) { file(pre); continue }
    const abs = absOf(root, dir, pre) + (pre.endsWith('/') ? sep : '')
    const under = filesUnder(root, abs)
    if (!under.length) r.unknown.push(`${rel}: template import \`${tpl}\` reaches no file`)
    for (const f of under) r.files.add(f)
  }
  // computed imports and data paths come from code only: drop comments that fill whole lines (doc blocks quote
  // paths in `backticks`). A comment after code stays, which can only add paths or unknowns.
  const code = text.replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '')
  for (const m of code.matchAll(COMPUTED)) r.unknown.push(`${rel}: computed import ${code.slice(m.index, m.index + 60).split('\n')[0]}`)
  for (const m of code.matchAll(LITERAL)) {
    // a template's static start, and a glob's (`import.meta.glob('../docs/*.md')`) up to its first `*`
    const raw = m[1] === '`' ? m[2].split('${')[0] : m[2], glob = raw.includes('*'), body = raw.split('*')[0]
    if (!body || /^[a-z]+:/i.test(body) || /\s/.test(body)) continue
    const first = body.split('/')[0], near = body.startsWith('./') || body.startsWith('../')
    if (!tops.has(first) && !near) continue
    const from = near ? dir : root, abs = resolve(from, body), p = posix(relative(root, abs))
    if (!p || p.startsWith('..')) continue
    r.prefixes.add(!near && !body.includes('/') && !statSync(join(root, first)).isFile() ? body + '/' : near ? p : body)
    // code a literal names (a worker's `new URL('./w.ts', import.meta.url)`, a spawned script, a glob's modules)
    // runs too: scan it like an import
    if (glob) { for (const f of filesUnder(root, abs + (body.endsWith('/') ? sep : ''))) if (CODE.test(f)) r.files.add(f) }
    else { const hit = resolveSpec(root, from, body); if (hit && CODE.test(hit)) { const q = posix(relative(root, hit)); if (!q.startsWith('..')) r.files.add(q) } }
  }
  return r
}

/** The files and data prefixes `entries` (absolute module paths) reach. Each file's scan is cached in `memo`. */
export function reach(root: string, entries: string[], memo = new Map<string, Reach>()): Reach {
  const out: Reach = { files: new Set(), prefixes: new Set(), unknown: [] }
  // dot-entries count (`.gitignore`, `.github/`): a script that reads one reaches it
  const tops = new Set(readdirSync(root).filter(n => !SKIP.has(n)))
  const queue: string[] = []
  for (const e of entries) {
    const hit = resolveSpec(root, root, e)
    if (hit) queue.push(posix(relative(root, hit)))
    else out.unknown.push(`entry ${posix(relative(root, e))} resolves to no file`)
  }
  while (queue.length) {
    const rel = queue.pop()!
    if (out.files.has(rel)) continue
    out.files.add(rel)
    if (!CODE.test(rel)) continue
    let r = memo.get(rel)
    if (!r) memo.set(rel, r = scanFile(root, rel, tops))
    queue.push(...r.files)
    for (const p of r.prefixes) out.prefixes.add(p)
    out.unknown.push(...r.unknown)
  }
  return out
}

/** Does a changed repo path fall in `r`? */
export function reaches(r: Reach, changed: string): boolean {
  if (r.files.has(changed)) return true
  for (const p of r.prefixes) if (changed.startsWith(p)) return true
  return false
}
// test line for #787
// second test line for #787
