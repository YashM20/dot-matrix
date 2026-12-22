/**
 * Back and Forward (#38, src/site/history.ts). In a fake browser (a session history whose Back lands a task later
 * with a `popstate`, a `location`, a scrollable page):
 *  - an open sheet is a history entry at the same URL; Back closes it and leaves the view's URL;
 *  - a sheet closed any other way (DONE, Escape, the scrim) goes Back off its own entry, so no entry is left;
 *  - a pick that moves to a view replaces the sheet's entry (no Back), and a page loaded from it does too;
 *  - a sheet opened over another sheet's entry takes it over;
 *  - with `keepScroll`: `scrollRestoration` is manual, a push saves the scroll into the entry it leaves, and Back and
 *    Forward put each entry's scroll back once the page is tall enough (and not while the old view is leaving), and
 *    `restoreScroll` does it in the same task for a view transition's update (#693);
 *  - #693: the picker's group tab rides in each entry (a card opened from ALL leaves it in ALL's entry, and Back reads
 *    it), a card opened in the app starts at the top while ALL's entry keeps its scroll, and a card transition back to
 *    ALL doesn't wait for a card that only mounts on a frame; #707: it doesn't run at all, ALL swaps in at its scroll;
 *  - #691: ALL's page count rides in its entry too: SHOW MORE writes it at once, a card opened from ALL leaves it in
 *    ALL's entry (and the card's entry doesn't carry it), and Back reads it.
 *  - #804: a touch before a hold's first frame gets that first step (a card opened on a slow phone is at the top), then
 *    ends the hold;
 *  - #772: leaving the page (`pagehide`) writes the entry only when its scroll is out of date: a `replaceState` as the
 *    page goes into the back/forward cache gets it evicted.
 *  - #794: ./open-swap.ts, on the same fake browser: a card's view transition pauses the hold until its update, a hold at
 *    the top reads no layout, the control that started a move is blurred before the swap, and the place behind a card's
 *    page swaps at once.
 * The browser half is the nav probe's `sheet-*` and `scroll:*` checks (scripts/site/nav.ts).
 * On its own: `npx tsx scripts/verify/history.ts`.
 */
import { checker, type Assert } from '../lib/check'

type Entry = { url: string; state: unknown }
type Scheduled = { id: number; at: number; order: number; fn: () => void }

