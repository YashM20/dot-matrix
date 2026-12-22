/**
 * The cards' entrance delays on one shared timer (#794). Each card used to set a timeout of its own for its stagger
 * and clear it as it unmounted. A grid's cards (ALL's, a category page's) all wait 0 ms, so a dozen timers fired in a
 * row, and a page tearing its grid down cleared one per card: 4 to 11 ms of `clearTimeout` traced at 4x in the tap
 * that opened a card from ALL.
 *
 * Here, cards due at the same time share one timeout, which runs them in the order they asked. A cancel only forgets
 * the card: a timeout left with nothing due runs empty, which costs less than clearing it. A card that asks for an
 * earlier time than any timeout set gets a timeout of its own; each run sets the next one.
 */

interface Job { at: number; run: () => void }

/** The timer calls, swappable so a Node check can drive them (scripts/verify/enter-timer.ts). */
export interface Clock { now: () => number; set: (fn: () => void, ms: number) => unknown }
const browser: Clock = { now: () => performance.now(), set: (fn, ms) => setTimeout(fn, ms) }

/** A shared delay timer: `after(ms, fn)` runs `fn` once `ms` have passed and returns its cancel. */
export function sharedDelays(clock: Clock = browser) {
  const jobs = new Set<Job>(), armed = new Set<number>()
  const arm = () => {
    let next = Infinity
    for (const j of jobs) if (j.at < next) next = j.at
    if (next === Infinity) return
    for (const at of armed) if (at <= next) return
    armed.add(next)
    clock.set(() => { armed.delete(next); fire() }, Math.max(0, next - clock.now()))
  }
  const fire = () => {
    // a timeout may land a fraction early against performance.now(): count what is due within a millisecond
    const t = clock.now() + 1
    for (const j of [...jobs]) if (j.at <= t && jobs.delete(j)) j.run()
    arm()
  }
  return (ms: number, run: () => void): (() => void) => {
    const job = { at: clock.now() + Math.max(0, ms), run }
    jobs.add(job)
    arm()
    return () => { jobs.delete(job) }
  }
}

/** The page's shared entrance delays (DotCanvas's `enter.delay`). */
export const afterDelay = sharedDelays()
