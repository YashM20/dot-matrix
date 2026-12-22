/**
 * Board ⇄ widget page as a same-document view transition (docs/living-matter/X-advanced.md #18): the card's frame
 * flies between its place on the board and the widget page's stage. A transition animates raster snapshots, and a
 * scaled snapshot would blur the dot grid, so the flying frame carries no dots (`.vt-fly` hides its canvas in both
 * snapshots); the dots are drawn by the real canvas at their own pitch once the frame has landed. The rest of the page
 * cross-fades unscaled.
 *
 * Instant (exactly today's swap) without `document.startViewTransition`, in a hidden tab, or under reduced motion
 * (the OS setting or the ⌘K override, `src/site/motion.ts`). The update runs inside the transition callback
 * through `flush` (React's `flushSync`), and the new snapshot waits up to ~450 ms (28 polls) for the card to mount
 * (the widget page and the board are lazy); if it doesn't, the page cross-fades.
 *
 * `now` (Back to ALL or a category page): there is no card to land on. Those pages mount their cards on frames (an
 * IntersectionObserver, then a frame), and no frame runs while the update waits, so the card is never there in time
 * (#693). The transition could only cross-fade, and that cost a frame for the old snapshot, then a 250 ms fade over
 * the page (#707). So the page swaps at once, at the entry's own scroll; its cards dissolve in on their own as they
 * mount.
 *
 * Between the transition's start and its update the old view is on screen for its snapshot, so the scroll hold takes no
 * step on it (./history.ts `pauseHold`, #794). The update puts Back's scroll back first, on the old page, then blurs the
 * control that started it (the tapped OPEN, the back pill) before the swap (`blurLeaving`). Nothing after the swap
 * reads the layout: the browser lays the new view out once, for its snapshot.
 */
import { reducedMotion } from './motion'
import { pauseHold, restoreScroll } from './history'
const mark = (el: HTMLElement | null | undefined, on: boolean) => { if (el) { el.style.viewTransitionName = on ? 'dm-card' : ''; el.classList.toggle('vt-fly', on) } }

/**
 * Blurs the focused control if it is in the view about to leave (#794). React removing a focused element fires its
 * blur in the middle of the commit, and that forced a layout of the half-swapped page (14 to 20 ms on a phone at 4x
 * CPU). Blurred first, while the old page is still laid out, it costs nothing. Focus ends on the body either way.
 */
export function blurLeaving(): void {
  const a = document.activeElement as HTMLElement | null
  if (a && a !== document.body && a.closest?.('#main')) a.blur()
}

/**
 * Run `update` (the board ⇄ widget swap for card `slug`) as a view transition, or at once when one isn't possible.
 * `flush` commits the update synchronously (React: `flushSync`); `scroll` brings the landed card into view first,
 * unless Back or Forward is putting the entry's own scroll back (./history.ts `restoreScroll`). `now`: no card to land
 * on (above), so no transition.
 */
export function cardTransition(slug: string, update: () => void, flush: (fn: () => void) => void, scroll?: boolean, now?: boolean): void {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } }
  if (!doc.startViewTransition || doc.hidden || reducedMotion()) { blurLeaving(); return update() }
  // the scroll first, while the leaving page is laid out: the new view then needs no read to be put at its scroll
  if (now) { restoreScroll(); blurLeaving(); flush(update); return }
  const find = (not?: Element) => [...doc.querySelectorAll<HTMLElement>(`[data-card-id="${CSS.escape(slug)}"]`)].find(e => e !== not && e.isConnected)
  const from = find()
  let to: HTMLElement | undefined
  mark(from, true)
  // the update always runs, even for a transition that is skipped, so it ends the pause
  pauseHold(true)
  const done = () => mark(to, false)
  doc.startViewTransition(async () => {
    pauseHold(false)
    // Back / Forward: the entry's own scroll goes back before the new snapshot, and wins over bringing the card into
    // view (no frame runs while this callback waits, so the hold in ./history.ts would only catch up after it, #693).
    // It goes first, on the old page, laid out for its snapshot: after the swap it forced the new page's layout (#794)
    const held = restoreScroll()
    mark(from, false)
    blurLeaving()
    flush(update)
    for (let i = 0; !(to = find(from)) && i < 28; i++) await new Promise(r => setTimeout(r, 16))
    if (!held && scroll) to?.scrollIntoView({ block: 'center' })
    mark(to, true)
  }).finished.then(done, done)
}
