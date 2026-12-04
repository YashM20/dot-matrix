/**
 * Which boards a changed file reaches (#522): the `card-tap` probe opens only those boards on a PR push. Reads the
 * manifest's lazy `import('./boards/<entry>')` per board, then the relative imports of every file under
 * src/widgets/boards/ and src/game/, and walks up from a file to every board entry that imports it, directly or
 * through other files there. Plain text reads (no TypeScript), so it runs in the build job before install-heavy steps.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

const ROOTS = ['src/widgets/boards', 'src/game']
const norm = (p: string) => p.replace(/\\/g, '/')
const walk = (dir: string): string[] => existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [norm(join(dir, e.name))] : []))
  : []
/** `src/x/y` → the file it names: y.ts, y.tsx or y/index.ts. */
const resolveFile = (p: string) => [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`].find(f => /\.tsx?$/.test(f) && existsSync(f))

/** Board ids by their entry file, from src/widgets/manifest.ts. */
export function boardEntries(): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const m of readFileSync('src/widgets/manifest.ts', 'utf8').matchAll(/id: '([^']+)'[^\n]*?import\('\.\/(boards\/[^']+)'\)/g)) {
    const file = resolveFile(`src/widgets/${m[2]}`)
    if (file) out.set(file, [...out.get(file) ?? [], m[1]])
  }
  return out
}

let importers: Map<string, Set<string>> | undefined
/** File → the files under ROOTS that import it. */
function importerMap() {
  if (importers) return importers
  importers = new Map()
  for (const f of ROOTS.flatMap(walk)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const dep = resolveFile(posix.normalize(posix.join(dirname(f), m[1]).replace(/\\/g, '/')))
      if (dep) importers.set(dep, (importers.get(dep) ?? new Set()).add(f))
    }
  }
  return importers
}

/** The boards whose entry file is `file` or imports it (through files under ROOTS), in manifest order. */
export function boardsOfFile(file: string, entries = boardEntries()): string[] {
  // a worker stub stands in for its board's module in the worker build (vite.config.ts `mainThreadOnly`): that board
  const stub = norm(file).match(/^(.*?)(?:-|\/)worker-stub\.tsx?$/), start = stub ? resolveFile(stub[0].includes('/worker-stub') ? `${stub[1]}/index` : stub[1]) ?? norm(file) : norm(file)
  const seen = new Set([start]), todo = [start], hit = new Set<string>()
  const up = importerMap()
  while (todo.length) {
    const f = todo.pop()!
    for (const id of entries.get(f) ?? []) hit.add(id)
    for (const i of up.get(f) ?? []) if (!seen.has(i)) { seen.add(i); todo.push(i) }
  }
  return [...entries.values()].flat().filter(id => hit.has(id))
}

/** The boards a list of changed files reaches, in manifest order. */
export function boardsOf(files: string[]): string[] {
  const entries = boardEntries(), hit = new Set(files.flatMap(f => boardsOfFile(f, entries)))
  return [...entries.values()].flat().filter(id => hit.has(id))
}

/** Every file under src/widgets/boards/, for the map check. */
export const boardFiles = () => walk('src/widgets/boards')
