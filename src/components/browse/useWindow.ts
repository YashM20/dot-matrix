/**
 * Windowed mounting for BROWSE (#182): one IntersectionObserver watches every slot, and only slots within a
 * screen's height of the viewport get their card. A card that falls further away unmounts (its canvas and
 * clock go with it); one that comes near mounts on the next frame, a few per frame, so a fast scroll or a long
 * jump never builds dozens of cards in one task. Cards that are mounted still pause off screen on their own
 * (DotCanvas's `useOnScreen`), as on the boards.
 * Left behind a card page (`frozen`, ./kept.ts, #794), the window mounts no card, and its cards go in a task of their
 * own right after the card page's first frame. Waiting for idle time let each hidden card hear from its own observer
 * that it was off screen and render again to stop its frames: those renders joined the card page's own render and
 * held it back (the stage showed up to 75 ms later at 4x). App unmounts the rest of the page in a later idle task.
 */
import { useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { useMinuteTick } from '../../hooks/useMinuteTick'

/** How far beyond the viewport a slot counts as near: one screen above and one below. */
const MARGIN = '100% 0px'
/** New cards mounted per animation frame. */
const PER_FRAME = 2

type Ref = (el: HTMLElement | null) => void

/** One grid's window (exported for scripts/verify/kept-place.ts, which drives it with a fake observer). */
export function createWindow(publish: (shown: ReadonlySet<string>) => void) {
  const near = new Set<string>(), els = new Map<string, HTMLElement>(), refs = new Map<string, Ref>()
  let shown: ReadonlySet<string> = new Set<string>(), raf = 0, frozen = false, drain = () => {}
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
  /** Holds the window (`on`): no card mounts, and the cards it has go in a task after the next frame, their own commit
   * (`later`: that wait, swappable for a check). A thaw waits for the observer's next word. */
  const freeze = (on: boolean, later: (fn: () => void) => () => void = afterFrame) => {
    if (on === frozen) return
    frozen = on
    drain()
    drain = () => {}
    if (!on) return
    cancelAnimationFrame(raf); raf = 0
    drain = later(() => { if (frozen && shown.size) { shown = new Set(); flushSync(() => publish(shown)) } })
  }
  return { slot, freeze, stop: () => { cancelAnimationFrame(raf); raf = 0; drain() } }
}

/** `fn` in a task of its own after the next frame, ahead of the observers' word on that frame; returns its cancel. */
function afterFrame(fn: () => void) {
  let t = 0
  const raf = requestAnimationFrame(() => { t = window.setTimeout(fn, 0) })
  return () => { cancelAnimationFrame(raf); window.clearTimeout(t) }
}

/** `mounted`: the slot keys whose card may run now. `slot(key)`: the ref to put on that slot's element (it carries
 * `data-slot={key}`). `frozen`: left behind a card page, nothing mounts, and the cards drain in idle time. */
export function useWindow(frozen = false) {
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set())
  const [win] = useState(() => createWindow(setMounted))
  useEffect(() => win.stop, [win])
  useLayoutEffect(() => win.freeze(frozen), [win, frozen])
  return { mounted, slot: win.slot }
}

/** The minute tick for a grid's clock cards, held while the grid is left behind a card page (no hidden card
 * re-renders for it). */
export function useHeldTick(held: boolean) {
  const tick = useMinuteTick()
  const [shown, setShown] = useState(tick)
  if (!held && shown !== tick) setShown(tick)
  return held ? shown : tick
}
