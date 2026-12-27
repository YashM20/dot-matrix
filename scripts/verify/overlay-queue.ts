/**
 * Control overlay turns (#794, src/components/overlayQueue.ts) for `pnpm verify`: a board's control overlays (the
 * a11y buttons and ranges and the hit pads) mount one card per task, cards near the screen first and on screen before
 * the margin; every other card's overlay mounts in idle time, one per idle callback in page order, so the keyboard and
 * screen readers reach every card without a scroll; on a page that is never idle every card still mounts by its
 * deadline (`IDLE_TIMEOUT_MS` from its request), one per task, not one deadline after another; each card is granted
 * once; an unmounted card frees its turn. The page is fake (rectangles, a task queue, an idle queue with timeouts and a
 * timer list), so it runs in Node. Then the input layer
 * (src/components/InteractiveCanvas.tsx) mounts the overlay only through its turn, with the turn's state outside the
 * card, so a turn never re-renders the card. On its own: `npx tsx scripts/verify/overlay-queue.ts`.
 */
import { readFileSync } from 'node:fs'
import type { Sight } from '../../src/components/firstDraw'
import { IDLE_TIMEOUT_MS, createOverlayQueue } from '../../src/components/overlayQueue'
import { checker, type Assert } from '../lib/check'

/** A phone: an 823 px viewport, cards 400 px apart from y = 300, near = half a screen beyond it. */
const VIEW = 823, NEAR_PX = VIEW / 2
function fakePage() {
  const tasks: (() => void)[] = [], idles: { at: number; fn: () => void }[] = [], timers: { at: number; fn: () => void }[] = []
  const reports = new Map<Element, (s: Sight) => void>(), tops = new Map<Element, number>()
  let scroll = 0, now = 0
  const sight = (el: Element): Sight => {
    const top = tops.get(el)! - scroll, bottom = top + 360
    return { near: bottom > -NEAR_PX && top < VIEW + NEAR_PX, seen: bottom > 0 && top < VIEW }
  }
  const q = createOverlayQueue({
    observe: (el, report) => { reports.set(el, report); report(sight(el)); return () => reports.delete(el) },
    post: fn => { tasks.push(fn) },
    later: (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return () => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1) } },
    // requestIdleCallback with a timeout: an idle moment runs it, or the clock reaching `at`
    idle: (fn, timeout) => { const t = { at: now + timeout, fn }; idles.push(t); return () => { const i = idles.indexOf(t); if (i >= 0) idles.splice(i, 1) } },
    now: () => now,
  })
  const card = (i: number) => { const el = { id: i } as unknown as Element; tops.set(el, 300 + i * 400); return el }
  return {
    q, card, reports,
    /** Run one task; returns how many cards it granted. */
    task(granted: number[]) { const before = granted.length; tasks.shift()?.(); return granted.length - before },
    /** Run one idle callback; returns how many cards it granted. */
    idle(granted: number[]) { const before = granted.length; idles.shift()?.fn(); return granted.length - before },
    get pending() { return tasks.length },
    get idling() { return idles.length },
    scrollTo(y: number) { scroll = y; for (const [el, report] of reports) report(sight(el)) },
    advance(ms: number) {
      now += ms
      for (const t of timers.filter(t => t.at <= now)) { timers.splice(timers.indexOf(t), 1); t.fn() }
      for (const t of idles.filter(t => t.at <= now)) { idles.splice(idles.indexOf(t), 1); t.fn() }
    },
  }
}

