/**
 * The page left behind a card page (#794, src/components/browse/kept.ts). A card opened from ALL used to unmount ALL in
 * the tap's own task (its grid's `removeChild`, every card's cleanup), at the 50 ms long-task line. Now the tap leaves
 * the page mounted and hidden, and it unmounts in idle time: its cards first, then the rest. Checks:
 *  - `nextKept`, walked the way App renders: ALL and a category page are left behind a card page opened from them and
 *    keep their generation (their React key, so nothing moves), PREV / NEXT change nothing, Back before the drop mounts
 *    a fresh page under the next generation, a board or a card page loaded on its own leaves nothing, and many hops
 *    leave one page at most;
 *  - the window of a left-behind grid (`createWindow`'s `freeze`) mounts and unmounts no card on the observer's word,
 *    drains its cards in one later task of its own (right after the next frame), and a thaw cancels that drain;
 *  - the wiring: App renders the left-behind page hidden (`data-kept`, `inert`, `aria-hidden`) and drops it in an idle
 *    task of its own; the CSS skips its contents (`content-visibility: hidden`, `display: none` without it); the view
 *    transition never lands on a left-behind card; a left-behind ALL names no page count, and its unmount leaves a
 *    fresh ALL's alone.
 * The browser side is nav's `kept:<how>@<width>` (hidden, then gone) and `back-all` (Back lands on the same scroll).
 * Main fails it. On its own: `pnpm exec tsx scripts/verify/kept-place.ts`.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'

const ALL = 'EXPLORE|*', CAT = 'EXPLORE|@art', BOARD = 'EXPLORE|pond', MAKE = 'MAKE|tune'

export async function keptPlaceChecks(assert: Assert) {
  const { nextKept, dropped, keepable } = await import('../../src/components/browse/kept')
  type S = ReturnType<typeof nextKept>
  /** One App render: the state it stores (App sets it during render until it holds). */
  const render = (last: S, card: boolean, shown: string, at = shown): S => {
    let s = last
    for (let i = 0; i < 4; i++) { const n = nextKept(s, card, shown, at); if (n === s) return s; s = n }
    throw new Error('nextKept never settles')
  }
  const start = (card: boolean, shown: string): S => ({ card, shown, gen: 0, left: null })
  const left = (s: S) => (s.left ? `${s.left.shown}#${s.left.gen}` : '')

  assert('kept: ALL and a category page may be left behind, a board or MAKE may not', keepable(ALL) && keepable(CAT) && !keepable(BOARD) && !keepable(MAKE) && !keepable('EXPLORE|@'))

  // ALL → card → NEXT → Back before the drop → the drop
  let s = render(start(false, ALL), true, ALL)
  assert('kept: a card opened from ALL leaves ALL behind under its own key, and the next page gets the next one', left(s) === `${ALL}#0` && s.gen === 1, `${left(s)} gen ${s.gen}`)
  s = render(s, true, ALL)
  assert('kept: NEXT and PREV change nothing', left(s) === `${ALL}#0` && s.gen === 1)
  s = render(s, false, ALL)
  assert('kept: Back before the drop mounts a fresh ALL (generation 1) beside the hidden one', left(s) === `${ALL}#0` && s.gen === 1)
  s = dropped(s)
  assert('kept: the drop leaves nothing behind', s.left === null && dropped(s) === s)
  s = render(s, true, ALL)
  assert('kept: opening a card again leaves the fresh ALL behind', left(s) === `${ALL}#1` && s.gen === 2, `${left(s)} gen ${s.gen}`)

  s = render(start(false, CAT), true, CAT)
  assert('kept: a card opened from a category page leaves it behind', left(s) === `${CAT}#0`, left(s))
  assert('kept: leaving the card page for a board keeps it only until the drop', left(render(s, false, BOARD)) === `${CAT}#0` && dropped(render(s, false, BOARD)).left === null)

  // nothing left behind
  assert('kept: a card opened from a board leaves nothing', render(start(false, BOARD), true, BOARD).left === null)
  assert('kept: a card page loaded on its own mounts no ALL behind it', render(start(true, ALL), true, ALL).left === null)
  assert('kept: a card opened while the exit swap still shows the old place leaves nothing', render(start(false, ALL), true, ALL, CAT).left === null)

  // ALL, card, Back, card before the first drop: the second replaces the first, one page at most
  s = render(render(render(start(false, ALL), true, ALL), false, ALL), true, ALL)
  assert('kept: a second page left behind before the first drop replaces it', left(s) === `${ALL}#1` && s.gen === 2, `${left(s)} gen ${s.gen}`)

  // hopping, with and without drops: one page at most, never under the live page's key
  s = start(false, ALL)
  let ok = true
  for (let i = 0; i < 50; i++) {
    s = render(s, true, ALL); ok &&= !!s.left && s.left.gen < s.gen
    s = render(s, false, ALL); ok &&= !!s.left && s.left.gen !== s.gen
    if (i % 3) s = dropped(s)
  }
  assert('kept: fifty hops between ALL and cards leave one page at most, never under the live page\'s key', ok && s.gen === 50, `gen ${s.gen}`)

  // the window of a left-behind grid
  const g = globalThis as unknown as Record<string, unknown>
  const saved = { io: g.IntersectionObserver, raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame }
  let observe: ((entries: { target: { dataset: { slot: string } }; isIntersecting: boolean }[]) => void) | undefined
  const frames: (() => void)[] = []
  g.IntersectionObserver = class { constructor(cb: typeof observe) { observe = cb } observe() {} unobserve() {} }
  g.requestAnimationFrame = (fn: () => void) => frames.push(fn)
  g.cancelAnimationFrame = (id: number) => { if (id) frames[id - 1] = () => {} }
  try {
    const { createWindow } = await import('../../src/components/browse/useWindow')
    const published: string[] = []
    const win = createWindow(set => published.push([...set].sort().join()))
    const keys = ['a', 'b', 'c']
    for (const k of keys) win.slot(k)({ dataset: { slot: k } } as unknown as HTMLElement)
    const io = (on: boolean) => observe!(keys.map(k => ({ target: { dataset: { slot: k } }, isIntersecting: on })))
    const run = () => { for (let i = 0; i < 10 && frames.length; i++) frames.splice(0).forEach(f => f()) }
    io(true); run()
    const before = published.at(-1), count = published.length
    assert('kept: the window mounts the near cards', before === 'a,b,c', before)
    let drain: (() => void) | undefined, cancelled = 0
    const later = (fn: () => void) => { drain = fn; return () => { cancelled++; drain = undefined } }
    win.freeze(true, later)
    io(false); run()
    assert('kept: a hidden grid whose slots read as far away unmounts no card in the frames after the tap', published.at(-1) === before && published.length === count && frames.length === 0, published.join(' | '))
    drain!()
    assert('kept: its cards go in one later task of their own', published.at(-1) === '' && published.length === count + 1, published.join(' | '))
    win.freeze(false); win.freeze(true, later); win.freeze(false)
    assert('kept: a thaw cancels a drain still waiting', cancelled >= 2 && drain === undefined, `${cancelled}`)
    io(true); run()
    assert('kept: thawed, the window follows the observer as before', published.at(-1) === 'a,b,c', published.join(' | '))
    win.stop()
  } finally {
    g.IntersectionObserver = saved.io; g.requestAnimationFrame = saved.raf; g.cancelAnimationFrame = saved.caf
  }

  // the wiring
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
  const app = read('src/App.tsx'), css = read('src/components/browse/Browse.css'), vt = read('src/site/viewTransition.ts')
  const browse = read('src/components/browse/Browse.tsx'), category = read('src/components/browse/Category.tsx')
  assert('kept: App renders the left-behind page under its generation, the live one under the next',
    app.includes('<PlaceView key={`place-${left.gen}`} kept ') && app.includes('<PlaceView key={`place-${keptNow.gen}`}') && !/if \(widget\) return <div/.test(app))
  assert('kept: App drops it in an idle task, its own commit', app.includes('scheduleIdle(() => flushSync(() => setKept(dropped))'))
  assert('kept: the left-behind section is out of Tab and screen readers (inert, aria-hidden) and marked data-kept',
    app.includes(`data-kept={kept ? '' : undefined} inert={kept} aria-hidden={kept || undefined}`))
  const rule = css.match(/\.boards-view\[data-kept\] \{([^}]*)\}/)?.[1] ?? ''
  assert('kept: its contents are skipped with content-visibility: hidden, at no height', /content-visibility: hidden/.test(rule) && /block-size: 0/.test(rule))
  assert('kept: without content-visibility it is display: none', /@supports not \(content-visibility: hidden\) \{\s*\.boards-view\[data-kept\] \{\s*display: none/.test(css))
  assert('kept: the view transition never lands on a left-behind card', vt.includes(':not([data-kept] *)'))
  assert('kept: ALL and a category page freeze their window and clock while left behind',
    /useWindow\(kept\)/.test(browse) && /useHeldTick\(kept\)/.test(browse) && /useWindow\(kept\)/.test(category) && /useHeldTick\(kept\)/.test(category))
  assert('kept: a left-behind ALL names no page count, and its unmount leaves a fresh ALL\'s alone',
    browse.includes('    if (kept) return\n') && browse.includes('    return () => showPages()\n  }, [pg.pages, kept])') && !browse.includes('useLayoutEffect(() => () => showPages(), [])'))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/kept-place.ts')) {
  const { assert, done } = checker('kept-place')
  await keptPlaceChecks(assert)
  done('kept-place: all checks passed')
}
