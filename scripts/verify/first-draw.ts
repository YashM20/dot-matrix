/**
 * First-draw queue checks (#312, src/components/firstDraw.ts) for `pnpm verify`: on a phone-sized fake page, one grid
 * card samples its first frame per task, cards on screen go before cards in the margin, cards far down the page wait
 * for a scroll, a card that never reports back or unmounts frees its turn, a ready card draws while another card warms
 * up (#929), and warm-ups start one at a time without one holding up the next past `WARM_MS`. The page is fake (rectangles, a task
 * queue and a timer list), so it runs in Node. On its own: `npx tsx scripts/verify/first-draw.ts`.
 */
import { createDrawQueue, STUCK_MS, WARM_MS, type Sight } from '../../src/components/firstDraw'
import { checker, type Assert } from '../lib/check'

/** A phone: an 823 px viewport, cards 400 px apart from y = 300, near = half a screen beyond it. */
const VIEW = 823, NEAR_PX = VIEW / 2
function fakePage() {
  const tasks: (() => void)[] = [], timers: { at: number; fn: () => void }[] = []
  const reports = new Map<Element, (s: Sight) => void>(), tops = new Map<Element, number>()
  let scroll = 0, now = 0
  const sight = (el: Element): Sight => {
    const top = tops.get(el)! - scroll, bottom = top + 360
    return { near: bottom > -NEAR_PX && top < VIEW + NEAR_PX, seen: bottom > 0 && top < VIEW }
  }
  const q = createDrawQueue({
    observe: (el, report) => { reports.set(el, report); report(sight(el)); return () => reports.delete(el) },
    post: fn => { tasks.push(fn) },
    later: (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return () => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1) } },
  })
  const card = (i: number) => { const el = { id: i } as unknown as Element; tops.set(el, 300 + i * 400); return el }
  return {
    q, card,
    /** Run one task; returns how many cards it granted. */
    task(granted: unknown[]) { const before = granted.length; tasks.shift()?.(); return granted.length - before },
    get pending() { return tasks.length },
    scrollTo(y: number) { scroll = y; for (const [el, report] of reports) report(sight(el)) },
    advance(ms: number) { now += ms; for (const t of timers.filter(t => t.at <= now)) { timers.splice(timers.indexOf(t), 1); t.fn() } },
  }
}