/** A tiny browser: one window, one session history, and a fake clock for timers, frames and performance.now(). */
function fakeBrowser() {
  const g = globalThis as Record<string, unknown>
  const listeners = new Map<string, Set<(e: Event) => void>>()
  const entries: Entry[] = [{ url: 'https://x/about/', state: null }]
  let index = 0
  const page = { y: 0, height: 4000, inner: 800 }
  const calls = { back: 0, replaceLoad: 0, assignLoad: 0, replaceState: 0 }
  const FRAME_MS = 16
  let now = 0, nextId = 0, seq = 0
  const queue: Scheduled[] = []
  const schedule = (fn: () => void, ms = 0) => {
    const id = ++nextId
    queue.push({ id, at: now + Math.max(0, Number(ms) || 0), order: ++seq, fn })
    return id
  }
  const cancel = (id?: number) => {
    const i = queue.findIndex(t => t.id === id)
    if (i >= 0) queue.splice(i, 1)
  }
  /** Runs every task, timer and frame due up to `now + ms`, in due-time then FIFO order. */
  const advance = (ms = 0) => {
    const target = now + Math.max(0, ms)
    for (let steps = 0; ; steps++) {
      if (steps >= 10_000) throw new Error(`fake clock did not settle within ${steps} steps at ${now} ms`)
      let pick = -1
      for (let i = 0; i < queue.length; i++) {
        const t = queue[i]
        if (t.at > target) continue
        if (pick < 0 || t.at < queue[pick].at || (t.at === queue[pick].at && t.order < queue[pick].order)) pick = i
      }
      if (pick < 0) break
      const [t] = queue.splice(pick, 1)
      now = Math.max(now, t.at)
      t.fn()
    }
    now = target
  }
  const fire = (type: string, e: Event = new Event(type)) => { for (const f of listeners.get(type) ?? []) f(e) }
  const loc = {
    get href() { return entries[index].url },
    get origin() { return new URL(entries[index].url).origin },
    get pathname() { return new URL(entries[index].url).pathname },
    get search() { return new URL(entries[index].url).search },
    get hash() { return new URL(entries[index].url).hash },
    assign() { calls.assignLoad++ },
    replace() { calls.replaceLoad++ },
  }
  const abs = (url: string) => new URL(url, loc.href).href
  const hist = {
    scrollRestoration: 'auto',
    get state() { return entries[index].state },
    get length() { return entries.length },
    pushState(state: unknown, _: string, url: string) { entries.splice(index + 1); entries.push({ url: abs(url), state: structuredClone(state) }); index++ },
    replaceState(state: unknown, _: string, url: string) { calls.replaceState++; entries[index] = { url: abs(url), state: structuredClone(state) } },
    go(by: number) { schedule(() => { const to = index + by; if (to < 0 || to >= entries.length) return; index = to; fire('popstate') }, 0) },
    back() { calls.back++; hist.go(-1) },
    forward() { hist.go(1) },
  }
  // the root's min-height (`calc(<y>px + 100vh)`, history.ts's room) counts toward the page's height; changing it lays
  // the page out again, which clamps the scroll
  let minHeight = ''
  const room = () => { const m = /calc\((\d+)px \+ 100vh\)/.exec(minHeight); return m ? Number(m[1]) + page.inner : 0 }
  const tall = () => Math.max(page.height, room())
  const clamp = () => { page.y = Math.max(0, Math.min(page.y, tall() - page.inner)) }
  const root = { dataset: {}, style: { get minHeight() { return minHeight }, set minHeight(v: string) { minHeight = v; clamp() } }, get scrollHeight() { return tall() } }
  // ResizeObservers on the body: `layout()` is the browser's layout step, which tells them the body's height (the
  // page's own content, without the root's room)
  const observers = new Set<{ cb: (es: unknown[]) => void }>()
  class FakeResizeObserver {
    cb: (es: unknown[]) => void
    constructor(cb: (es: unknown[]) => void) { this.cb = cb }
    observe() { observers.add(this) }
    disconnect() { observers.delete(this) }
  }
  Object.assign(g, {
    window: globalThis,
    location: loc,
    history: hist,
    addEventListener: (t: string, f: (e: Event) => void) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f) },
    removeEventListener: (t: string, f: (e: Event) => void) => { listeners.get(t)?.delete(f) },
    requestAnimationFrame: (f: () => void) => schedule(f, FRAME_MS),
    cancelAnimationFrame: (id: number) => cancel(id),
    scrollTo: (o: { top: number }) => { page.y = Math.max(0, Math.min(o.top, tall() - page.inner)); fire('scroll') },
    ResizeObserver: FakeResizeObserver,
    document: { documentElement: root, body: {} },
  })
  // getters, so the page reads them live (Object.assign would copy today's value)
  Object.defineProperty(globalThis, 'scrollY', { get: () => page.y, configurable: true })
  Object.defineProperty(globalThis, 'innerHeight', { get: () => page.inner, configurable: true })
  /** Swaps global timers and performance.now() onto the fake clock after dynamic imports finish. */
  const useClock = () => {
    Object.defineProperty(globalThis, 'setTimeout', { value: (f: () => void, ms = 0) => schedule(f, ms), configurable: true, writable: true })
    Object.defineProperty(globalThis, 'clearTimeout', { value: (id?: number) => cancel(id), configurable: true, writable: true })
    Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true, writable: true })
  }
  const scroll = (y: number) => { page.y = y; fire('scroll') }
  /** A new visit at `url` (back from the page it left, through the back/forward cache). */
  const reset = (url: string) => { entries.splice(0, entries.length, { url, state: null }); index = 0; fire('pageshow') }
  /** The browser's layout step: the page's height settles (clamping the scroll), then each ResizeObserver hears it. */
  const layout = () => { clamp(); for (const o of [...observers]) o.cb([{ borderBoxSize: [{ blockSize: page.height }], contentRect: { height: page.height } }]) }
  return { entries, at: () => index, page, calls, fire, scroll, reset, advance, useClock, layout, root, observers, urls: () => entries.map(e => new URL(e.url).pathname) }
}

export type FakeBrowser = ReturnType<typeof fakeBrowser>

const sheetOf = (s: unknown) => (s as { sheet?: string } | null)?.sheet

