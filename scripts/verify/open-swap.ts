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
 *    card's URL reads as ALL), inside the transition.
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

  const { push, pauseHold } = await import('../../src/site/history')
  const { cardTransition } = await import('../../src/site/viewTransition')
  // count the reads that force a layout: the scroll, the window's height, the page's height
  let reads = 0
  const yGet = Object.getOwnPropertyDescriptor(globalThis, 'scrollY')!, hGet = Object.getOwnPropertyDescriptor(globalThis, 'innerHeight')!
  Object.defineProperty(globalThis, 'scrollY', { get: () => { reads++; return b.page.y }, configurable: true })
  Object.defineProperty(globalThis, 'innerHeight', { get: () => { reads++; return b.page.inner }, configurable: true })
  const doc = document as unknown as Record<string, unknown>
  const root = doc.documentElement
  doc.documentElement = { dataset: {}, get scrollHeight() { reads++; return b.page.height } }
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
  } finally {
    Object.defineProperty(globalThis, 'scrollY', yGet)
    Object.defineProperty(globalThis, 'innerHeight', hGet)
    doc.documentElement = root
    g.scrollTo = scrollTo
  }
}
