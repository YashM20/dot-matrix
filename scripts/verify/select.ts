/**
 * Which verify groups a PR's changes can reach (#561). A group's inputs are the files its entry modules import, all
 * the way down (scripts/lib/import-graph.ts), plus the data paths those files name. It runs when a changed file is
 * one of its inputs or a SHARED file changed; otherwise `pnpm verify --base <ref>` skips it with a line saying so.
 *
 * Fails open: a group whose entries or imports the scanner can't follow always runs, and a diff that can't be read
 * runs every group. Main pushes, the nightly run and dispatches pass no `--base`, so they run everything.
 */
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { reach, reaches, type Reach } from '../lib/import-graph'
import type { Group } from './groups'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** A change to any of these runs every group: the toolchain, the runner, the job and this selector. */
export const SHARED: (string | RegExp)[] = [
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', /^tsconfig[^/]*\.json$/, '.node-version', '.nvmrc', '.npmrc',
  '.github/workflows/ci.yml', /^\.github\/actions\/setup\//,
  'scripts/verify.ts', 'scripts/verify/groups.ts', 'scripts/verify/select.ts', 'scripts/lib/import-graph.ts', 'scripts/lib/check.ts',
]
const isShared = (f: string) => SHARED.some(s => (typeof s === 'string' ? s === f : s.test(f)))

/** The modules a group's `run` imports, read from its source (tsx keeps `import("…")` literals). */
export function entriesOf(g: Group): string[] {
  const here = join(root, 'scripts/verify')
  return [...g.run.toString().matchAll(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g)].map(m => resolve(here, m[2]))
}

export type GroupReach = Reach & { entries: string[] }

/** Each group's reach, sharing the per-file scan between groups. */
export function groupReach(groups: Group[]): GroupReach[] {
  const memo = new Map<string, Reach>()
  return groups.map(g => {
    const entries = entriesOf(g)
    const r = reach(root, entries, memo)
    if (!entries.length) r.unknown.push(`${g.name}: no import("…") in its run`)
    return { ...r, entries }
  })
}

export type Pick = { run: boolean; why: string }

/** Whether each group runs for `changed` (repo-relative paths), and why. */
export function select(groups: Group[], changed: string[], reaches_ = groupReach(groups)): Pick[] {
  const shared = changed.find(isShared)
  return groups.map((_g, i) => {
    if (shared) return { run: true, why: `${shared} changed` }
    const r = reaches_[i]
    if (r.unknown.length) return { run: true, why: `its imports can't all be followed (${r.unknown[0]})` }
    const hit = changed.find(f => reaches(r, f))
    return hit ? { run: true, why: `${hit} changed` } : { run: false, why: `none of the ${changed.length} changed file(s) is among its ${r.files.size} imported files or ${r.prefixes.size} data paths` }
  })
}

/** `git diff --name-only <base>...HEAD`, or undefined when git can't tell (a shallow clone without the base). */
export function changedSince(base: string): string[] | undefined {
  try {
    return execFileSync('git', ['diff', '--name-only', '--no-renames', `${base}...HEAD`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .split('\n').map(s => s.trim()).filter(Boolean)
  } catch { return undefined }
}
