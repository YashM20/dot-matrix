/**
 * The chunk groups (#794, scripts/site/chunking.ts) on a small made-up graph, so the rule can't drift without a build:
 *  - a module two card views import joins `cards`; one only one view imports stays out; one the blog or the lab can
 *    reach too joins its own part (`cards-shared`), so a lab or blog page never loads code that imports the site's entry;
 *  - a helper `BOARD_SHARE` boards import joins, one fewer boards' helper stays out, and a board's own module stays out;
 *  - first-load modules stay out, even when the views share them, and so does what the blog index loads;
 *  - the worker's group takes the board rule, and the startup modules boards import (with their imports), never the entry;
 *  - a member that imports a board which imports members back fails the build.
 * The real build's result (files per page view) is pinned by scripts/site/requests.ts.
 * On its own: `pnpm exec tsx scripts/verify/chunking.ts`.
 */
import { resolve } from 'node:path'
import { checker, type Assert } from '../lib/check'
import { APART, BOARD_SHARE, MANIFEST, VIEWS, grouping, type ModuleGraph, type ModuleInfoLike } from '../site/chunking'

/** A graph from `from → [static imports]` (`lazy:` before a target makes it a lazy import) and the manifest's lazy
 * boards; ids are absolute as rolldown's are. */
function graph(edges: Record<string, string[]>, boards: string[], entries: string[]): ModuleGraph {
  const id = (p: string) => resolve(p)
  const mods = new Map<string, ModuleInfoLike & { importers: string[] }>()
  const get = (p: string) => mods.get(id(p)) ?? mods.set(id(p), { isEntry: entries.includes(p), importers: [], importedIds: [], dynamicallyImportedIds: [] }).get(id(p))!
  for (const [from, to] of Object.entries(edges)) {
    const m = get(from), lazy = to.filter(t => t.startsWith('lazy:')).map(t => t.slice(5)), eager = to.filter(t => !t.startsWith('lazy:'))
    m.importedIds = eager.map(id)
    m.dynamicallyImportedIds = lazy.map(id)
    for (const t of eager) get(t).importers.push(id(from))
    for (const t of lazy) get(t)
  }
  get(MANIFEST).dynamicallyImportedIds = boards.map(id)
  for (const b of boards) get(b)
  return { getModuleInfo: x => mods.get(x) ?? null }
}

export function chunkingChecks(assert: Assert) {
  const [board, page, all, cat] = VIEWS
  const boards = Array.from({ length: BOARD_SHARE }, (_, i) => `src/widgets/boards/b${i}.ts`)
  const edges: Record<string, string[]> = {
    'src/main.tsx': ['src/react.ts', MANIFEST, 'src/core.ts'],
    'src/core.ts': ['src/core-dep.ts'],
    'src/core-dep.ts': [],
    [board]: ['src/react.ts', 'src/card.ts', 'src/only-board.ts', 'src/app-only.ts'],
    [all]: ['src/card.ts', 'src/app-only.ts'],
    'src/app-only.ts': ['src/react.ts'],
    'lab.html': ['lazy:src/fig.ts'],
    'src/fig.ts': ['src/card.ts'],
    [page]: ['src/card.ts', 'src/posts.ts'],
    [cat]: [],
    [APART[0]]: ['src/posts.ts'],
    'src/card.ts': ['src/react.ts', 'src/card-dep.ts'],
    'src/card-dep.ts': [],
    'src/only-board.ts': [],
    'src/posts.ts': [],
    'src/helper.ts': [],
    'src/rare.ts': [],
  }
  boards.forEach((b, i) => { edges[b] = ['src/helper.ts', ...(i ? [] : ['src/rare.ts', 'src/core.ts'])] })
  const g = graph(edges, boards, ['src/main.tsx', 'blog.html', 'lab.html'])
  const cards = grouping(g, { name: 'cards', views: true })
  const kit = grouping(g, { name: 'kit', views: false })
  const at = (pick: (id: string) => string | null, p: string) => pick(resolve(p))
  assert('chunking: a module two card views import joins cards, and so do its imports', at(cards, 'src/app-only.ts') === 'cards' && at(cards, 'src/card-dep.ts') === 'cards-shared')
  assert('chunking: what the lab reaches too goes in its own part, so a lab page never loads code that imports the site entry (#897)', at(cards, 'src/card.ts') === 'cards-shared' && at(cards, 'src/fig.ts') === null)
  assert('chunking: a module one view imports stays out', at(cards, 'src/only-board.ts') === null)
  assert('chunking: first-load modules stay out, even when the views share them', at(cards, 'src/react.ts') === null && at(cards, MANIFEST) === null)
  assert("chunking: what the blog index loads stays out (a post list doesn't fetch the card runtime)", at(cards, 'src/posts.ts') === null)
  assert(`chunking: a helper ${BOARD_SHARE} boards import joins, one board's helper and a board's own module stay out`, at(cards, 'src/helper.ts') === 'cards' && at(cards, 'src/rare.ts') === null && at(cards, boards[0]) === null)
  assert("chunking: the worker's group takes the board rule, not the views'", at(kit, 'src/helper.ts') === 'kit' && at(kit, 'src/card.ts') === null)
  assert("chunking: the worker's group takes the startup modules a board imports, with their imports, and never the entry", at(kit, 'src/core.ts') === 'kit' && at(kit, 'src/core-dep.ts') === 'kit' && at(kit, 'src/react.ts') === null && at(kit, 'src/main.tsx') === null)
  assert('chunking: the page groups leave those startup modules to the bundler', at(cards, 'src/core.ts') === null)
  // a member importing a board that imports members back: the two chunks would import each other
  const loop = graph({ ...edges, 'src/card.ts': ['src/react.ts', 'src/card-dep.ts', boards[1]] }, boards, ['src/main.tsx'])
  let threw = ''
  try { grouping(loop, { name: 'cards', views: true }) } catch (e) { threw = (e as Error).message }
  assert('chunking: a member that imports a board which imports the group back fails the build', /imports boards that import it back/.test(threw) && threw.includes('b1.ts'), threw || 'no error')
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/chunking.ts')) {
  const { assert, done } = checker('chunking')
  chunkingChecks(assert)
  done('chunking: all checks passed')
}
