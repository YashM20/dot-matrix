/**
 * In-app moves between a board and a card's page (#794), in the fake browser of ./history.ts (it runs inside the
 * `history` group, on the same `src/site/history` module):
 *  - a card's view transition pauses the scroll hold from its start to its update: no step on the old view (a step read
 *    the page's height, which forced the whole board's style and layout in the frame before the snapshot, and could
 *    scroll the old view), and the update's `restoreScroll` takes the first step;
 *  - a hold at the top (a card opened in the app) reads no layout at all, and scrolls with both coordinates at 0, which
 *    needs no layout either;
 *  - the control that started the move (the tapped OPEN, the back pill) is blurred inside the update, before the swap,
 *    and not before the old snapshot (a focused element that React removes blurs mid-commit and forces a layout);
 *  - `useExitSwap`: the place behind a card's page swaps at once, so Back from a card shows its board, not ALL (the
 *    card's URL reads as ALL), inside the transition;
 *  - Back to a board far down, or to ALL: the scroll goes back before the swap, on the leaving page, with room for it
 *    (the root's min-height), and nothing reads the layout after the swap (the step read the new page's height, which
 *    forced its whole layout inside the update). A page shorter than the scroll until its cards load stays at the
 *    scroll; the room goes once the page is tall enough, at the latest after the hold's `MAX`, or with a new view;
 *    Forward and Back again land the same way, and a scroll moved during the hold goes back after the next layout;
 *  - Back to a board renders the slots near the window in the update and holds the others at their height
 *    (src/components/boardReturn.ts): measured while the board was shown, only for that board at an entry's saved scroll,
 *    in the same window width and look; they fill in a task after the next frame (after the transition's snapshot).
 */
import { readFileSync } from 'node:fs'
import { createElement, useState } from 'react'
import { renderToString } from 'react-dom/server'
import type { Assert } from '../lib/check'
import { useExitSwap } from '../../src/hooks/useExitSwap'
import type { FakeBrowser } from './history'

/** `[shown, leaving]` after each of `steps` ([requested, hidden]), each step settled (two renders). */
function swapSteps(steps: [string, boolean][]) {
  const log: [string, boolean][] = []
  function T() {
    const [[i, n], set] = useState([0, 0])
    const [req, hidden] = steps[i]
    const [shown, leaving] = useExitSwap(req, () => 300, hidden)
    if (n === 0) set([i, 1])
    else { log.push([shown, leaving]); if (i < steps.length - 1) set([i + 1, 0]) }
    return null
  }
  renderToString(createElement(T))
  return log
}

