/**
 * A source env that also pauses while its cards are off screen (#130). `hidden()` reads true when the tab is hidden
 * or when every element matching `selector` is away from the viewport; an IntersectionObserver calls the source's
 * visibility callback, so its transports pause and resume exactly as they do for a hidden tab (no second poller).
 * Elements are looked up each time the source starts (a board subscribes after its cards are in the DOM). With no
 * matching element, or no IntersectionObserver, only the tab's visibility counts.
 */
import { browserEnv, type SourceEnv } from './source'

/** How far outside the viewport a card still counts as on screen (DotCanvas wakes its cards at the same margin). */
const MARGIN = 64

export function inViewEnv(selector: string): () => SourceEnv {
  return () => {
    const env = browserEnv()
    if (typeof document === 'undefined' || typeof IntersectionObserver === 'undefined') return env
    const seen = new Map<Element, boolean>()
    const offScreen = () => seen.size > 0 && ![...seen.values()].some(Boolean)
    const near = (el: Element) => {
      const r = el.getBoundingClientRect()
      return r.bottom >= -MARGIN && r.top <= innerHeight + MARGIN && r.right >= -MARGIN && r.left <= innerWidth + MARGIN
    }
    return {
      ...env,
      hidden: () => env.hidden() || offScreen(),
      onVisibility: cb => {
        const offTab = env.onVisibility(cb)
        const io = new IntersectionObserver(entries => { for (const e of entries) seen.set(e.target, e.isIntersecting); cb() }, { rootMargin: `${MARGIN}px` })
        // seed from layout now, so a card that opens off screen sends no request before the first observer callback
        for (const el of document.querySelectorAll(selector)) { seen.set(el, near(el)); io.observe(el) }
        return () => { offTab(); io.disconnect(); seen.clear() }
      },
    }
  }
}
