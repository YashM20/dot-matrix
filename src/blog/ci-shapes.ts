/**
 * The faster-ci figures' sizes (#554) and the card-pages post's LCP figure (#654), small enough for the post's own
 * chunk: each figure's title and its grid, wide and narrow, as `ci-figures.ts` draws them (`scripts/verify/blog-posts.ts`
 * checks they agree). `CiShell` sizes the figure's box from them before anything draws.
 */
export type CiFigureId = 'ci-before-after' | 'probe-shards' | 'ci-timeline' | 'lcp-by-pr'
/** Below this stage width (px) a figure draws its narrow layout; blog.css's `@container ci` query uses the same number. */
export const NARROW_BELOW = 480
/** Each figure's title and its grid, cols × rows, wide and narrow. */
export const CI_SHAPES: Record<CiFigureId, { title: string; wide: [number, number]; narrow: [number, number] }> = {
  'ci-before-after': { title: 'WALL TIME PER WORKFLOW', wide: [224, 141], narrow: [126, 141] },
  'probe-shards': { title: 'WHEN THE PROBE SHARDS FINISH', wide: [224, 68], narrow: [126, 68] },
  'ci-timeline': { title: 'CI JOBS ON ONE TIME AXIS', wide: [224, 178], narrow: [126, 178] },
  'lcp-by-pr': { title: 'POND-KOI LCP ON A PHONE, PR BY PR', wide: [224, 117], narrow: [126, 117] },
}