export async function openSwapChecks(assert: Assert, b: FakeBrowser) {
  const g = globalThis as Record<string, unknown>
  // the place behind a card's page: a board, a card opened from it (its URL reads as ALL, `*`), Back to the board, then
  // a real move to ALL with the board on screen, which still dissolves out
  const swap = swapSteps([['pond', false], ['*', true], ['pond', false], ['*', false]])
  assert('open-swap: the place swaps at once behind a card\'s page, and on the render that shows it again', JSON.stringify(swap) === JSON.stringify([['pond', false], ['*', false], ['pond', false], ['pond', true]]), JSON.stringify(swap))
  // a card page loaded cold (the place reads ALL), then its board: the board at once, with no ALL leaving
  const cold = swapSteps([['*', true], ['pond', false]])
  assert('open-swap: Back from a cold card page shows the board, not ALL leaving', JSON.stringify(cold) === JSON.stringify([['*', false], ['pond', false]]), JSON.stringify(cold))

  // a card opened from ALL or a category commits in the tap's own task: its OPEN is blurred before that commit
  const app = readFileSync('src/App.tsx', 'utf8'), open = app.slice(app.indexOf('const openWidget'), app.indexOf('const openFromAll'))
  assert('open-swap: a card opened from ALL or a category blurs its OPEN before the commit', /blurLeaving\(\)[\s\S]*setWidget\(/.test(open), open.slice(0, 200))

  const { push, pauseHold, toTop } = await import('../../src/site/history')
  const { cardTransition } = await import('../../src/site/viewTransition')
  // count the reads that force a layout: the scroll, the window's height, the page's height
  let reads = 0
  const yGet = Object.getOwnPropertyDescriptor(globalThis, 'scrollY')!, hGet = Object.getOwnPropertyDescriptor(globalThis, 'innerHeight')!
  Object.defineProperty(globalThis, 'scrollY', { get: () => { reads++; return b.page.y }, configurable: true })
  Object.defineProperty(globalThis, 'innerHeight', { get: () => { reads++; return b.page.inner }, configurable: true })
  const sh = Object.getOwnPropertyDescriptor(b.root, 'scrollHeight')!
  Object.defineProperty(b.root, 'scrollHeight', { get: () => { reads++; return sh.get!.call(b.root) }, configurable: true })
  // the browser's layout step: what a ResizeObserver reads there costs no layout, so it is not counted
  const layout = () => { const r = reads; b.layout(); reads = r }
  const scrolls: { left?: number; top: number }[] = [], scrollTo = g.scrollTo as (o: { top: number }) => void
  g.scrollTo = (o: { left?: number; top: number }) => { scrolls.push(o); scrollTo(o) }
  // a focused control in the view, and the cards the transition finds before and after its update
  class El { blur() { order.push('blur') } closest(s: string) { return s === '#main' ? this : null } }
  let order: string[] = []
  const card = () => ({ isConnected: true, style: {}, classList: { toggle() {} }, scrollIntoView() {} })
  let cards = [card()]
  let pending: (() => Promise<void>) | null = null
  Object.assign(document, {
    body: {}, activeElement: new El(), querySelectorAll: () => cards,
    startViewTransition(cb: () => Promise<void>) { pending = cb; return { finished: new Promise(() => {}) } },
  })
  try {
    // a board scrolled to its card; OPEN: the card's entry is pushed and popped in (CommandLayer), which starts a hold
    // at the top, then the card's transition starts
    b.reset('https://x/pond/')
    b.page.height = 6000; b.scroll(1200); b.advance(200)
    push('/widget/pond-koi/', { from: 'pond', hops: 1 })
    b.fire('popstate')
    reads = 0; scrolls.length = 0; order = []
    cardTransition('pond-koi', () => { order.push('update'); b.page.height = 3000; cards = [card()] }, f => f())
    b.advance(48) // three frames before the transition's update runs
    assert('open-swap: no hold step on the old view before the transition\'s update (#794)', b.page.y === 1200 && reads === 0 && !scrolls.length, `scrollY ${b.page.y}, ${reads} layout reads, ${scrolls.length} scrolls`)
    assert('open-swap: the focused OPEN is not blurred before the old snapshot', !order.length, order.join(' '))
    await pending!()
    assert('open-swap: the update blurs the focused control, then swaps (#794)', order.join(' ') === 'blur update', order.join(' '))
    assert('open-swap: the update puts the card page at the top with no layout read', b.page.y === 0 && reads === 0 && scrolls[0]?.left === 0 && scrolls[0]?.top === 0, `scrollY ${b.page.y}, ${reads} reads, ${JSON.stringify(scrolls[0])}`)
    b.advance(1200)
    assert('open-swap: the hold at the top reads no layout while it lasts', reads === 0, `${reads} reads`)
    // Back to ALL or a category (no transition): the back pill is blurred before the swap
    order = []
    cardTransition('pond-koi', () => order.push('update'), f => f(), true, true)
    assert('open-swap: Back to ALL blurs the back pill before the swap', order.join(' ') === 'blur update', order.join(' '))
    // a control outside the view (a sheet's, the palette's) keeps its focus
    order = []
    Object.assign(document, { activeElement: Object.assign(new El(), { closest: () => null }) })
    cardTransition('pond-koi', () => order.push('update'), f => f(), true, true)
    assert('open-swap: a focused control outside the view keeps its focus', order.join(' ') === 'update', order.join(' '))
    pauseHold(false)
    b.advance(1200)

    // Back to a board far down: the card page (short, at the top), then the back pill. The board's update renders a
    // page shorter than the scroll at first (its cards still loading), then the cards come in
    b.reset('https://x/pond/')
    b.page.height = 6000; b.scroll(1200); b.advance(200)
    push('/widget/pond-murmur/', { from: 'pond', hops: 1 }); toTop()
    b.page.height = 900; b.advance(1200)
    const backTo = async (y: number, short: number) => {
      history.back(); b.advance(0) // the popstate: a hold for the board's scroll
      reads = 0
      let swapped = -1
      cardTransition('pond-murmur', () => { b.page.height = short; cards = [card()]; swapped = reads }, f => f())
      b.advance(48)
      await pending!()
      return { y: b.page.y, before: swapped, after: reads - swapped, room: b.root.style.minHeight, want: y }
    }
    const back = await backTo(1200, 900)
    assert('open-swap: Back to a board puts its scroll back before the swap, and reads no layout after it (#794)', back.y === 1200 && back.before === 0 && back.after === 0, JSON.stringify(back))
    assert('open-swap: a board shorter than its scroll until its cards load still lands at the scroll (#794)', back.y === 1200 && back.room === 'calc(1200px + 100vh)', JSON.stringify(back))
    b.advance(300)
    assert('open-swap: the hold that put it back reads no layout while it lasts', reads === 0 && b.page.y === 1200, `${reads} reads, scrollY ${b.page.y}`)
    b.page.y = 400 // something moved the page during the hold (no input): the next layout puts it back
    layout()
    assert('open-swap: a scroll moved during the hold goes back after the next layout', b.page.y === 1200, `scrollY ${b.page.y}`)
    b.page.height = 6000; layout()
    assert('open-swap: the room goes once the page is tall enough, and the scroll stays', b.root.style.minHeight === '' && b.page.y === 1200, `${b.root.style.minHeight || 'no room'}, scrollY ${b.page.y}`)
    b.advance(1200)
    assert('open-swap: the hold ends, and nothing is left watching', !b.observers.size, `${b.observers.size} observers`)

    // Forward to the card, then Back again: the same scroll, on a board as short at first
    history.forward(); b.advance(0)
    cardTransition('pond-murmur', () => { b.page.height = 900; cards = [card()] }, f => f())
    b.advance(48); await pending!(); b.advance(1200)
    const fwd = b.page.y
    const again = await backTo(1200, 900)
    assert('open-swap: Forward then Back lands on the same scroll (#794)', fwd === 0 && again.y === 1200 && again.after === 0, `card at ${fwd}, then ${JSON.stringify(again)}`)
    // a board that never gets that tall: the room goes after the hold's MAX, and the page settles where it can
    b.advance(4200)
    assert('open-swap: room the page never fills goes after the hold\'s MAX', b.root.style.minHeight === '' && b.page.y === 100 && !b.observers.size, `${b.root.style.minHeight || 'no room'}, scrollY ${b.page.y}`)
    // a new view (a push) drops the room at once
    b.page.height = 6000; b.advance(200)
    await backTo(1200, 900)
    push('/widget/pond-koi/', { from: 'pond', hops: 1 })
    assert('open-swap: a new view drops the room at once', b.root.style.minHeight === '', b.root.style.minHeight)
    b.advance(4200)

    // Back to ALL (no transition) far down, ALL short while its rows mount: the scroll, then the swap, in the popstate
    b.reset('https://x/')
    b.page.height = 6000; b.scroll(2400); b.advance(200)
    push('/widget/timer/', { from: 'all', hops: 1 }); toTop()
    b.page.height = 900; b.advance(1200)
    history.back(); b.advance(0)
    reads = 0
    let atSwap = -1
    cardTransition('timer', () => { b.page.height = 1600; atSwap = reads }, f => f(), true, true)
    const all = { y: b.page.y, before: atSwap, after: reads - atSwap }
    b.advance(300)
    assert('open-swap: Back to ALL puts its scroll back before the swap and reads no layout, then or while it holds (#794)', all.y === 2400 && all.before === 0 && all.after === 0 && reads === 0 && b.page.y === 2400, `${JSON.stringify(all)}, ${reads} reads, scrollY ${b.page.y}`)
    b.page.height = 6000; layout(); b.advance(1200)

    await boardReturnChecks(assert, b)
  } finally {
    Object.defineProperty(globalThis, 'scrollY', yGet)
    Object.defineProperty(globalThis, 'innerHeight', hGet)
    Object.defineProperty(b.root, 'scrollHeight', sh)
    g.scrollTo = scrollTo
  }
}

/** Back to a board: which slots wait (src/components/boardReturn.ts), and Board.tsx holds them on its first render. */
async function boardReturnChecks(assert: Assert, b: FakeBrowser) {
  const g = globalThis as Record<string, unknown>
  const { watchBoard, later, fillLater } = await import('../../src/components/boardReturn')
  const keep = ['innerWidth', 'matchMedia'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const)
  let width = 412
  Object.defineProperty(globalThis, 'innerWidth', { get: () => width, configurable: true })
  // the window is 412 px wide: a media query for its width matches
  g.matchMedia = (q: string) => { const [lo, hi] = [...q.matchAll(/(\d+(?:\.\d+)?)px/g)].map(m => Number(m[1])); return { matches: width >= lo && width <= hi } }
  try {
    // a phone board, one column: 13 slots 600 px tall from 400 px down, in an 800 px window scrolled to card 5
    b.reset('https://x/pond/')
    b.page.height = 8800; b.page.inner = 800
    const w = watchBoard('pond'), stop = w.start()
    for (let i = 0; i < 13; i++) w.slot(`c${i}`)({ getBoundingClientRect: () => ({ top: 400 + 600 * i - b.page.y, height: 600 }) } as unknown as Element)
    w.view({ getBoundingClientRect: () => ({ top: 300 - b.page.y, height: 8300 }) } as unknown as Element)
    b.scroll(3400); b.layout()
    stop()
    const held = later('pond', 3400)
    const ids = [...(held?.keys() ?? [])].join(' ')
    assert('board-return: Back holds the slots over half a window off the screen at their height (#794)', ids === 'c0 c1 c2 c3 c8 c9 c10 c11 c12' && [...held!.values()].every(h => h === 600), `${ids} ${JSON.stringify([...(held?.values() ?? [])])}`)
    assert('board-return: nothing waits for another board, an entry with no saved scroll, or a scroll near the top', !later('physics', 3400) && !later('pond', undefined) && !later('pond', 0)?.has('c0'), `${later('physics', 3400)?.size}, ${later('pond', undefined)?.size}, ${[...(later('pond', 0)?.keys() ?? [])].join(' ')}`)
    width = 800
    const wider = later('pond', 3400)
    width = 412
    const root = document.documentElement as unknown as { dataset: Record<string, string> }
    root.dataset.cards = 's'
    const smaller = later('pond', 3400)
    delete root.dataset.cards
    assert('board-return: nothing waits in a window of another width, or with another card size', !wider && !smaller, `${wider?.size}, ${smaller?.size}`)
    // after its stop, the board is no longer measured: a later layout changes nothing
    b.scroll(0); b.layout()
    assert('board-return: a board that left is not measured any more', later('pond', 3400)?.size === 9, `${later('pond', 3400)?.size}`)
    // the held slots fill in a task after the next frame: inside a view transition, after its new snapshot
    let filled = 0
    fillLater(() => filled++)
    b.advance(8)
    const early = filled
    b.advance(16)
    assert('board-return: the held slots fill in after the next frame, not before it', early === 0 && filled === 1, `${early} before the frame, ${filled} after`)
    // Board.tsx: the first render takes the held slots for the entry's scroll, renders them as empty slots of their
    // height, and fills them in with fillLater; every slot is watched
    const src = readFileSync('src/components/Board.tsx', 'utf8')
    assert('board-return: Board holds the far slots on its first render and fills them in after a frame', /useState\(\(\) => heldSlots\(board\.id, entryY\(\)\)\)/.test(src) && /fillLater\(/.test(src) && /held\?\.has\(preset\.id\)[\s\S]*height: held\.get\(preset\.id\)/.test(src) && /ref=\{watch\.view\}/.test(src))
  } finally {
    for (const [k, d] of keep) { if (d) Object.defineProperty(globalThis, k, d); else delete g[k] }
    b.page.inner = 800
  }
}
