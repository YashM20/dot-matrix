/**
 * Windowed mounting for BROWSE (#182): one IntersectionObserver watches every slot, and only slots within a
 * screen's height of the viewport get their card. A card that falls further away unmounts (its canvas and
 * clock go with it); one that comes near mounts on the next frame, a few per frame, so a fast scroll or a long
 * jump never builds dozens of cards in one task. Cards that are mounted still pause off screen on their own
 * (DotCanvas's `useOnScreen`), as on the boards.
 * Kept behind a card page (`frozen`, ./kept.ts, #794), the window holds the cards it has: the observer still notes
 * what is near, but no card mounts or unmounts until the page shows again. A hidden page's slots read as far away,
 * and unmounting its cards then would be the teardown that keeping the page saves, one frame later.
 */
import { useEffect, useLayoutEffect, useState } from 'react'
import { useMinuteTick } from '../../hooks/useMinuteTick'

/** How far beyond the viewport a slot counts as near: one screen above and one below. */
const MARGIN = '100% 0px'
/** New cards mounted per animation frame. */
const PER_FRAME = 2

type Ref = (el: HTMLElement | null) => void

/** One grid's window (exported for scripts/verify/kept-place.ts, which drives it with a fake observer). */
export function createWindow(publish: (shown: ReadonlySet<string>) => void) {
  const near = new Set<string>(), els = new Map<string, HTMLElement>(), refs = new Map<string, Ref>()
  let shown: ReadonlySet<string> = new Set<string>(), raf = 0, frozen = false
  const pump = () => {
    raf = 0
    if (frozen) return
    const next = new Set([...shown].filter(k => near.has(k)))
    let added = 0
    for (const k of near) { if (added >= PER_FRAME) break; if (!next.has(k)) { next.add(k); added++ } }
    const changed = next.size !== shown.size || [...next].some(k => !shown.has(k))
    shown = next
    if (changed) publish(next)
    if ([...near].some(k => !next.has(k))) schedule()
  }
  const schedule = () => { if (!raf && !frozen) raf = requestAnimationFrame(pump) }
  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    for (const e of entries) {
      const k = (e.target as HTMLElement).dataset.slot
      if (k === undefined) continue
      if (e.isIntersecting) near.add(k); else near.delete(k)
    }
    schedule()
  }, { rootMargin: MARGIN })
  /** The ref for a slot keyed `key` (stable per key, so React never re-attaches it on a re-render). */
  const slot = (key: string): Ref => {
    let ref = refs.get(key)
    if (!ref) {
      ref = el => {
        const old = els.get(key)
        if (old && old !== el) { io?.unobserve(old); els.delete(key); near.delete(key); schedule() }
        if (!el || old === el) return
        els.set(key, el)
        if (io) io.observe(el); else { near.add(key); schedule() }
      }
      refs.set(key, ref)
    }
    return ref
  }
  /** Holds the window (`on`) or lets it follow the observer again. A thaw waits for the observer's next word: the
   * slots read as far away while hidden, and the frame that shows them again runs its rAF callbacks before the
   * observer has looked, so a pump then would unmount every card and mount them back two a frame. */
  const freeze = (on: boolean) => {
    frozen = on
    if (on) { cancelAnimationFrame(raf); raf = 0 }
  }
  return { slot, freeze, stop: () => { cancelAnimationFrame(raf); raf = 0 } }
}

/** `mounted`: the slot keys whose card may run now. `slot(key)`: the ref to put on that slot's element (it carries
 * `data-slot={key}`). `frozen`: kept behind a card page, nothing mounts or unmounts. */
export function useWindow(frozen = false) {
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set())
  const [win] = useState(() => createWindow(setMounted))
  useEffect(() => win.stop, [win])
  useLayoutEffect(() => win.freeze(frozen), [win, frozen])
  return { mounted, slot: win.slot }
}

/** The minute tick for a grid's clock cards, held while the grid is kept behind a card page (no hidden card re-renders
 * for it), and the current one again as it shows. */
export function useHeldTick(held: boolean) {
  const tick = useMinuteTick()
  const [shown, setShown] = useState(tick)
  if (!held && shown !== tick) setShown(tick)
  return held ? shown : tick
}