export function overlayQueueChecks(assert: Assert) {
  // /desk/ on a phone: twelve interactive cards ask at once; each granted overlay reports back after its first frame
  {
    const page = fakePage(), granted: number[] = [], els = Array.from({ length: 12 }, (_, i) => page.card(i))
    els.forEach((el, i) => page.q.request(el, () => granted.push(i)))
    let most = 0, tasks = 0
    while (page.pending && tasks < 100) {
      tasks++
      most = Math.max(most, page.task(granted))
      if (granted.length) page.q.done(els[granted[granted.length - 1]])
    }
    assert('overlay turns: at most one card mounts its overlay per task', most === 1, `most ${most} in ${tasks} tasks`)
    assert('overlay turns: the cards near the screen mount first, in page order (3 of 12)', granted.join() === '0,1,2', granted.join())
    // the rest: one per idle callback, in page order, with no scroll
    let mostIdle = 0, idles = 0
    while (page.idling && idles < 100) { idles++; mostIdle = Math.max(mostIdle, page.idle(granted)) }
    assert('overlay turns: every other card mounts in idle time, one per idle callback, in page order, without a scroll',
      mostIdle === 1 && granted.join() === '0,1,2,3,4,5,6,7,8,9,10,11', `${granted.join()} (most ${mostIdle} per callback)`)
    assert('overlay turns: a card granted in idle time is no longer watched for the screen', page.reports.size === 0, `${page.reports.size} still watched`)
    // a scroll after every card mounted grants nothing twice
    page.scrollTo(3000)
    while (page.pending && tasks < 200) { tasks++; page.task(granted) }
    assert('overlay turns: each card is granted once', granted.length === 12 && new Set(granted).size === 12, granted.join())
  }
  // a page that is never idle (live cards on a slow phone): the near cards go as before; the rest wait for idle time
  // until their deadline, then go one per task, so the last one mounts a few tasks after the deadline, not 9 deadlines on
  {
    const page = fakePage(), granted: number[] = [], els = Array.from({ length: 12 }, (_, i) => page.card(i))
    els.forEach((el, i) => page.q.request(el, () => granted.push(i)))
    while (page.pending) { page.task(granted); if (granted.length) page.q.done(els[granted[granted.length - 1]]) }
    page.advance(IDLE_TIMEOUT_MS - 1)
    const early = granted.length
    page.advance(1)
    let most = 0, tasks = 0
    while (page.pending && tasks < 100) { tasks++; most = Math.max(most, page.task(granted)) }
    assert('overlay turns: on a page that is never idle every card mounts by its deadline, one per task after it',
      early === 3 && granted.join() === '0,1,2,3,4,5,6,7,8,9,10,11' && most === 1 && page.idling === 0,
      `${early} before the deadline, then ${granted.join()} in ${tasks} tasks (most ${most}), ${page.idling} idle left`)
  }
  // a card in the margin asked first, a card on screen second: the one on screen goes first
  {
    const page = fakePage(), granted: number[] = [], margin = page.card(2), seen = page.card(0)
    page.q.request(margin, () => granted.push(2)); page.q.request(seen, () => granted.push(0))
    page.task(granted); page.q.done(seen); page.task(granted)
    assert('overlay turns: a card on screen mounts before an earlier card in the margin', granted.join() === '0,2', granted.join())
  }
  // an idle moment before the screen is measured: the first card in page order goes, and the screen does not grant it again
  {
    const page = fakePage(), granted: number[] = [], a = page.card(0), b = page.card(1)
    page.q.request(a, () => granted.push(0)); page.q.request(b, () => granted.push(1))
    page.idle(granted)
    while (page.pending) { page.task(granted); if (granted.length) page.q.done([a, b][granted[granted.length - 1]]) }
    assert('overlay turns: an idle grant and a screen grant never mount the same card twice', granted.join() === '0,1', granted.join())
  }
  // a card that unmounts before its turn is never granted and leaves no idle callback behind; a granted card that never
  // reports back frees its turn after the stuck timeout
  {
    const page = fakePage(), granted: number[] = [], gone = page.card(5), far = page.card(9)
    const cancel = page.q.request(gone, () => granted.push(5))
    cancel()
    while (page.pending) page.task(granted)
    assert('overlay turns: an unmounted card is never granted and leaves no idle callback', granted.length === 0 && page.idling === 0, `${granted.join()} / ${page.idling} idle`)
    page.q.request(far, () => granted.push(9))
    const stuck = page.card(0), next = page.card(1)
    page.q.request(stuck, () => granted.push(0)); page.q.request(next, () => granted.push(1))
    page.task(granted)
    page.task(granted)
    const held = granted.join()
    page.advance(1000)
    while (page.pending) page.task(granted)
    assert('overlay turns: a card that never reports back frees its turn', held === '0' && granted.join() === '0,1', `${held} then ${granted.join()}`)
  }

  // the input layer mounts the overlay only through its turn, and the turn's state lives outside the card
  const src = readFileSync('src/components/InteractiveCanvas.tsx', 'utf8')
  const card = src.slice(src.indexOf('export function InteractiveCanvas'), src.indexOf('function LaterOverlay'))
  const later = src.slice(src.indexOf('function LaterOverlay'))
  assert('overlay turns: InteractiveCanvas mounts ControlOverlay only through LaterOverlay, which waits for overlayTurns()',
    !card.includes('<ControlOverlay') && card.includes('<LaterOverlay') && /overlayTurns\(\)\.request\(/.test(later) && /shown \? <ControlOverlay/.test(later) && /overlayTurns\(\)\.done\(/.test(later))
  assert('overlay turns: the card itself holds no turn state, so a turn re-renders only the overlay', !/useState\(/.test(card))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/overlay-queue.ts')) {
  const { assert, done } = checker('overlay turns')
  overlayQueueChecks(assert)
  done('overlay turns: all checks passed')
}
