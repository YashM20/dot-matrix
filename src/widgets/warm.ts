/**
 * Bounded warm-up helpers for heavy cards (#778, #781): split simulation lead-ins and lazy table builds into small
 * slices over macrotasks so no single task holds the main thread past the mobile long-task threshold on first draw.
 * Pure with respect to `layers()`: skipping warm-up (goldens, exports, Node checks) produces the exact same frame.
 */
import { simAtStep, simLoop, simStep, type Sim } from '../engine/sim/sim'

let poster: ((fn: () => void) => void) | undefined
function postTask(fn: () => void): void {
  if (!poster) {
    if (typeof MessageChannel === 'undefined') poster = f => { setTimeout(f, 0) }
    else {
      const ch = new MessageChannel(), q: (() => void)[] = []
      ch.port1.onmessage = () => q.shift()?.()
      poster = f => { q.push(f); ch.port2.postMessage(0) }
    }
  }
  poster(fn)
}

export type WarmRunner = ((done: () => void) => () => void) & { step: () => boolean }

/** Wrap a bounded slice stepper into a cancellable macrotask runner for `WidgetPreset.prepare`. */
export function runWarm(step: () => boolean): WarmRunner {
  const run = ((done: () => void) => {
    let on = true
    const next = () => { if (on) { if (step()) postTask(next); else done() } }
    postTask(next)
    return () => { on = false }
  }) as WarmRunner
  run.step = step
  return run
}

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
 * Runner for `WidgetPreset.prepare`: advances `sim` toward `target` (default the loop start `lead / dt`) in slices of
 * at most `chunk` steps, returning undefined once the target is already reached or checkpointed.
 */
export function warmSim(sim: Sim, chunk: number, targetT?: number): WarmRunner | undefined {
  const target = targetT !== undefined ? simStep(sim, targetT) : simLoop(sim)[0]
  if (target <= 0 || sim.checkpoints.has(target) || sim.head.n >= target) return undefined
  return runWarm(() => {
    if (sim.checkpoints.has(target) || sim.head.n >= target) return false
    simAtStep(sim, Math.min(target, sim.head.n + chunk))
    return sim.head.n < target && !sim.checkpoints.has(target)
  })
}
