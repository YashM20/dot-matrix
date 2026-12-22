/**
 * The cards' entrance delays on one shared timer (#794, src/components/enterTimer.ts). A grid's cards each set a
 * timeout for their stagger and cleared it as they unmounted: 4 to 11 ms of `clearTimeout` traced at 4x in the tap
 * that opened a card from ALL. Checks, on a fake clock:
 *  - cards due together share one timeout and run in the order they asked;
 *  - a cancel clears nothing and the card never runs; a timeout left with nothing due runs empty;
 *  - a board's stagger keeps its times: each card runs at its own delay, one timeout set at a time;
 *  - an earlier card than the timeout set gets its own, and a card asking from inside a run is served;
 *  - DotCanvas waits for its entrance on this timer, with no timeout of its own.
 * Main fails it. On its own: `pnpm exec tsx scripts/verify/enter-timer.ts`.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'

export async function enterTimerChecks(assert: Assert) {
  const { sharedDelays } = await import('../../src/components/enterTimer')
  /** A fake clock: `set` queues a timeout, `to(t)` runs every timeout due by `t` in time order. */
  const fake = () => {
    let now = 0
    const timers: { at: number; fn: () => void }[] = []
    const clock = { now: () => now, set: (fn: () => void, ms: number) => timers.push({ at: now + ms, fn }) }
    const to = (t: number) => {
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers[0]
        if (!next || next.at > t) break
        timers.shift(); now = next.at; next.fn()
      }
      now = t
    }
    return { clock, to, timers, set: () => timers.length }
  }

  // a grid: a dozen cards at 0 ms
  {
    const f = fake(), after = sharedDelays(f.clock), ran: number[] = []
    let sets = 0
    const set = f.clock.set; f.clock.set = (fn, ms) => { sets++; return set(fn, ms) }
    for (let i = 0; i < 12; i++) after(0, () => ran.push(i))
    assert('enter-timer: twelve cards due together set one timeout', sets === 1, `${sets}`)
    f.to(1)
    assert('enter-timer: they run in the order they asked', ran.join() === [...Array(12).keys()].join(), ran.join())
  }
  // cancel: nothing cleared, the card never runs, the timeout runs empty
  {
    const f = fake(), after = sharedDelays(f.clock), ran: string[] = []
    const cancels = ['a', 'b', 'c'].map(k => after(0, () => ran.push(k)))
    cancels[1]!(); cancels[0]!(); cancels[2]!()
    f.to(5)
    assert('enter-timer: cancelled cards never run, and the empty timeout does nothing', ran.length === 0 && f.timers.length === 0, ran.join())
    after(0, () => ran.push('d')); f.to(10)
    assert('enter-timer: a card after an empty run is still served', ran.join() === 'd', ran.join())
  }
  // a board's stagger: each at its own delay
  {
    const f = fake(), after = sharedDelays(f.clock), ran: [string, number][] = []
    const at = (k: string) => () => ran.push([k, f.clock.now()])
    after(80, at('c')); after(0, at('a')); after(40, at('b')); after(40, at('b2'))
    f.to(200)
    assert('enter-timer: a stagger runs each card at its own delay', JSON.stringify(ran) === JSON.stringify([['a', 0], ['b', 40], ['b2', 40], ['c', 80]]), JSON.stringify(ran))
    assert('enter-timer: one timeout is set at a time after the first run', f.timers.length === 0)
  }
  // an earlier card than the timeout set, and a card asking from inside a run
  {
    const f = fake(), after = sharedDelays(f.clock), ran: [string, number][] = []
    after(100, () => ran.push(['late', f.clock.now()]))
    after(10, () => { ran.push(['early', f.clock.now()]); after(0, () => ran.push(['inner', f.clock.now()])) })
    f.to(300)
    assert('enter-timer: an earlier card runs on time, before the later one; a card asked for inside a run is served',
      JSON.stringify(ran) === JSON.stringify([['early', 10], ['inner', 10], ['late', 100]]), JSON.stringify(ran))
  }
  // a cancel from inside a run: the cancelled card does not run
  {
    const f = fake(), after = sharedDelays(f.clock), ran: string[] = []
    let cancelB = () => {}
    after(0, () => { ran.push('a'); cancelB() })
    cancelB = after(0, () => ran.push('b'))
    f.to(1)
    assert('enter-timer: a card cancelled by an earlier one in the same run does not run', ran.join() === 'a', ran.join())
  }

  const canvas = readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8')
  assert('enter-timer: DotCanvas waits for its entrance on the shared timer, with no timeout of its own',
    /afterDelay\(enterSpec\.delay/.test(canvas) && !/setTimeout\(\(\) => setDelayed/.test(canvas))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/enter-timer.ts')) {
  const { assert, done } = checker('enter-timer')
  await enterTimerChecks(assert)
  done('enter-timer: all checks passed')
}