export function firstDrawChecks(assert: Assert) {
  // a 12-card board on a phone: every card asks at once (the entrance delays all ran out), each draws when granted
  {
    const page = fakePage(), granted: number[] = [], els = Array.from({ length: 12 }, (_, i) => page.card(i))
    els.forEach((el, i) => page.q.request(el, () => granted.push(i)))
    let most = 0, tasks = 0
    while (page.pending && tasks < 100) {
      tasks++
      most = Math.max(most, page.task(granted))
      // the granted card draws in its own task, then reports back
      if (granted.length) page.q.done(els[granted[granted.length - 1]])
    }
    assert('first draw: at most one grid card samples its first frame per task', most === 1, `most ${most} in ${tasks} tasks`)
    // y 300..700 on screen, 700..1100 and 1100..1500 near (bottom edge 823 + 411), the rest wait
    assert('first draw: on a phone only the cards within half a screen of the viewport draw (3 of 12)', granted.join() === '0,1,2', granted.join())
    page.scrollTo(2000)
    while (page.pending && tasks < 200) { tasks++; page.task(granted); page.q.done(els[granted[granted.length - 1]]) }
    assert('first draw: a scroll brings the next cards near and they draw', granted.length > 3 && granted.slice(3).every(i => i >= 3 && i <= 7), granted.join())
  }
  // a card in the margin asked first, a card on screen second: the one on screen goes first
  {
    const page = fakePage(), granted: number[] = [], margin = page.card(2), seen = page.card(0)
    page.q.request(margin, () => granted.push(2)); page.q.request(seen, () => granted.push(0))
    page.task(granted); page.q.done(seen); page.task(granted)
    assert('first draw: a card on screen draws before an earlier card in the margin', granted.join() === '0,2', granted.join())
  }
  // a granted card that never reports back frees its turn after STUCK_MS; one that unmounts while granted frees it at once
  {
    const page = fakePage(), granted: number[] = [], a = page.card(0), b = page.card(1), c = page.card(2)
    page.q.request(a, () => granted.push(0)); const cancelB = page.q.request(b, () => granted.push(1)); page.q.request(c, () => granted.push(2))
    page.task(granted); page.task(granted)
    const held = granted.join() === '0'
    page.advance(STUCK_MS); page.task(granted)
    const freed = granted.join() === '0,1'
    cancelB(); page.task(granted)
    assert('first draw: a stuck card holds the queue only STUCK_MS, and a card that unmounts while granted frees it', held && freed && granted.join() === '0,1,2', granted.join())
  }
  // a card that warms up (#929): granted, it gives its turn back, the ready cards behind it draw while it warms, and once
  // warm it asks again and goes in its old place, before a card that asked after it
  {
    const page = fakePage(), granted: string[] = [], w = page.card(0), a = page.card(1), b = page.card(2)
    page.q.request(w, () => granted.push('w'), true); page.q.request(a, () => granted.push('a')); page.q.request(b, () => granted.push('b'))
    page.task(granted); page.q.release(w) // its warm-up starts: slices of its own, in tasks between the others
    page.task(granted); page.q.done(a)
    const drewWhileWarm = granted.join() === 'w,a'
    page.q.request(w, () => granted.push('w2')) // warm: it asks again
    let most = 0
    while (page.pending) { most = Math.max(most, page.task(granted)); const last = granted[granted.length - 1]; page.q.done(last === 'w2' ? w : b) }
    assert('first draw: a ready card draws while another card warms up, and the warm card draws next in its old place', drewWhileWarm && granted.join() === 'w,a,w2,b' && most === 1, granted.join())
  }
  // three cards with warm-ups and two ready ones, all on screen: the ready ones never wait for a warm-up, warm-ups start
  // one at a time, and a long warm-up holds the next one back only WARM_MS. A warm-up that ends frees the next at once
  {
    const page = fakePage(), granted: string[] = [], els = new Map<string, Element>()
    ;['w1', 'w2', 'r1', 'w3', 'r2'].forEach((id, i) => { const el = page.card(i % 2); els.set(id, el); page.q.request(el, () => granted.push(id), id.startsWith('w')) })
    const run = () => { while (page.pending) { const n = granted.length; page.task(granted); if (granted.length > n) { const id = granted[n]; if (id.startsWith('w') && !id.endsWith('+')) page.q.release(els.get(id)!); else page.q.done(els.get(id.replace('+', ''))!) } } }
    run()
    const first = granted.join() // w1 warms; r1 and r2 draw; w2 and w3 wait for the warm-up turn
    page.advance(WARM_MS); run()
    const second = granted.join() // w1 is still warming: w2 starts beside it
    page.q.request(els.get('w2')!, () => granted.push('w2+')); run() // w2 is warm: it draws, and frees w3's warm-up at once
    const third = granted.join()
    page.q.request(els.get('w1')!, () => granted.push('w1+')); page.q.request(els.get('w3')!, () => granted.push('w3+')); run()
    assert('first draw: warm-ups start one at a time, never hold the ready cards, and hold the next warm-up at most WARM_MS',
      first === 'w1,r1,r2' && second === 'w1,r1,r2,w2' && third === 'w1,r1,r2,w2,w2+,w3' && granted.slice(6).join() === 'w1+,w3+', granted.join())
  }
  // a card that unmounts while it warms frees the warm-up turn; one whose re-ask is withdrawn by a second warm-up keeps its place
  {
    const page = fakePage(), granted: string[] = [], w = page.card(0), v = page.card(1), c = page.card(2)
    const cancelW = page.q.request(w, () => granted.push('w'), true); page.q.request(v, () => granted.push('v'), true)
    page.task(granted); page.q.release(w); page.task(granted)
    const waits = granted.join() === 'w'
    cancelW(); page.task(granted); page.q.release(v)
    const freed = granted.join() === 'w,v'
    page.q.request(c, () => granted.push('c')); page.q.request(v, () => granted.push('v+')); page.q.release(v) // warm again before its turn
    page.task(granted); page.q.done(c); page.q.request(v, () => granted.push('v+')); page.task(granted)
    assert('first draw: a card that unmounts mid warm-up frees the warm-up turn, and a card warming again keeps its place', waits && freed && granted.join() === 'w,v,c,v+', granted.join())
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/first-draw.ts')) {
  const { assert, done } = checker('first draw')
  firstDrawChecks(assert)
  done('first draw: all checks passed')
}
