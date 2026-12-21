/**
 * The macrotask slices behind the warm-ups (`./warm.ts`, #778, #781) and DotCanvas's banded first frame (#794): one
 * small step per task, posted on a MessageChannel (a timer where there is none), so no task holds the main thread past
 * the long-task line. Kept apart from `./warm.ts`, whose sim helpers first-load code doesn't need.
 */
let poster: ((fn: () => void) => void) | undefined
export function postTask(fn: () => void): void {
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

/**
 * Steps a clock-chasing warm-up may leave to the first live draw (#794): the clock moves a step or so in the render
 * between the warm-up's last slice and that draw, and a re-warm for each such step would only bounce the card.
 */
export const WARM_SLACK = 2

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
 * Like `runWarm`, but each task calls `step` (one small slice, true while slices remain) until about `ms` have gone
 * or `max` slices have run (#781): the budget follows the device's speed, so a task stays under the 50 ms long-task
 * line at 4× CPU however fast each slice turns out to be on it.
 */
export function warmSlices(step: () => boolean, ms = 4, max = Infinity): WarmRunner {
  return runWarm(() => {
    const end = performance.now() + ms
    for (let n = 1; step(); n++) if (n >= max || performance.now() >= end) return true
    return false
  })
}

