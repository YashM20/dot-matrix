/**
 * Analytics (#151), the eager part: `track()`, `initAnalytics()` and `firstInput()`, and nothing else in first-load
 * JS. PostHog is opt-in: `./analytics/consent.ts` loads once the page has settled and gone idle, reads the stored
 * choice or asks (the banner, after the visitor's first input), and only after Allow does `./analytics/posthog.ts`
 * load `posthog-js` (its own chunk) and send anything.
 *
 * With no `VITE_POSTHOG_PROJECT_TOKEN` (local builds, CI, forks), or with `VITE_FLAG_ANALYTICS=kill`, both tests
 * below are constants: the bundler drops the lazy chunks and `track()` does nothing. The test stays inline at the
 * import so the bundler sees it.
 */
import { onSettled } from './settle'

export type TrackProps = Record<string, string | number | boolean | undefined>
type Sink = (name: string, props?: TrackProps) => void

const load = import.meta.env?.VITE_FLAG_ANALYTICS === 'kill' || !import.meta.env?.VITE_POSTHOG_PROJECT_TOKEN ? null : () => import('./analytics/consent')
const queue: [string, TrackProps | undefined][] = []
let sink: Sink | null = null

/** One event: a fixed name and ids only (`./analytics/sanitize.ts` drops anything else). Queued (40 at most) until PostHog is ready. */
export function track(name: string, props?: TrackProps) {
  if (!load) return
  if (sink) sink(name, props)
  else if (queue.length < 40) queue.push([name, props])
}

/** For the consent module: route events to `next` (`flush`: send the queued ones first), or drop them all (`null`). */
export function setSink(next: Sink | null, flush = false) {
  const q = queue.splice(0)
  sink = next ?? (() => {})
  if (next && flush) for (const [n, p] of q) next(n, p)
}

let input: Promise<void> | undefined
/**
 * Resolves once the visitor first presses, taps, types or turns the wheel on this page, after that press is let go.
 * Chrome stops looking for the page's largest paint at that input, so the consent banner shown after it can't become
 * the page's LCP element (#757); shown before it, on a phone it was larger than the page's own text. Listens from
 * `initAnalytics()`, so an input made before the consent module loads counts.
 */
export function firstInput(): Promise<void> {
  return input ??= new Promise(done => {
    const opts = { capture: true, passive: true }, kinds = ['pointerdown', 'keydown', 'wheel'] as const
    let ended = false
    // a tick after the gesture, so a banner never appears under a pointer that is still down
    const end = () => { if (ended) return; ended = true; for (const k of ['pointerup', 'pointercancel'] as const) removeEventListener(k, end, opts); setTimeout(done, 0) }
    const first = (e: Event) => {
      if (!e.isTrusted) return
      for (const k of kinds) removeEventListener(k, first, opts)
      if (e.type !== 'pointerdown') return end()
      for (const k of ['pointerup', 'pointercancel'] as const) addEventListener(k, end, opts)
      setTimeout(end, 3000)
    }
    for (const k of kinds) addEventListener(k, first, opts)
  })
}

/**
 * Called once by each page's entry (the app, the blog, the lab). Waits for the page's own content (`onSettled`, #757),
 * and on a prerendered page for the visitor to open it (#707): a prerender nobody opens counts no page view.
 */
export function initAnalytics() {
  if (!load || typeof window === 'undefined') return
  void firstInput()
  const go = () => void load().then(m => m.start(), () => {})
  onSettled(() => {
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 4000 })
    else setTimeout(go, 1500)
  })
}
