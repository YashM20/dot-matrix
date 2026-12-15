/**
 * scripts/site/perf-compare.ts in the probes workflow: one exclusive row a slice, so each slice has a runner to itself
 * and fits its shard's time box. On demand only (`onDemand`): `probes=all`, the nightly run and PR pushes leave them
 * out; dispatch `-f probes=perf-compare` (the group) or one slice by name. `secs` are estimates until CI measures them.
 */
import type { Probe } from './probe-list'

const SLICES: [slice: string, secs: number][] = [
  ['menus', 270], ['menus-all', 330], ['menus-card', 300], ['open', 270], ['back', 230], ['scroll', 280], ['blog', 150], ['frames', 250], ['load-a', 260], ['load-b', 260],
]

export const PERF_COMPARE: Probe[] = SLICES.map(([slice, secs]) => ({
  name: `perf-compare-${slice}`, group: 'perf-compare', secs, exclusive: true, onDemand: true, timeoutMin: 8,
  args: ['scripts/site/perf-compare.ts', '$BASE', '--only', slice],
}))
