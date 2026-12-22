/**
 * Fewer lazy chunks (#794, the CDN budget): every file is one request to the CDN, and the bundler split the code the
 * views load later (a board, a card page, ALL) into about 240 chunks, half of them under 1.5 kB gzipped. A card page
 * fetched about 40 files. This group takes the lazy modules two or more views share and splits them by which views load
 * them (`entriesAware`), as the bundler does on its own, then merges each part under `MERGE_BELOW` bytes of source into
 * the part whose set of views is closest. A view may then load a few kB it doesn't run, in a handful of files instead of
 * thirty. Nothing is copied: each module still lives in one chunk.
 *
 * First-load modules stay out: `initial` leaves them to the bundler, and so does `includeDependenciesRecursively: false`
 * (on, it pulls a lazy module's first-load imports into the group too). A group that held them stopped the bundler
 * merging the shared first-load chunks, and first load went from 10 files to 20 (scripts/site/input-layer.ts). Kept apart from vite.config.ts so the
 * rule is read in one place; scripts/verify/chunking.ts checks `initial` on a small graph.
 */

/** The bits of rolldown's chunking context the group reads. */
export interface ModuleGraph { getModuleInfo(id: string): { isEntry: boolean; importers: readonly string[] } | null }

/** Source bytes (before minifying) under which a part merges into its neighbour. */
export const MERGE_BELOW = 12_000

/** `initial(id)`: the module runs when a page starts, so an entry reaches it by static imports alone. */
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

/** The group for `build.rolldownOptions.output.codeSplitting.groups`. */
export function lazyShared(mergeBelow = MERGE_BELOW) {
  let initial: ((id: string) => boolean) | undefined
  return {
    name: (id: string, ctx: ModuleGraph) => ((initial ??= initialOf(ctx))(id) ? null : 'shared'),
    debugName: 'lazy-shared',
    minShareCount: 2,
    // a captured module's imports stay where the bundler puts them: on by default, it would pull first-load modules
    // (React, the theme) out of the entry into these chunks
    includeDependenciesRecursively: false,
    entriesAware: true,
    entriesAwareMergeThreshold: mergeBelow,
  }
}
