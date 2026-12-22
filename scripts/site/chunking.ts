/**
 * Fewer files a visit fetches (#794, the CDN budget): every file is one request to the CDN. The bundler splits the
 * code the views load later into one chunk per set of importers, and the boards and views share so much in so many
 * combinations that half of the 240 page chunks were under 1.5 kB gzipped: a card page fetched about 90 files cold.
 * Three groups put the code nearly every visit loads together into one file each:
 *  - `boot` (the page's first load): see `bootOf`;
 *  - `cards` (the page): the lazy modules two or more card views load (the board view, the card page, ALL, a category),
 *    and the board helpers `BOARD_SHARE` or more boards import. Every view that draws a card loads it. What the blog
 *    or the lab can reach too goes in its own part (`cards-blog-lab`, see `siblingKeys`), so a view loads two files.
 *  - `kit` (the sample worker): the board helpers `BOARD_SHARE` or more boards import, and the worker's own startup
 *    modules that boards import too (with a group in the build, the bundler no longer folds those into the worker's
 *    entry: four more files). The worker fetched each helper as its own file.
 * A view or board that uses part of a group loads all of it, a few kB more than it runs, in one file instead of ten.
 * Nothing is copied: each module still lives in one chunk.
 *
 * Left out of `cards` (and of `kit`, but for the startup modules above): first-load modules (`initial`: a group that pulled them in stopped the bundler merging
 * the shared first-load chunks, scripts/site/input-layer.ts; `boot` merges those itself), a board's own module (its loader names its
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
  // the worker: its startup modules that boards import, beside the board rule (see the header)
  const startup = o.views ? () => false : startupShared(graph)
  const initial = initialOf(graph), id = (p: string) => idOf(graph, p, o.cwd)
  const manifest = id(MANIFEST)
  const boards = manifest ? graph.getModuleInfo(manifest)!.dynamicallyImportedIds : []
  const apart = new Set(APART.map(id).filter((x): x is string => !!x).flatMap(x => [...closure(graph, x, initial)]))
  const stop = (m: string) => initial(m) || apart.has(m)
  const boardSet = new Set(boards)
  const byBoards = shares(graph, boards, stop)
  const byViews = o.views ? shares(graph, VIEWS.map(id).filter((x): x is string => !!x), stop) : new Map<string, number>()
  const member = (m: string) => startup(m) || (!stop(m) && !boardSet.has(m) && ((byViews.get(m) ?? 0) >= 2 || (byBoards.get(m) ?? 0) >= BOARD_SHARE))
  // The one way out of the group and back in is a board's module (first-load and the blog's modules import nothing
  // lazy, and a member's other imports are members): a member that imports a board which imports members would make
  // the two chunks import each other, and the board could run before the helpers it calls. Fail the build instead.
  const loops = boards.filter(b => graph.getModuleInfo(b)!.importers.some(member) && [...closure(graph, b, stop)].some(m => m !== b && member(m)))
  if (loops.length) throw new Error(`chunking: the ${o.name} group imports boards that import it back (${loops.map(b => b.replace(/^.*[\\/]src[\\/]/, 'src/')).join(', ')}): raise their helpers' BOARD_SHARE or keep the board out of the view`)
  // Split by the other pages that reach a member (the blog, the lab): a chunk one of them loads must hold only what it
  // reaches. Code only the site's page reaches may import the site's entry chunk, and a blog page that loaded it (its
  // theme menu needs `share`, which the views share too) would start the whole app there (#897).
  const pages = o.views ? siblingKeys(graph, o.cwd) : () => ''
  return (m: string): string | null => (member(m) ? o.name + pages(m) : null)
}

/** `-blog`, `-lab`, `-blog-lab` or `''`: the other pages (`SIBLINGS`) that reach a module by any import. A member's
 * imports are reached by at least the same pages, so a group only imports groups with more pages in their name, and
 * one a sibling loads never imports the site's entry. */
export function siblingKeys(graph: ModuleGraph, cwd = process.cwd()) {
  const sets = SIBLINGS.map(p => { const x = idOf(graph, p, cwd); return { name: p.replace(/\.html$/, ''), seen: x ? reach(graph, x) : new Set<string>() } })
  return (m: string) => sets.filter(s => s.seen.has(m)).map(s => `-${s.name}`).join('')
}

/** First-load modules some board reaches: they and their imports, never an entry. Downward closed, so the group that
 * holds them never imports the entry's chunk back. */
function startupShared(graph: ModuleGraph, cwd = process.cwd()) {
  const initial = initialOf(graph), manifest = idOf(graph, MANIFEST, cwd)
  const boards = manifest ? graph.getModuleInfo(manifest)!.dynamicallyImportedIds : []
  const reached = new Set(boards.flatMap(b => [...closure(graph, b, () => false)]))
  return (m: string) => initial(m) && reached.has(m) && !graph.getModuleInfo(m)?.isEntry
}

/** The site's page, and the pages that share first-load code with it (repo paths of the HTML entries). */
export const HOME = 'index.html', SIBLINGS = ['blog.html', 'lab.html'], LEGAL = ['privacy.html', 'terms.html']

/** Every module `root` reaches, by static and lazy imports. */
function reach(graph: ModuleGraph, root: string): Set<string> {
  const out = new Set<string>(), stack = [root]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    if (out.has(id)) continue
    const info = graph.getModuleInfo(id)
    if (!info) continue
    out.add(id)
    stack.push(...info.importedIds, ...info.dynamicallyImportedIds)
  }
  return out
}

/**
 * `boot`: the first-load modules of the site's page that the blog or the lab also reach. The bundler gave them one
 * chunk per set of pages that use them (React and the theme, analytics, the test-hook switch, the visit parser, the
 * busy switch): five files on every cold page view. In one file the site's page loads the same bytes, and the blog and
 * the lab a kB or two more. What the legal pages load stays apart (their small script needs only the preload helper).
 */
export function bootOf(graph: ModuleGraph, cwd = process.cwd()) {
  const id = (p: string) => idOf(graph, p, cwd)
  const home = id(HOME)
  if (!home) return () => null
  const first = closure(graph, home, () => false)
  const siblings = new Set(SIBLINGS.map(id).filter((x): x is string => !!x).flatMap(x => [...reach(graph, x)]))
  const legal = new Set(LEGAL.map(id).filter((x): x is string => !!x).flatMap(x => [...closure(graph, x, () => false)]))
  return (m: string): string | null => (first.has(m) && siblings.has(m) && !legal.has(m) && !graph.getModuleInfo(m)?.isEntry ? 'boot' : null)
}

/** One group for `codeSplitting.groups`, deciding from the build's graph on first use. Rolldown passes one context per
 * chunking pass, and the worker builds (one per worker) share these options, so the decision is kept per context. */
function group(name: string, decide: (ctx: ModuleGraph) => (id: string) => string | null) {
  const picks = new WeakMap<ModuleGraph, (id: string) => string | null>()
  const pickOf = (ctx: ModuleGraph) => picks.get(ctx) ?? picks.set(ctx, decide(ctx)).get(ctx)!
  return {
    debugName: name,
    name: (id: string, ctx: ModuleGraph) => pickOf(ctx)(id),
    includeDependenciesRecursively: false,
  }
}

/** The page build's groups. */
export const pageGroups = () => [group('boot', ctx => bootOf(ctx)), group('cards', ctx => grouping(ctx, { name: 'cards', views: true }))]
/** The sample worker's group (its files get the worker's `wk-` prefix). */
export const workerKitGroup = () => group('kit', ctx => grouping(ctx, { name: 'kit', views: false }))
