/**
 * The loading sign (#919): a card whose first dots are late shows a faint unlit dot grid, pulsing (./waitSign.css).
 * The card's drawing area carries `data-sign`. Once it is on screen this module writes `data-wait`, and the CSS shows
 * the sign after `SIGN_MS`, so a card that draws sooner never shows it. The first frame with dots writes `data-drawn`
 * and the sign is gone for good. All of it goes straight to the DOM, so no card renders again.
 *
 * The delay is the CSS animation's own: the sign comes and keeps pulsing on the compositor while the main thread is
 * busy. The one input from here is `--wait-in`, the delay still left when some of it went by already: a slot's ghost
 * (src/components/browse/Slot.tsx) that waited hands its wait on to the card that replaces it, so the sign doesn't
 * blink off and on again.
 */

/** The wait before the sign shows (ms); ./waitSign.css has the same default (scripts/verify/wait-sign.ts checks both). */
export const SIGN_MS = 300
/** A ghost's wait carries over to the card that mounts in its slot this soon after it went (ms). */
const HANDOVER_MS = 1000
/** A wait this much short of the whole delay still gets the CSS default (ms). */
const SLACK_MS = 50

/** When each slot (or lone card) came on screen and is still waiting; a stopped one keeps its time a moment. */
const since = new WeakMap<Element, number>(), parked = new WeakMap<Element, { t0: number; at: number }>()
const anchor = (el: Element) => el.closest('[data-slot]') ?? el
let io: IntersectionObserver | null = null

/** Start `el`'s wait (`t0`: when it came on screen, or a ghost's time handed on). */
function begin(el: HTMLElement, at: number, now: number) {
  const a = anchor(el), p = parked.get(a), t0 = since.get(a) ?? (p && now - p.at < HANDOVER_MS ? p.t0 : at)
  parked.delete(a); since.set(a, t0)
  // the CSS default is the whole wait: a custom property is written only when some of it went by already (a
  // handed-on ghost, a late look), since setting one restyles everything inside the card
  const left = Math.round(SIGN_MS - (now - t0))
  if (left < SIGN_MS - SLACK_MS) el.style.setProperty('--wait-in', `${left}ms`)
  else el.style.removeProperty('--wait-in')
  el.setAttribute('data-wait', '')
}

function seen(entries: IntersectionObserverEntry[]) {
  const now = performance.now()
  for (const e of entries) {
    const el = e.target as HTMLElement
    fresh.delete(el)
    if (el.hasAttribute('data-drawn')) { io?.unobserve(el); continue }
    if (!e.isIntersecting) { since.delete(anchor(el)); el.removeAttribute('data-wait'); continue }
    // already waiting (a look got there first): its clock and its animation stay as they are
    if (!el.hasAttribute('data-wait')) begin(el, e.time, now)
  }
}

/**
 * Cards the observer has not reported yet. A card alone on its page warms up ahead of other queued work (`postAhead`,
 * src/widgets/slices.ts), and that held the observer's callback back until the card drew, so its sign never came.
 * Frames still run between those slices: a card still unreported two frames after it mounted is looked at then, as
 * from the first of them. Anywhere else the observer has reported every card by that time, so the look costs nothing.
 */
const fresh = new Map<HTMLElement, number>()
let looking = 0
function look(from: number) {
  looking = 0
  const now = performance.now(), h = innerHeight, w = innerWidth
  for (const [el, at] of fresh) {
    if (at > from) continue // mounted after the first of the two frames: its turn is the next look
    fresh.delete(el)
    if (!el.isConnected || el.hasAttribute('data-drawn') || el.hasAttribute('data-wait')) continue
    const r = el.getBoundingClientRect()
    if (r.height > 0 && r.bottom > 0 && r.top < h && r.right > 0 && r.left < w) begin(el, from, now)
  }
  if (fresh.size) looking = soon()
}
const soon = () => requestAnimationFrame(() => { const from = performance.now(); requestAnimationFrame(() => look(from)) })

/**
 * Watch a `data-sign` element until its first dots (a ref callback; returns the cleanup). `first`: look two frames on
 * too (a card); a ghost leaves it to the observer, since reading the layout of ALL's skipped slots costs.
 */
export function watchWait(el: HTMLElement | null, first = true): (() => void) | undefined {
  if (!el || el.hasAttribute('data-drawn') || typeof IntersectionObserver === 'undefined') return
  io ??= new IntersectionObserver(seen)
  io.observe(el)
  if (first) { fresh.set(el, performance.now()); looking ||= soon() }
  return () => {
    io?.unobserve(el)
    fresh.delete(el)
    const a = anchor(el), t0 = since.get(a)
    if (t0 !== undefined && !el.hasAttribute('data-drawn')) parked.set(a, { t0, at: performance.now() })
    since.delete(a)
  }
}
/** An empty slot's ghost: the observer alone. */
export const watchGhost = (el: HTMLElement | null) => watchWait(el, false)

const drawn = new WeakSet<Element>()
/** The surface `el` (a card's canvas or SVG box) has drawn dots: its card's sign goes for good. Cheap per frame. */
export function markDrawn(el: Element | null) {
  if (!el || drawn.has(el)) return
  const box = el.closest('[data-sign]')
  // a surface not on the page yet tries again with its next frame
  if (!box && !el.isConnected) return
  drawn.add(el)
  if (!box) return
  box.setAttribute('data-drawn', '')
  box.removeAttribute('data-wait')
  io?.unobserve(box)
  const a = anchor(box)
  since.delete(a); parked.delete(a)
}
