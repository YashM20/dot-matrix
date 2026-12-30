/**
 * First draws, one card per task, near the screen only (#312). A grid card (one with an entrance: the boards, BROWSE)
 * asks here once its entrance delay has run out, and samples its first frame only when this queue says so:
 *
 * - only while the card is within `NEAR` of the viewport (a card further down the page waits until a scroll brings it
 *   near, so a phone's first load samples the two or three cards it shows instead of the whole board);
 * - one card at a time: the next card is let go in a new task after the last one has drawn (`done`), so a board's
 *   first paint is many short tasks instead of a few long ones (Total Blocking Time);
 * - cards on screen before cards in the margin, then in the order they asked (the entrance's diagonal stagger);
 * - a card that has to warm up first (`prepare`) gives its turn back while it warms (`release`), so the ready cards behind
 *   it draw meanwhile, and asks again once warm, in the place it had (#929). Warm-ups start one at a time: the next card
 *   with a warm-up goes when the last one is warm, or `WARM_MS` after it started, whichever comes first. So warm-ups
 *   start as they did when they held the turn, and none waits behind another for more than `WARM_MS`.
 *
 * The card's pixels never change: only when its first frame is sampled. Framework-free; `observe` and `post` are
 * swappable so `scripts/verify/first-draw.ts` drives it in Node.
 */

/** How far beyond the viewport a card counts as near: half a screen on every side. */
export const NEAR = '50%'
/** A granted card that never reports back (it threw, or unmounted mid-render) frees its turn after this many ms. */
export const STUCK_MS = 250
/** A warm-up has the warm-up turn to itself for at most this many ms; then the next card's warm-up may start beside it. */
export const WARM_MS = 250

export interface Sight {
  /** Within `NEAR` of the viewport. */
  near: boolean
  /** On the screen itself. */
  seen: boolean
}
export interface DrawQueueOptions {
  /** Watch `el`; `report` gets its sight now and on every change. Returns a stop function. Default: one shared IntersectionObserver. */
  observe?: (el: Element, report: (s: Sight) => void) => () => void
  /** Run `fn` in a later task. Default: a MessageChannel post (not clamped like a nested setTimeout). */
  post?: (fn: () => void) => void
  /** A timer for the stuck-card fallback. */
  later?: (fn: () => void, ms: number) => () => void
}
export interface DrawQueue {
  /**
   * Ask for a first draw of the card at `el`; `grant` is called once, when it is the card's turn. `warms`: the card may
   * warm up when granted, so it goes only while no other warm-up has the warm-up turn. A card that `release`d its turn
   * asks again in its old place. Returns a cancel (which also frees the card's turn, and its warm-up turn).
   */
  request(el: Element, grant: () => void, warms?: boolean): () => void
  /**
   * The card at `el` warms up before it draws: its turn (or its ask, if it was waiting) goes to the next card, and it
   * takes the warm-up turn. It keeps its place for its next `request`.
   */
  release(el: Element): void
  /** The granted card has drawn: the next one goes in a new task. */
  done(el: Element): void
  /** Cards granted so far (a check reads it). */
  readonly granted: number
}

interface Ask { el: Element; grant: () => void; seq: number; sight: Sight | null; stop: () => void; warms: boolean }

export function createDrawQueue(opts: DrawQueueOptions = {}): DrawQueue {
  const observe = opts.observe ?? sharedObserver()
  const post = opts.post ?? channelPost()
  const later = opts.later ?? ((fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id) })
  const asks = new Map<Element, Ask>()
  /** Cards warming up after a `release`, with their place in the queue. */
  const warming = new Map<Element, number>()
  let seq = 0, granted = 0, busy: Element | null = null, busySeq = 0, unstick: (() => void) | null = null, posted = false
  let warmer: Element | null = null, unwarm: (() => void) | null = null

  const free = () => { busy = null; unstick?.(); unstick = null; schedule() }
  const freeWarm = () => { warmer = null; unwarm?.(); unwarm = null; schedule() }
  /** `el` is warm, or gone: it leaves the warming list, and frees the warm-up turn if it has it. Returns its place. */
  const warmed = (el: Element) => {
    const at = warming.get(el)
    warming.delete(el)
    if (warmer === el) freeWarm()
    return at
  }
  function schedule() { if (!posted && !busy) { posted = true; post(pump) } }
  function pump() {
    posted = false
    if (busy) return
    let best: Ask | null = null
    for (const a of asks.values()) {
      if (!a.sight?.near || (a.warms && warmer)) continue
      if (!best || (a.sight.seen && !best.sight!.seen) || (a.sight.seen === best.sight!.seen && a.seq < best.seq)) best = a
    }
    if (!best) return
    asks.delete(best.el); best.stop()
    busy = best.el; busySeq = best.seq; granted++
    unstick = later(() => { if (busy === best!.el) free() }, STUCK_MS)
    best.grant()
  }
  return {
    request(el, grant, warms = false) {
      const ask: Ask = { el, grant, seq: warmed(el) ?? seq++, sight: null, stop: () => {}, warms }
      asks.set(el, ask)
      ask.stop = observe(el, s => { ask.sight = s; if (s.near) schedule() })
      return () => {
        if (asks.get(el) === ask) { asks.delete(el); ask.stop() }
        warmed(el)
        if (busy === el) free()
      }
    },
    release(el) {
      const ask = asks.get(el)
      if (ask) { asks.delete(el); ask.stop() } else if (busy !== el) return
      warming.set(el, ask ? ask.seq : busySeq)
      unwarm?.(); warmer = el
      unwarm = later(() => { if (warmer === el) freeWarm() }, WARM_MS)
      if (busy === el) free()
    },
    done(el) { if (busy === el) free() },
    get granted() { return granted },
  }
}

/** One IntersectionObserver for every waiting card; without one, every card counts as seen. */
function sharedObserver(): NonNullable<DrawQueueOptions['observe']> {
  if (typeof IntersectionObserver === 'undefined') return (_el, report) => { report({ near: true, seen: true }); return () => {} }
  const reports = new Map<Element, (s: Sight) => void>()
  let io: IntersectionObserver | null = null
  const make = () => new IntersectionObserver(entries => {
    const h = window.innerHeight, w = window.innerWidth
    for (const e of entries) {
      const r = e.boundingClientRect
      reports.get(e.target)?.({ near: e.isIntersecting, seen: e.isIntersecting && r.bottom > 0 && r.top < h && r.right > 0 && r.left < w })
    }
  }, { rootMargin: NEAR })
  return (el, report) => {
    io ??= make()
    reports.set(el, report); io.observe(el)
    return () => { reports.delete(el); io?.unobserve(el) }
  }
}

function channelPost(): NonNullable<DrawQueueOptions['post']> {
  if (typeof MessageChannel === 'undefined') return fn => { setTimeout(fn, 0) }
  const ch = new MessageChannel(), queue: (() => void)[] = []
  ch.port1.onmessage = () => queue.shift()?.()
  return fn => { queue.push(fn); ch.port2.postMessage(0) }
}

let shared: DrawQueue | undefined
/** The page's queue (lazily created; browser only). */
export const firstDraws = (): DrawQueue => (shared ??= createDrawQueue())
