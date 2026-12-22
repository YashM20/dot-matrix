/**
 * Fewer files a visit fetches (#794, the CDN budget): every file is one request to the CDN. The bundler splits the
 * code the views load later into one chunk per set of importers, and the boards and views share so much in so many
 * combinations that half of the 240 page chunks were under 1.5 kB gzipped: a card page fetched about 90 files cold.
 * Two groups put the code nearly every visit loads together into one file each:
 *  - `cards` (the page): the lazy modules two or more card views load (the board view, the card page, ALL, a category),
 *    and the board helpers `BOARD_SHARE` or more boards import. Every view that draws a card loads it.
 *  - `kit` (the sample worker): the board helpers `BOARD_SHARE` or more boards import. The worker fetched each as its own file.
 * A view or board that uses part of a group loads all of it, a few kB more than it runs, in one file instead of ten.
 * Nothing is copied: each module still lives in one chunk.
 *
 * Left out: first-load modules (`initial`, they stay in the entry's chunks: a group that held them stopped the bundler
 * merging the shared first-load chunks, scripts/site/input-layer.ts), a board's own module (its loader names its
 * chunk), and what the blog index loads (a post list shouldn't fetch the card runtime). `includeDependenciesRecursively:
 * false` keeps a module's first-load imports where the bundler puts them; the groups are closed under their other
 * imports by construction. The command layer's idle chunks stay apart: they are staged across idle turns so their
 * evaluation never piles into one long task. scripts/verify/chunking.ts checks the rule on a small graph.
 */
import { resolve } from 'node:path'

/** What the groups read of rolldown's chunking context. */
export interface ModuleInfoLike { isEntry: boolean; importers: readonly string[]; importedIds: readonly string[]; dynamicallyImportedIds: readonly string[] }
export interface ModuleGraph { getModuleInfo(id: string): ModuleInfoLike | null }

/** A board helper goes in its group when at least this many boards import it. */
export const BOARD_SHARE = 10
/** The card views, and the module whose lazy imports are the boards (repo paths). */
export const VIEWS = ['src/components/Board.tsx', 'src/components/widget/WidgetPage.tsx', 'src/components/browse/Browse.tsx', 'src/components/browse/Category.tsx']
export const MANIFEST = 'src/widgets/manifest.ts'
/** Lazy roots whose static imports stay out of the groups: the blog index's page. */
export const APART = ['src/blog/app.tsx']

/** `initial(id)`: an entry reaches the module by static imports alone, so it runs when a page starts. */
export function initialOf(graph: ModuleGraph) {
  const seen = new Map<string, boolean>()
  const initial = (id: string): boolean => {
    const known = seen.get(id)
    if (known !== undefined) return known
    seen.set(id, false) // a cycle is settled by its other importers
    const info = graph.getModuleInfo(id)
    const yes = !!info && (info.isEntry || info.importers.some(initial))
    seen.set(id, yes)
    return yes
  }
  return initial
}

/** The modules `root` reaches by static imports, `root` too, minus `stop`. */
export function closure(graph: ModuleGraph, root: string, stop: (id: string) => boolean): Set<string> {
  const out = new Set<string>(), stack = [root]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (out.has(id) || stop(id)) continue
    const info = graph.getModuleInfo(id)
    if (!info) continue
    out.add(id)
    stack.push(...info.importedIds)
  }
  return out
}

/** How many of `roots`' closures hold each module. */
function shares(graph: ModuleGraph, roots: readonly string[], stop: (id: string) => boolean) {
  const n = new Map<string, number>()
  for (const r of roots) for (const id of closure(graph, r, stop)) n.set(id, (n.get(id) ?? 0) + 1)
  return n
}

/** The graph's id of a repo path: ids are absolute, with the platform's separators or forward slashes. */
const idOf = (graph: ModuleGraph, path: string, cwd = process.cwd()) => {
  const abs = resolve(cwd, path)
  return [abs, abs.replace(/\\/g, '/')].find(id => graph.getModuleInfo(id))
}

/**
 * Which group a module joins (`null`: left to the bundler), worked out once per build from the first module asked
 * about. `views` adds the card-view rule (the page build); the worker build has the board rule only.
 */
export function grouping(graph: ModuleGraph, o: { name: string; views: boolean; cwd?: string }) {
  const initial = initialOf(graph), id = (p: string) => idOf(graph, p, o.cwd)
  const manifest = id(MANIFEST)
  const boards = manifest ? graph.getModuleInfo(manifest)!.dynamicallyImportedIds : []
  const apart = new Set(APART.map(id).filter((x): x is string => !!x).flatMap(x => [...closure(graph, x, initial)]))
  const stop = (m: string) => initial(m) || apart.has(m)
  const boardSet = new Set(boards)
  const byBoards = shares(graph, boards, stop)
  const byViews = o.views ? shares(graph, VIEWS.map(id).filter((x): x is string => !!x), stop) : new Map<string, number>()
  const member = (m: string) => !stop(m) && !boardSet.has(m) && ((byViews.get(m) ?? 0) >= 2 || (byBoards.get(m) ?? 0) >= BOARD_SHARE)
  // The one way out of the group and back in is a board's module (first-load and the blog's modules import nothing
  // lazy, and a member's other imports are members): a member that imports a board which imports members would make
  // the two chunks import each other, and the board could run before the helpers it calls. Fail the build instead.
  const loops = boards.filter(b => graph.getModuleInfo(b)!.importers.some(member) && [...closure(graph, b, stop)].some(m => m !== b && member(m)))
  if (loops.length) throw new Error(`chunking: the ${o.name} group imports boards that import it back (${loops.map(b => b.replace(/^.*[\\/]src[\\/]/, 'src/')).join(', ')}): raise their helpers' BOARD_SHARE or keep the board out of the view`)
  return (m: string): string | null => (member(m) ? o.name : null)
}

/** One group for `codeSplitting.groups`, deciding from the build's graph on first use. Rolldown passes one context per
 * chunking pass, and the worker builds (one per worker) share these options, so the decision is kept per context. */
function group(name: string, views: boolean) {
  const picks = new WeakMap<ModuleGraph, (id: string) => string | null>()
  const pickOf = (ctx: ModuleGraph) => picks.get(ctx) ?? picks.set(ctx, grouping(ctx, { name, views })).get(ctx)!
  return {
    debugName: name,
    name: (id: string, ctx: ModuleGraph) => pickOf(ctx)(id),
    includeDependenciesRecursively: false,
  }
}

/** The page build's group. */
export const cardsGroup = () => group('cards', true)
/** The sample worker's group (its files get the worker's `wk-` prefix). */
export const workerKitGroup = () => group('kit', false)
