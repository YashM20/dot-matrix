/**
 * Prefetch on intent (#346): a board's or the card page's chunk starts loading once the visitor shows they are about
 * to open it, so the bytes arrive under the exit dissolve instead of after it. A hover waits `DWELL_MS`, so a pointer
 * sweeping across the tab row evaluates no board module mid-animation; focus and a press start at once (iOS Safari
 * focuses no button on a tap). A card itself is intent too (#752): the pointer resting on it for `CARD_DWELL_MS`, or a
 * finger touching it, fetches the card page and the card's board, at most `MAX_LIVE` at once, and never for a visitor
 * on Save-Data or a 2g link. Every prefetch is quiet (`prefetching` in ./stale-deploy.ts): a chunk that fails here
 * reloads nothing, and the open that needs it fetches again. First-load code, kept tiny.
 */
import { prefetching } from './stale-deploy'
import { prefetchBoard } from '../widgets/manifest'
import { loadWidgetPage } from '../components/widget/chunk'
import { loadBoardPage } from '../components/boardChunk'

/** How long a hover rests on a target before its chunk loads. */
export const DWELL_MS = 60
let timer: ReturnType<typeof setTimeout> | undefined
const cancel = () => { clearTimeout(timer); timer = undefined }

/** Handlers to spread on anything that opens a chunk: hover after the dwell, focus and press at once. */
export function intent(load: () => void) {
  return {
    onPointerEnter: () => { cancel(); timer = setTimeout(() => { timer = undefined; load() }, DWELL_MS) },
    onPointerLeave: cancel,
    onFocus: load,
    onPointerDown: load,
  }
}

/** A view's chunk, fetched once: calls while it loads share the load, and a failed fetch may try again. */
const once = (load: () => Promise<unknown>) => { let p: Promise<void> | undefined; return () => (p ??= prefetching(load).then(() => {}, () => { p = undefined })) }
/** The card page's chunk (WidgetPage), kept where the page's view renders it from at once (#752). */
export const prefetchCardPage = once(loadWidgetPage)
/** The board view's chunk (#785), the same for every board. */
export const prefetchBoardView = once(loadBoardPage)
/** A board's page: the board view and the board's own chunk, side by side. */
export const prefetchBoardPage = (id: string) => { void prefetchBoardView(); void prefetchBoard(id) }
/** ALL's chunk (Browse): the ALL chip on a board. */
export const prefetchBrowse = once(() => import('../components/browse/Browse'))
/** A category page's chunk (#724): a category tab. */
export const prefetchCategory = once(() => import('../components/browse/Category'))
/** ABOUT's chunk: the ABOUT tab. */
export const prefetchAbout = once(() => import('../components/About'))

/** How long the pointer rests on a card before its page loads (#752): longer than a tab's, as a card is big and a
 * pointer crosses several on its way anywhere. */
export const CARD_DWELL_MS = 80
/** Card prefetches loading at once, and waiting (the oldest waiting one drops: the pointer has moved on). */
export const MAX_LIVE = 2, MAX_WAITING = 4
/** What the page can read of the visitor's link (`navigator.connection`, Chromium only). */
export interface Link { saveData?: boolean; effectiveType?: string }
/** The visitor asked to save data, or the link is 2g or slow-2g: nothing loads on a guess. */
export const thrifty = (link: Link | undefined) => !!link && (link.saveData === true || /(^|-)2g$/.test(link.effectiveType ?? ''))

/** A queue of keyed loads: at most `live` in flight, a key once while it waits or loads, at most `waiting` waiting. */
export function capped(live = MAX_LIVE, waiting = MAX_WAITING) {
  const busy = new Set<string>(), queue = new Map<string, () => Promise<unknown>>()
  const pump = () => {
    for (const [key, load] of queue) {
      if (busy.size >= live) return
      queue.delete(key); busy.add(key)
      void load().catch(() => {}).finally(() => { busy.delete(key); pump() })
    }
  }
  return (key: string, load: () => Promise<unknown>) => {
    if (busy.has(key) || queue.has(key)) return
    queue.set(key, load)
    if (queue.size > waiting) queue.delete(queue.keys().next().value!)
    pump()
  }
}

/** A link to a card's page (`widgetPath`), wherever its markup lives. */
const cardLink = (t: EventTarget | null) => (t instanceof Element ? t.closest('a[href*="/widget/"]') : null)
/** A card's grid slot, the card and its row: ALL's and a category page's (`data-card-board` names its board) and a board's. */
const cardSlot = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('.browse-item, .dot-slot') : null)
/** Pointer enter and leave of `el` itself, not of its children (`pointerover` and `pointerout` bubble). */
const crosses = (el: Element | null, e: PointerEvent) => !!el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))

/**
 * Prefetch on intent for cards, with one set of listeners on the document (no listener per card), so a card's OPEN
 * and the card itself work the same whatever markup they have and however many cards a grid mounts:
 *  - a link to a card page (OPEN, the name) loads the card page like any `intent` target;
 *  - a card's slot loads the card page and the card's board once the pointer has rested on it for `CARD_DWELL_MS`, or
 *    at once on a touch or press, through the capped queue and never on a thrifty link.
 * Returns the cleanup, for an effect.
 */
export function watchCards(): () => void {
  const on = intent(prefetchCardPage), load = capped()
  const card = (slot: HTMLElement) => {
    if (thrifty((navigator as Navigator & { connection?: Link }).connection)) return
    load('page', prefetchCardPage)
    const board = slot.dataset.cardBoard
    if (board) load(`board:${board}`, () => prefetchBoard(board))
  }
  let rest: ReturnType<typeof setTimeout> | undefined, resting: HTMLElement | null = null
  const settle = () => { clearTimeout(rest); rest = undefined; resting = null }
  const over = (e: PointerEvent) => {
    if (crosses(cardLink(e.target), e)) on.onPointerEnter()
    const slot = cardSlot(e.target)
    if (e.pointerType === 'touch' || !slot || slot === resting) return
    settle(); resting = slot
    rest = setTimeout(() => { settle(); card(slot) }, CARD_DWELL_MS)
  }
  const out = (e: PointerEvent) => {
    if (crosses(cardLink(e.target), e)) on.onPointerLeave()
    if (resting && cardSlot(e.target) === resting && crosses(resting, e)) settle()
  }
  const down = (e: PointerEvent) => {
    if (cardLink(e.target)) prefetchCardPage()
    const slot = cardSlot(e.target)
    if (slot) { settle(); card(slot) }
  }
  const focus = (e: Event) => { if (cardLink(e.target)) prefetchCardPage() }
  const ons: [string, EventListener][] = [['pointerover', over as EventListener], ['pointerout', out as EventListener], ['focusin', focus], ['pointerdown', down as EventListener]]
  for (const [t, f] of ons) document.addEventListener(t, f, { passive: true })
  return () => { settle(); for (const [t, f] of ons) document.removeEventListener(t, f) }
}