export async function historyChecks(assert: Assert) {
  const g = globalThis as Record<string, unknown>
  const keep = ['window', 'location', 'history', 'addEventListener', 'removeEventListener', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'scrollTo', 'document', 'scrollY', 'innerHeight', 'performance', 'CSS', 'ResizeObserver']
    .map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const)
  const b = fakeBrowser()
  try {
    const { sheetEntry, push, keepScroll, entryOrigin, nextOrigin, restoreScroll, toTop, showPages, entryPages } = await import('../../src/site/history')
    const { assign } = await import('../../src/site/safe-url')
    b.useClock()
    let swapping = false
    keepScroll(() => swapping)
    assert('history: the app restores its own scroll', history.scrollRestoration === 'manual', history.scrollRestoration)

    // Back with a sheet open closes it and keeps the view's URL
    let closed = 0
    const gone = sheetEntry(() => closed++)
    assert('history: an open sheet is an entry at the same URL', b.entries.length === 2 && b.urls()[1] === '/about/' && !!sheetOf(history.state), b.urls().join(' '))
    history.back(); b.advance(0)
    gone() // the sheet unmounts once closed
    b.advance(0)
    assert('history: Back closes the sheet and stays on the view', closed === 1 && b.at() === 0 && location.pathname === '/about/', `closed ${closed}, at ${b.at()} ${location.pathname}`)
    assert('history: the sheet that Back closed goes no further Back', b.calls.back === 1, `${b.calls.back} Back calls`)

    // DONE / Escape / the scrim: the sheet goes Back off its own entry
    closed = 0
    const done = sheetEntry(() => closed++)
    done(); b.advance(0)
    assert('history: a sheet closed by DONE leaves no entry behind', b.at() === 0 && !sheetOf(history.state) && closed === 0, `at ${b.at()} of ${b.entries.length}`)

    // a pick that moves to a view replaces the sheet's entry
    const before = b.entries.length
    const pick = sheetEntry(() => closed++)
    pick(); push('/lock/'); b.advance(0)
    assert('history: a pick that moves to a view replaces the sheet entry', b.urls().join(' ') === '/about/ /lock/' && b.at() === 1 && b.entries.length === before && !sheetOf(history.state), b.urls().join(' '))
    history.back(); b.advance(0)
    assert('history: Back from that view goes to the one under the sheet', location.pathname === '/about/' && closed === 0, location.pathname)

    // TOOLS → SEARCH: a sheet opened over another sheet's entry takes it over
    const tools = sheetEntry(() => closed++)
    tools()
    const palette = sheetEntry(() => closed++)
    b.advance(0)
    assert('history: a sheet opened over another takes its entry over', b.entries.length === 2 && !!sheetOf(history.state) && b.at() === 1, `${b.entries.length} entries, at ${b.at()}`)
    palette(); b.advance(0)
    assert('history: closing it leaves the view', b.at() === 0 && !sheetOf(history.state), `at ${b.at()}`)

    // a page loaded from a sheet (TOOLS › BLOG) takes the sheet's place, and the sheet goes no Back
    const backs = b.calls.back
    const blog = sheetEntry(() => closed++)
    blog(); assign('/blog/'); b.advance(0)
    assert('history: a page loaded from a sheet replaces its entry and cancels no load', b.calls.replaceLoad === 1 && b.calls.assignLoad === 0 && b.calls.back === backs, `replace ${b.calls.replaceLoad}, assign ${b.calls.assignLoad}, back ${b.calls.back - backs}`)

    // scroll: a push saves the scroll it leaves; Back and Forward put it back
    b.reset('https://x/lock/')
    b.scroll(500)
    push('/about/')
    b.scroll(0)
    b.scroll(1500); b.advance(200) // the scroll is written once it rests
    push('/?make')
    b.scroll(0); b.advance(200)
    assert('history: a push saves the scroll into the entry it leaves', (b.entries[0].state as { y?: number } | null)?.y === 500 && (b.entries[1].state as { y?: number } | null)?.y === 1500, JSON.stringify(b.entries.map(e => e.state)))
    // Back: the view is short while it mounts, then grows; the old view is still leaving at first
    b.page.height = 900; swapping = true
    history.back(); b.advance(40)
    assert('history: the scroll waits while the old view leaves', b.page.y === 0, `scrollY ${b.page.y}`)
    swapping = false; b.advance(40)
    b.page.height = 4000; b.advance(40)
    assert('history: Back puts the scroll back once the view is tall enough', b.page.y === 1500, `scrollY ${b.page.y}`)
    history.back(); b.advance(40)
    assert('history: Back again puts that entry\'s scroll back', b.page.y === 500, `scrollY ${b.page.y}`)
    history.forward(); b.advance(40)
    assert('history: Forward puts the scroll back too', b.page.y === 1500, `scrollY ${b.page.y}`)
    // a sheet opening and closing leaves the scroll where it is
    b.page.y = 1500
    const s = sheetEntry(() => closed++)
    history.back(); b.advance(40); s(); b.advance(0)
    assert('history: Back off a sheet leaves the scroll where it is', b.page.y === 1500, `scrollY ${b.page.y}`)
    // a new entry starts with no saved scroll (the app puts a new view at the top)
    push('/mosaic/')
    assert('history: a new entry has no saved scroll', (history.state as { y?: number } | null)?.y === undefined, JSON.stringify(history.state))
    // a card opened from ALL, then NEXT: the second card still knows ALL, two entries back (#693)
    const all = location.pathname
    push('/widget/timer/', { from: 'all', hops: 1 }); push('/widget/music/', nextOrigin())
    const o = entryOrigin()
    assert('history: NEXT keeps the card\'s origin one entry further', o?.from === 'all' && o.hops === 2, JSON.stringify(o))
    history.go(-(o?.hops ?? 1)); b.advance(20)
    assert('history: going back by the origin\'s hops lands on ALL', location.pathname === all, location.pathname)
    b.advance(1200) // let the last hold settle
    // Back from a card page that fits the window (a wide screen: its scroll is 0) to ALL, scrolled: a view transition's
    // update puts ALL's scroll back at once, before any frame, since none runs while the update waits (#693)
    assert('history: with no hold on, there is no scroll to put back', !restoreScroll())
    b.scroll(480); b.advance(200)
    push('/widget/timer/', { from: 'all', hops: 1 })
    b.page.height = b.page.inner; b.scroll(0); b.advance(200)
    let held = false, atPop = -1
    // the update puts the scroll back first, on the card page that is leaving (it fits the window), then swaps (#794)
    const update = () => { held = restoreScroll(); b.page.height = 4000; atPop = b.page.y }
    addEventListener('popstate', update)
    history.back(); b.advance(0) // the popstate lands; the hold's first frame is 16 ms later
    removeEventListener('popstate', update)
    assert('history: Back puts the scroll back in the same task, for a view transition\'s update', held && atPop === 480, `held ${held}, scrollY ${atPop}`)
    b.advance(1200)

    // ALL, filtered and far down; a card opens from it in the app, on a phone (its page is taller than the window)
    b.reset('https://x/?tag=game')
    b.page.height = 6000
    showPages(1); b.scroll(2400); b.advance(200)
    // SHOW MORE twice (#691): each writes the page count into ALL's entry at once
    showPages(2, true); showPages(3, true)
    assert('history: SHOW MORE writes the page count into ALL\'s entry at once', entryPages() === 3, JSON.stringify(history.state))
    push('/widget/timer/', { from: 'all', hops: 1 }); toTop()
    showPages() // the grid leaves with ALL
    assert('history: a card\'s entry does not carry ALL\'s page count', entryPages() === undefined, JSON.stringify(history.state))
    b.page.height = 3000; b.advance(120)
    const left = b.entries[0].state as { y?: number; pages?: number } | null
    assert('history: ALL\'s entry keeps its page count and scroll when a card opens', left?.pages === 3 && left.y === 2400, JSON.stringify(left))
    assert('history: a card opened in the app starts at the top', b.page.y === 0, `scrollY ${b.page.y}`)
    // the card's back pill, or the browser's Back: ALL's entry, its filters, its page count and its scroll
    b.page.height = 6000
    history.go(-(entryOrigin()?.hops ?? 1)); b.advance(120)
    assert('history: Back to ALL reads its page count, filters and scroll', entryPages() === 3 && location.search === '?tag=game' && b.page.y === 2400,
      `pages ${entryPages()}, ${location.search}, scrollY ${b.page.y}`)
    b.advance(1200)

    // a second touch before the card page's first frame (a slow phone still drawing it) ends the hold, but not before the
    // page is at the top; ALL's entry still keeps its scroll, and a touch later on ends the hold and moves nothing (#804)
    b.reset('https://x/')
    b.page.height = 6000; b.scroll(2400); b.advance(200)
    push('/widget/timer/', { from: 'all', hops: 1 }); toTop()
    b.page.height = 3000
    b.fire('touchstart')
    const touched = b.page.y
    b.advance(200)
    history.back(); b.page.height = 6000; b.advance(120)
    const home = b.page.y
    b.page.y = 2000; b.fire('touchstart')
    assert('history: a card opens at the top even when a second touch lands before its first frame (#804)', touched === 0 && home === 2400 && b.page.y === 2000, `scrollY ${touched} after the touch, ${home} back on ALL, ${b.page.y} after a later touch`)
    b.advance(1200)

    // #724: a category page far down; a card opens from it (its origin names the category), then NEXT; the back pill
    // (the origin's hops) or Back lands on the category's own URL at its scroll. The category is the URL now, so no
    // entry carries a picker tab any more
    b.reset('https://x/ui-kit/')
    b.page.height = 6000
    b.scroll(1800); b.advance(200)
    push('/widget/timer/', { from: 'ui-kit', hops: 1 }); toTop(); push('/widget/music/', nextOrigin())
    const fromCat = entryOrigin()
    assert('history: a card opened from a category keeps it as its origin, through NEXT', fromCat?.from === 'ui-kit' && fromCat.hops === 2, JSON.stringify(fromCat))
    assert('history: no entry carries a picker tab (the category is the URL)', b.entries.every(e => !(e.state && typeof e.state === 'object' && 'group' in e.state)), JSON.stringify(b.entries.map(e => e.state)))
    b.page.height = 3000; b.advance(120)
    b.page.height = 6000
    history.go(-(fromCat?.hops ?? 1)); b.advance(120)
    assert('history: the back pill from a card lands on the category page at its scroll', location.pathname === '/ui-kit/' && b.page.y === 1800, `${location.pathname}, scrollY ${b.page.y}`)
    b.advance(1200)
    // a board picked from a category: a plain entry (the board's path names its category)
    push('/lock/')
    assert('history: a board picked from a category is a plain entry', history.state === null || !('group' in (history.state as object)), JSON.stringify(history.state))

    // a card transition back to ALL: ALL mounts its cards on a frame, and none runs while the update waits, so there
    // is no card to land on. It used to wait ~450 ms for one (#693 cut the wait), then cross-faded for 250 ms; now it
    // swaps at once, with no transition, at ALL's own scroll (#707). A board's card still gets the transition and its wait
    const { cardTransition } = await import('../../src/site/viewTransition')
    let ended = false, started = 0
    Object.assign(document, {
      hidden: false,
      querySelectorAll: () => [],
      startViewTransition(cb: () => Promise<void>) { started++; return { finished: cb().then(() => { ended = true }) } },
    })
    g.CSS ??= { escape: (x: string) => x }
    // `setImmediate` runs once the promises have, before any timer: the update ended there only if it set none
    const turn = () => new Promise(r => setImmediate(r))
    let swapped = 0
    // ALL far down, a card opened from it, then Back: the swap and ALL's scroll both land inside the popstate itself
    b.reset('https://x/?tag=game')
    b.page.height = 6000; b.scroll(2200); b.advance(200)
    push('/widget/timer/', { from: 'all', hops: 1 }); toTop()
    b.page.height = 3000; b.advance(1200)
    let atSwap = -1
    const back = () => { cardTransition('timer', () => { swapped++; b.page.height = 6000 }, f => f(), true, true); atSwap = b.page.y }
    addEventListener('popstate', back)
    history.back(); b.advance(0)
    removeEventListener('popstate', back)
    assert('history: Back to ALL swaps at once, with no view transition (#707)', swapped === 1 && started === 0, `swapped ${swapped}, transitions ${started}`)
    assert('history: Back to ALL puts its scroll back in the same task as the swap (#707)', atSwap === 2200, `scrollY ${atSwap}, left at 2200`)
    b.advance(1200)
    cardTransition('timer', () => swapped++, f => f(), true); await turn()
    assert('history: a card transition to a board still runs, and waits for its card', swapped === 2 && started === 1 && !ended, `transitions ${started}, ended ${ended}`)
    b.advance(1000) // its wait ends (28 polls)

    // #772: leaving the page with its scroll already saved writes nothing; a scroll the timer hasn't saved is written
    b.reset('https://x/widget/timer/'); b.advance(1200)
    b.scroll(300); b.advance(200)
    let writes = b.calls.replaceState
    b.fire('pagehide')
    assert('history: leaving a page whose scroll is saved calls no replaceState (#772)', b.calls.replaceState === writes, `${b.calls.replaceState - writes} writes`)
    b.page.y = 0; b.reset('https://x/widget/timer/'); b.advance(1200)
    writes = b.calls.replaceState
    b.fire('pagehide')
    assert('history: leaving a page that never scrolled calls no replaceState (#772)', b.calls.replaceState === writes, `${b.calls.replaceState - writes} writes`)
    b.scroll(640); b.advance(50)
    b.fire('pagehide')
    const savedY = (history.state as { y?: number } | null)?.y
    assert('history: leaving right after a scroll still saves it (#772)', savedY === 640, `y ${savedY}`)

    // #794: in-app moves between a board and a card's page: the hold, the focus and the place behind the card page
    await (await import('./open-swap')).openSwapChecks(assert, b)
  } finally {
    for (const [k, d] of keep) { if (d) Object.defineProperty(globalThis, k, d); else delete g[k] }
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/history.ts')) {
  const { assert, done } = checker('history')
  await historyChecks(assert)
  done('history: all checks passed')
}
