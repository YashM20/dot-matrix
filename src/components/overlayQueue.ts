/**
 * When a card's control overlay mounts (#794). The overlay (./ControlOverlay.tsx) puts two to four elements over each
 * control: a real button or range for the keyboard and screen readers, and a hit pad that sets `touch-action`. A board
 * like /desk/ has 52 controls, so mounting every overlay with its cards made one long style and layout pass. Each card's
 * overlay now waits for its turn, one card per task:
 *
 * - a card near the screen goes first (the first-draw queue's rules, ./firstDraw.ts: within `NEAR` of the viewport, on
 *   screen before the margin), so its hit pads are there before a finger or a mouse can reach it;
 * - every other card goes in idle time, one per idle callback, so a keyboard or screen reader user finds every card's
 *   controls in page order a moment after load, without a scroll. No card waits more than `IDLE_TIMEOUT_MS` from its
 *   request: past it, the cards still waiting go one per task without waiting for idle time, so a page that is never
 *   idle (live cards at 4x CPU) still has every control within about two seconds, not two seconds a card.
 *
 * A granted card reports back (`done`) after its overlay's first frame; the next one goes in a new task. Nothing about
 * the card's pixels changes. Framework-free; `observe`, `post`, `later`, `idle` and `now` are swappable so
 * `scripts/verify/overlay-queue.ts` drives it in Node.
 */
import { createDrawQueue, type DrawQueueOptions } from './firstDraw'

export interface OverlayQueueOptions extends DrawQueueOptions {
  /** Run `fn` when the page is idle, or after `timeout` ms at the latest. Returns a cancel. Default: `requestIdleCallback`,
   *  else a 200 ms timer. */
  idle?: (fn: () => void, timeout: number) => () => void
  /** The clock for each card's deadline, in ms. Default: `performance.now`. */
  now?: () => number
}
export interface OverlayQueue {
  /** Ask for the overlay of the card at `el`; `grant` is called once, when it is the card's turn. Returns a cancel. */
  request(el: Element, grant: () => void): () => void
  /** The granted card's overlay is on screen: the next one goes in a new task. */
  done(el: Element): void
}

/** The longest a card off screen waits for an idle moment from its request; past it, it goes in the next free task. */
export const IDLE_TIMEOUT_MS = 2000

export function createOverlayQueue(opts: OverlayQueueOptions = {}): OverlayQueue {
  const near = createDrawQueue(opts)
  const idle = opts.idle ?? idleCallback, now = opts.now ?? (() => performance.now())
  const post = opts.post ?? (fn => { setTimeout(fn, 0) })
  // cards not granted yet, in the order they asked: the sweep takes them one at a time, each by its deadline
  const waiting: { el: Element; go: () => void; by: number }[] = []
  let sweep: (() => void) | null = null
  const next = () => {
    if (sweep || !waiting.length) return
    const run = () => { sweep = null; waiting[0]?.go(); next() }, wait = waiting[0].by - now()
    if (wait > 0) { sweep = idle(run, wait); return }
    // past the deadline: a task of its own, cancellable like an idle callback
    let live = true
    sweep = () => { live = false }
    post(() => { if (live) run() })
  }
  return {
    request(el, grant) {
      let given = false
      const drop = () => { const i = waiting.indexOf(ask); if (i >= 0) waiting.splice(i, 1); if (!waiting.length) { sweep?.(); sweep = null } }
      const ask = { el, by: now() + IDLE_TIMEOUT_MS, go: () => { if (given) return; given = true; drop(); stopNear(); grant() } }
      // near the screen: the draw queue's turn (it stops watching the card itself when it grants)
      const stopNear = near.request(el, () => { if (given) { near.done(el); return } given = true; drop(); grant() })
      waiting.push(ask); next()
      return () => { drop(); stopNear() }
    },
    done: el => near.done(el),
  }
}

function idleCallback(fn: () => void, timeout: number): () => void {
  const g = globalThis as typeof globalThis & { requestIdleCallback?: Window['requestIdleCallback']; cancelIdleCallback?: Window['cancelIdleCallback'] }
  if (typeof g.requestIdleCallback === 'function' && typeof g.cancelIdleCallback === 'function') {
    const id = g.requestIdleCallback(() => fn(), { timeout: Math.ceil(timeout) })
    return () => g.cancelIdleCallback!(id)
  }
  const id = setTimeout(fn, Math.min(200, timeout))
  return () => clearTimeout(id)
}

let shared: OverlayQueue | undefined
/** The page's queue (lazily created; browser only). */
export const overlayTurns = (): OverlayQueue => (shared ??= createOverlayQueue())
