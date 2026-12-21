/**
 * Bounded warm-up helpers for heavy cards (#778, #781): split simulation lead-ins and lazy table builds into small
 * slices over macrotasks so no single task holds the main thread past the mobile long-task threshold on first draw.
 * Pure with respect to `layers()`: skipping warm-up (goldens, exports, Node checks) produces the exact same frame.
 */
import { simAtStep, simLoop, simStep, type Sim } from '../engine/sim/sim'
import { runWarm, WARM_SLACK, type WarmRunner } from './slices'

export { runWarm, warmSlices, type WarmRunner } from './slices'

/**
 * Run a sequence of steppers (each does at most one slice and returns true while it has more work) over macrotasks.
 * Returns undefined when the list is empty.
 */
export function warmChain(steps: readonly (() => boolean)[]): WarmRunner | undefined {
  if (!steps.length) return undefined
  let i = 0
  return runWarm(() => {
    if (i >= steps.length) return false
    if (!steps[i]()) i++
    return i < steps.length
  })
}

/**
 * Runner for `WidgetPreset.prepare`: advances `sim` toward a target step in slices of at most `chunk` steps, returning
 * undefined once it is there (or checkpointed). The target is the loop start `lead / dt` by default, the step of
 * `target` seconds, or, given a function (`prepare`'s `at`, #794), the step of the board time it reads. That one is read
 * again on every slice, so a clock that moves while the card warms is chased, and the first live draw finds the run
 * where it asks for it. A run past its target (the loop wrapped meanwhile) counts as warm: the draw rewinds to a
 * checkpoint, at most `every` steps back.
 */
export function warmSim(sim: Sim, chunk: number, target?: number | (() => number)): WarmRunner | undefined {
  const fixed = typeof target === 'number' ? simStep(sim, target) : simLoop(sim)[0]
  const goal = typeof target === 'function' ? () => simStep(sim, target()) : () => fixed
  const there = (n: number, slack = 0) => n <= 0 || sim.checkpoints.has(n) || sim.head.n >= n - slack
  if (there(goal(), typeof target === 'function' ? WARM_SLACK : 0)) return undefined
  return runWarm(() => {
    const n = goal()
    if (there(n)) return false
    simAtStep(sim, Math.min(n, sim.head.n + chunk))
    return !there(goal())
  })
}
