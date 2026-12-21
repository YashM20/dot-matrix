/**
 * ALL or a category page kept behind a card page opened from it (#794, src/components/browse/kept.ts). A card opened
 * from ALL used to unmount ALL in the tap's own task (its grid's `removeChild`, every card's cleanup), at the 50 ms
 * long-task line. Checks:
 *  - `keptPlace`, walked the way App renders: ALL and a category page are kept behind a card page opened from them,
 *    PREV / NEXT keep the same one, Back shows it, a board or a card page loaded on its own keeps nothing, leaving the
 *    card page for somewhere else keeps the old place hidden until it unmounts, and many hops keep one place at most;
 *  - the window of a kept grid (`createWindow`'s `freeze`) mounts and unmounts no card while hidden, even when every
 *    slot reads as far away, and follows the observer again once shown;
 *  - the wiring: App renders the place under one key on both shells, hidden with `data-kept`, `inert` and
 *    `aria-hidden`; the CSS skips its contents with `content-visibility: hidden` (`display: none` without it); the
 *    view transition never lands on a kept card.
 * The browser side (Back lands on the same scroll and card) is nav's `back-all` probe.
 * Main fails it. On its own: `pnpm exec tsx scripts/verify/kept-place.ts`.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'

const ALL = 'EXPLORE|*', CAT = 'EXPLORE|@art', BOARD = 'EXPLORE|pond', MAKE = 'MAKE|tune'

export async function keptPlaceChecks(assert: Assert) {
  const { keptPlace, keepable } = await import('../../src/components/browse/kept')
  type S = { card: boolean; shown: string; kept: string }
  /** One App render: the kept place, and the state the render stores (App adjusts it during render until it holds). */
  const render = (last: S, card: boolean, shown: string, at = shown): S => {
    let s = last
    for (let i = 0; i < 4; i++) {
      const kept = keptPlace(s, card, shown, at)
      if (s.card === card && s.shown === shown && s.kept === kept) return s
      s = { card, shown, kept }
    }
    throw new Error('keptPlace never settles')
  }
  const start = (card: boolean, shown: string): S => ({ card, shown, kept: '' })

  assert('kept: ALL and a category page may be kept, a board or MAKE may not', keepable(ALL) && keepable(CAT) && !keepable(BOARD) && !keepable(MAKE) && !keepable('EXPLORE|@'))

  // ALL → card → NEXT → Back
  let s = render(start(false, ALL), true, ALL)
  assert('kept: a card opened from ALL keeps ALL behind it', s.kept === ALL, s.kept)
  s = render(s, true, ALL)
  assert('kept: NEXT and PREV keep the same ALL', s.kept === ALL, s.kept)
  s = render(s, false, ALL)
  assert('kept: Back shows ALL (nothing kept)', s.kept === '', s.kept)
  s = render(s, true, ALL)
  assert('kept: opening a card again keeps ALL again', s.kept === ALL, s.kept)

  // a category page, then leaving the card page for a board: hidden through the exit swap, then gone
  s = render(start(false, CAT), true, CAT)
  assert('kept: a card opened from a category page keeps it', s.kept === CAT, s.kept)
  s = render(s, false, CAT, BOARD)
  assert('kept: leaving the card page for a board keeps the category hidden through the exit', s.kept === CAT, s.kept)
  s = render(s, false, BOARD)
  assert('kept: once the board is shown, nothing is kept', s.kept === '', s.kept)
  s = render(render(start(false, ALL), true, ALL), false, ALL, MAKE)
  assert('kept: leaving for MAKE keeps ALL hidden through the exit too', s.kept === ALL && render(s, false, MAKE).kept === '')

  // nothing kept: a board, a card page loaded on its own, a card opened mid-swap
  assert('kept: a card opened from a board keeps nothing', render(start(false, BOARD), true, BOARD).kept === '')
  assert('kept: a card page loaded on its own mounts no ALL behind it', render(start(true, ALL), true, ALL).kept === '')
  assert('kept: a card opened while the exit swap still shows the old place keeps nothing', render(start(false, ALL), true, ALL, CAT).kept === '')
  s = render(render(start(false, ALL), true, ALL), true, ALL, CAT)
  assert('kept: a kept place that is no longer asked for is dropped', s.kept === '', s.kept)

  // hopping: never more than the one place
  s = start(false, ALL)
  const seen = new Set<string>()
  for (let i = 0; i < 50; i++) {
    s = render(s, true, ALL); seen.add(s.kept)
    s = render(s, true, ALL); seen.add(s.kept)
    s = render(s, false, ALL)
  }
  assert('kept: fifty hops between ALL and cards keep one place at most', seen.size === 1 && seen.has(ALL) && s.kept === '', [...seen].join())

  // the window of a kept grid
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
    win.freeze(true)
    io(false); run()
    assert('kept: a hidden grid whose slots read as far away unmounts no card', published.at(-1) === before && frames.length === 0, published.join(' | '))
    win.freeze(false); run()
    assert('kept: showing it again waits for the observer (no pump on the stale reading)', published.at(-1) === before, published.join(' | '))
    io(true); run()
    assert('kept: back on screen, the same cards stay mounted with no remount', published.at(-1) === before && published.length === count, published.join(' | '))
    io(false); run()
    assert('kept: shown again, the window follows the observer as before', published.at(-1) === '', published.join(' | '))
    win.stop()
  } finally {
    g.IntersectionObserver = saved.io; g.requestAnimationFrame = saved.raf; g.cancelAnimationFrame = saved.caf
  }

  // the wiring
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
  const app = read('src/App.tsx'), css = read('src/components/browse/Browse.css'), vt = read('src/site/viewTransition.ts')
  const browse = read('src/components/browse/Browse.tsx'), category = read('src/components/browse/Category.tsx')
  assert('kept: App renders the place under one key on both shells, kept behind a card page', /<PlaceView key="place" kept=\{!!kept\}/.test(app) && !/if \(widget\) return <div/.test(app))
  assert('kept: the kept section is out of Tab and screen readers (inert, aria-hidden) and marked data-kept', /data-kept=\{kept \? '' : undefined\} inert=\{kept\} aria-hidden=\{kept \|\| undefined\}/.test(app))
  const rule = css.match(/\.boards-view\[data-kept\] \{([^}]*)\}/)?.[1] ?? ''
  assert('kept: its contents are skipped with content-visibility: hidden, at no height', /content-visibility: hidden/.test(rule) && /block-size: 0/.test(rule))
  assert('kept: without content-visibility it is display: none', /@supports not \(content-visibility: hidden\) \{\s*\.boards-view\[data-kept\] \{\s*display: none/.test(css))
  assert('kept: the view transition never lands on a kept card', vt.includes(':not([data-kept] *)'))
  assert('kept: ALL and a category page freeze their window and clock while kept', /useWindow\(kept\)/.test(browse) && /useHeldTick\(kept\)/.test(browse) && /useWindow\(kept\)/.test(category) && /useHeldTick\(kept\)/.test(category))
  assert('kept: ALL names no page count while kept', /if \(kept\) return showPages\(\)/.test(browse))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/kept-place.ts')) {
  const { assert, done } = checker('kept-place')
  await keptPlaceChecks(assert)
  done('kept-place: all checks passed')
}
