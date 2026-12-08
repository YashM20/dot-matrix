/**
 * Verify group selection checks (#561, scripts/verify/select.ts) for `pnpm verify`: a PR that changes one card's file
 * runs that card's groups and skips groups that can't reach it, a shared file (package.json) runs every group, and a
 * group whose imports can't all be followed always runs. Reads the real groups and files, so it runs in Node.
 * On its own: `node_modules/.bin/tsx scripts/verify/select-check.ts`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { reach as scan, reaches } from '../lib/import-graph'
import { groups } from './groups'
import { groupReach, select, type GroupReach } from './select'

export function selectChecks(assert: Assert) {
  const reach = groupReach(groups)
  const runs = (changed: string[], r: GroupReach[] = reach) => {
    const picks = select(groups, changed, r)
    return new Set(groups.filter((_, i) => picks[i].run).map(g => g.name))
  }
  const unknown = groups.filter((_, i) => reach[i].unknown.length).map(g => `${g.name}: ${reach[groups.indexOf(g)].unknown[0]}`)
  assert('select: the scan follows every group\'s imports (else those groups always run)', !unknown.length, unknown.slice(0, 3).join('; '))

  const card = runs(['src/widgets/boards/optics.ts'])
  assert('select: a change to the optics card runs the optics group', card.has('optics'))
  assert('select: it runs the groups that load every board through the manifest', card.has('ux') && card.has('card-labels'))
  // sdf, noise and life lint the optics files for determinism (scripts/lib/detLint.ts), so they do reach it
  const unrelated = ['shape', 'highlight', 'pinball', 'keys', 'first-draw', 'galton', 'mirror']
  assert('select: it skips groups that never import the card', unrelated.every(n => !card.has(n)), unrelated.filter(n => card.has(n)).join(', '))
  assert('select: a one-card change skips a fair share of groups', card.size < groups.length * 0.8, `${card.size} of ${groups.length} run`)

  for (const f of ['package.json', 'pnpm-lock.yaml', '.github/workflows/ci.yml', 'scripts/lib/import-graph.ts'])
    assert(`select: a change to ${f} runs every group`, runs([f]).size === groups.length)
  assert('select: a blog post runs the blog groups', runs(['docs/blog/x.md']).has('highlight'))
  assert('select: a golden file runs the groups that read goldens', runs(['goldens/noise.json']).has('noise'))

  // what a script names in strings (#561 review): a dot-file, a glob's directory, and code a literal names
  assert('select: a change to .gitignore runs og-key, which reads it', runs(['.gitignore']).has('og-key'))
  const dir = mkdtempSync(join(tmpdir(), 'select-'))
  try {
    const put = (f: string, text: string) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text) }
    put('entry.ts', [
      "const md = import.meta.glob('./posts/*.md')", "const mods = import.meta.glob('./mods/*.ts')",
      "const w = new URL('./worker.ts', import.meta.url)", "const cfg = readFileSync('.tool.json')",
    ].join('\n'))
    put('worker.ts', "import { dep } from './dep'")
    put('dep.ts', 'export const dep = 1')
    put('mods/a.ts', "import './far'")
    put('mods/far.ts', 'export {}')
    put('posts/a.md', '# a')
    put('.tool.json', '{}')
    const r = scan(dir, [join(dir, 'entry.ts')])
    const hit = (f: string) => reaches(r, f)
    assert('select: a glob reaches files under its directory (cut at the first *)', hit('posts/b.md') && hit('posts/a.md'), [...r.prefixes].join(', '))
    assert('select: a dot-file a script names is among its data paths', hit('.tool.json'), [...r.prefixes].join(', '))
    assert('select: code a literal names (a worker URL, a glob of modules) is scanned like an import', r.files.has('dep.ts') && r.files.has('mods/far.ts') && !r.unknown.length, [...r.files].join(', ') + (r.unknown.length ? `; unknown: ${r.unknown.join('; ')}` : ''))
  } finally { rmSync(dir, { recursive: true, force: true }) }

  // fail open: a group the scan can't vouch for runs on any change
  const blind = reach.map((r, i) => (groups[i].name === 'shape' ? { ...r, unknown: ['computed import'] } : r))
  assert('select: a group with an import the scan can\'t follow always runs', runs(['docs/HARNESS.md'], blind).has('shape'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  selectChecks(assert)
  done('select checks passed')
}
