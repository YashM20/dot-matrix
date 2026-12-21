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

type Host = { scheduler?: { yield?: () => Promise<void> }; navigator?: { scheduling?: { isInputPending?: () => boolean } } }
/**
 * Like `postTask`, but ahead of the page's other queued work: a `scheduler.yield()` continuation. A card alone on its card
 * page warms up this way (#794): React's render passes for the rest of the page went between its slices, so the card
 * showed after them. While input is waiting (`isInputPending`), or where there is no `scheduler.yield`, it's a plain task,
 * so a key or a tap and the paint after it never wait behind a slice.
 */
export function postAhead(fn: () => void): void {
  const g = globalThis as Host
  if (g.scheduler?.yield && !g.navigator?.scheduling?.isInputPending?.()) void g.scheduler.yield().then(fn)
  else postTask(fn)
}

/** A warm-up's runner: `run(done, ahead)` starts it (`ahead`: its slices go before other queued work, `postAhead`). */
export type WarmRunner = ((done: () => void, ahead?: boolean) => () => void) & { step: () => boolean }

/** Wrap a bounded slice stepper into a cancellable macrotask runner for `WidgetPreset.prepare`. */
export function runWarm(step: () => boolean): WarmRunner {
  const run = ((done: () => void, ahead = false) => {
    const post = ahead ? postAhead : postTask
    let on = true
    const next = () => { if (on) { if (step()) post(next); else done() } }
    post(next)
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

