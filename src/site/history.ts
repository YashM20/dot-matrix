/**
 * Back and Forward for sheets and the scroll (#38, docs/POLISH-PLAN.md N4, N5). Every URL call goes through ./safe-url.
 *  - Sheets: a phone sheet (the boards and TOOLS sheets, the palette on phones, a site bar popover on phones) is a
 *    history entry while it is open. `sheetEntry` pushes `{ sheet }` at the same URL, and Back closes the sheet. A
 *    sheet closed any other way (DONE, Escape, the scrim, a pick) goes Back off its own entry once it is gone, so no
 *    entry is left behind. A pick that moves to another view `push`es, which replaces the sheet's entry instead.
 *  - Scroll (`keepScroll`, the app only): the browser leaves the scroll alone (`scrollRestoration = 'manual'`). Each
 *    entry keeps the scroll it was left at (`y`), written as the page scrolls and before each push. Back and Forward
 *    put it back once the old view has left and the new one is tall enough, holding it while the view mounts, until
 *    the reader scrolls, taps or types. A new entry has no `y`: the app puts a new view at the top.
 *  - Category (#724): the picker's open category used to be a tab with no URL of its own (#693 kept it in the entry).
 *    A category is a page now (`/<category>/`), and a board names its category, so the URL restores it. A card opened
 *    from a category page keeps it as its origin (`from: '<category>'`), and its back pill goes back to that entry.
 *  - Pages (#691): ALL names how many pages of cards it shows (`showPages`); each save writes that into the entry, and
 *    SHOW MORE writes it at once. A push doesn't carry it on, since it belongs to ALL's own entry. ALL mounting again
 *    (Back from a card, a reload) opens `entryPages()` pages, so the scroll it held is there to go back to.
 */
import { isLeaving, pushUrl, replaceUrl } from './safe-url'

/** Where a card page was opened from in this tab (#693): `all` (ALL), a category's id (#724) or a board's id, and how
 * many entries back that is (1, plus one per PREV / NEXT). The card page's back pill goes back that far, so ALL keeps
 * its filters and scroll, and a category its scroll. */
export type Origin = { from: string; hops: number }
type Entry = { sheet?: string; y?: number; pages?: number } & Partial<Origin>
const entry = (): Entry => { const s: unknown = history.state; return s && typeof s === 'object' ? s as Entry : {} }
export const entryOrigin = (): Origin | undefined => { const { from, hops } = entry(); return from && hops ? { from, hops } : undefined }
/** The origin for a card page opened from this one (PREV / NEXT): the same place, one entry further. */
export const nextOrigin = (): Origin | undefined => { const o = entryOrigin(); return o && { from: o.from, hops: o.hops + 1 } }

/** The open sheets' entries, each with what closes its sheet. */
const open = new Map<string, () => void>()
let seq = 0, keeping = false, lastY = 0, holding = false, saveTimer = 0, closing = false, pages: number | undefined, paused = false

/** The scroll this entry was left at, if it has one (Back and Forward put it back; a new entry has none). */
export const entryY = (): number | undefined => entry().y
/** How many pages of cards ALL showed on this entry (#691), if it named any. */
export const entryPages = (): number | undefined => entry().pages
/**
 * ALL's page count, or none once it unmounts: each save writes it into the entry. `now` (SHOW MORE) writes it into
 * this entry at once, so a reload keeps it too. Mounting only names it: the entry may still be the one being left.
 */
export const showPages = (n?: number, now = false) => {
  pages = n
  if (now && keeping && !entry().sheet) replaceUrl(location.href, { ...entry(), pages: n })
}

/** Writes the scroll the reader left this entry at into it (the app only). Leaving the entry ends a hold on it. */
function saveY(y?: number) {
  window.clearTimeout(saveTimer)
  if (!keeping) return
  stopHold()
  replaceUrl(location.href, { ...entry(), y: Math.round(y ?? lastY), pages })
}

/**
 * A history entry: the scroll goes into the entry being left, then the new one is pushed. On top of an open sheet's
 * entry it replaces that entry (the sheet closes as the view moves, and Back skips it).
 */
export function push(to: string, origin?: Origin) {
  const next = origin ? { ...origin } : null
  if (entry().sheet) return replaceUrl(to, next)
  saveY()
  dropRoom()
  pushUrl(to, next)
}

/**
 * An open sheet's history entry; `onBack` closes the sheet when Back (or Forward) leaves it. Returns the call for
 * when the sheet is gone, by any path: it goes Back off the sheet's entry if that is still the top one. That waits a
 * task, so a pick that closes the sheet and moves to a view replaces the entry first. A sheet opened over another
 * sheet's entry (TOOLS → SEARCH) takes that entry over.
 */
export function sheetEntry(onBack: () => void): () => void {
  const id = `s${++seq}`
  const over = entry().sheet
  if (over) { open.delete(over); replaceUrl(location.href, { ...entry(), sheet: id }) }
  else { saveY(); pushUrl(location.href, { sheet: id }) }
  open.set(id, onBack)
  listen()
  return () => {
    open.delete(id)
    window.setTimeout(() => { if (entry().sheet === id && !isLeaving()) { closing = true; history.back() } }, 0)
  }
}

/** A native popover (`popover="auto"`) is a sheet entry while it is open, if `media` matched as it opened. */
export function popoverEntry(el: HTMLElement, media: string): () => void {
  let gone: (() => void) | undefined
  const toggle = (e: Event) => {
    if ((e as ToggleEvent).newState === 'open') { if (!gone && matchMedia(media).matches) gone = sheetEntry(() => { try { el.hidePopover() } catch { /* already gone */ } }) }
    else { gone?.(); gone = undefined }
  }
  el.addEventListener('toggle', toggle)
  return () => { el.removeEventListener('toggle', toggle); gone?.() }
}

let listening = false
function listen() {
  if (listening) return
  listening = true
  addEventListener('popstate', () => {
    window.clearTimeout(saveTimer) // a pending write belongs to the entry just left
    const at = entry()
    let closed = closing
    closing = false
    for (const [id, close] of open) if (id !== at.sheet) { open.delete(id); close(); closed = true }
    // a sheet opening or closing leaves the page where it is
    if (keeping && !closed && !at.sheet) hold(at.y ?? 0)
  })
}

const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
let stopHold = () => {}, swapping = () => false, lay: (() => void) | undefined
/** The scroll a hold put back before its swap (`restoreScroll`), while that hold lasts; -1 for none. */
let laidY = -1

/**
 * Room for a scroll put back before the new view is there (#794): the root is at least `y` and a screen tall, so the
 * scroll is not clamped by the page that is leaving or by the new one while its cards mount. `100vh` is never less than
 * the window's height, and needs no read. A ResizeObserver on the body (it fires after layout, so its reads cost
 * nothing) drops the room once the page's own content is tall enough, and keeps a held scroll in place; the room goes
 * at the latest `MAX` ms on, or when another view or hold starts.
 */
let roomY = -1, roomTimer = 0, watch: ResizeObserver | undefined
function makeRoom(y: number) {
  roomY = y
  document.documentElement.style.minHeight = `calc(${y}px + 100vh)`
  window.clearTimeout(roomTimer)
  roomTimer = window.setTimeout(dropRoom, MAX)
  if (!watch && typeof ResizeObserver === 'function') {
    watch = new ResizeObserver(es => laidOut(es[0].borderBoxSize?.[0]?.blockSize ?? es[0].contentRect.height))
    watch.observe(document.body)
  }
}
function dropRoom() {
  window.clearTimeout(roomTimer)
  if (roomY >= 0) document.documentElement.style.minHeight = ''
  roomY = -1
  if (laidY < 0) { watch?.disconnect(); watch = undefined }
}
/** After a layout (the body's height `h`): a held scroll that moved goes back, and room the page no longer needs goes. */
function laidOut(h: number) {
  if (laidY >= 0 && Math.abs(scrollY - laidY) > 1 && (roomY >= 0 || h - innerHeight >= laidY - 1)) scrollTo({ top: laidY, behavior: 'instant' })
  if (roomY >= 0 && h - innerHeight >= roomY - 1) dropRoom()
}
/**
 * Scrolls to `y` and holds it while the view mounts: each frame, once the old view has left (`swapping`) and the page
 * is tall enough, until it has sat there for `SETTLE` ms or `MAX` ms pass, or the reader scrolls, taps or types. A
 * touch that lands before the first frame (a phone still busy drawing the view) gets that first step, then ends the
 * hold: without it a card opened far down ALL kept ALL's scroll (#804).
 * A step reads nothing while the old view is leaving, and nothing at all for the top (#794): `scrollY` and the page's
 * height force a layout when the page has changed since the last frame, and `scrollTo` with both coordinates at 0
 * needs none (a top is never clamped). So a new entry (a card opened in the app, `toTop`) costs no layout per frame.
 * A scroll put back before the swap (`restoreScroll`) reads nothing in its steps either: the room holds it, and the
 * body's ResizeObserver (`laidOut`) puts it back after a layout that moved it.
 */
const SETTLE = 1000, MAX = 4000
function hold(y: number) {
  stopHold()
  dropRoom()
  holding = true
  const t0 = performance.now()
  let raf = 0, since = -1, stepped = false, laid = false
  const stop = () => {
    cancelAnimationFrame(raf)
    for (const t of INPUT) removeEventListener(t, input, true)
    holding = false
    // the page sat at `y` on the last step: no read needed
    lastY = since >= 0 ? y : scrollY
    stopHold = () => {}
    lay = undefined
    laidY = -1
    if (roomY < 0) dropRoom()
  }
  // a touch while a view transition waits for its update belongs to the old view (`pauseHold`)
  const input = () => { if (paused) return; if (!stepped) go(); stop() }
  /** One step of the hold: scrolls to `y` if it can; true once the page sits there. */
  const go = () => {
    stepped = true
    if (swapping()) return false
    if (y === 0) { scrollTo({ left: 0, top: 0, behavior: 'instant' }); return true }
    if (laid) return true
    const max = document.documentElement.scrollHeight - innerHeight
    if (max >= y - 1 && Math.abs(scrollY - y) > 1) scrollTo({ top: y, behavior: 'instant' })
    return Math.abs(scrollY - y) <= 1
  }
  const tick = () => {
    if (paused) { raf = requestAnimationFrame(tick); return }
    const now = performance.now(), there = go()
    if (!there) since = -1; else if (since < 0) since = now
    if ((since >= 0 && now - since >= SETTLE) || now - t0 >= MAX) return stop()
    raf = requestAnimationFrame(tick)
  }
  for (const t of INPUT) addEventListener(t, input, { capture: true, passive: true })
  stopHold = stop
  // before the swap (`restoreScroll`): room for `y`, then the scroll, on the page that is leaving
  lay = () => {
    if (y === 0 || swapping()) { go(); return }
    makeRoom(y)
    scrollTo({ top: y, behavior: 'instant' })
    laid = stepped = true
    laidY = y
  }
  // from the next frame: by then the app has rendered the popped entry (and marked a view swap)
  raf = requestAnimationFrame(tick)
}

/**
 * A card's view transition from its start to its update (./viewTransition.ts): the old view stays on screen for its
 * snapshot, so the hold takes no step on it. A step there read the old page's height, which forced the style and
 * layout of the whole board in the frame before the snapshot (30 to 60 ms on a phone at 4x CPU, #794), and could
 * scroll the old view before it was snapshotted. The update's `restoreScroll` takes the first step instead.
 */
export const pauseHold = (on: boolean) => { paused = on }

/**
 * Back or Forward is putting an entry's scroll back: `restoreScroll` takes that step now instead of on the next frame,
 * and says whether a hold is on. Call it right before the swap, while the page that is leaving is still laid out
 * (./viewTransition.ts: first thing in a view transition's update, or before the swap to ALL): the root makes room for
 * the scroll and the page scrolls there, so the new view is laid out once, by the browser, already at its scroll. The
 * browser runs no frame while a transition's update waits, and the new view would otherwise be shown, and
 * snapshotted, at the old page's scroll (#693). Taken after the swap, the step read the new page's height and forced
 * its whole layout inside the update (36 ms on a phone at 4x CPU, 60 on a desktop, #794). The card page on a wide
 * screen fits the window, so that scroll is 0.
 */
export const restoreScroll = (): boolean => { if (!lay) return false; lay(); return true }

/** A card page opened in the app starts at the top (#693), held there while it mounts, as a Back to a new entry would. */
export const toTop = () => { if (keeping) hold(0) }

/**
 * The app keeps its own scroll per entry (above); a reload or a return from another page puts this entry's back.
 * `swap`: true while the old view is still leaving (its exit animation), so its scroll is left alone.
 */
export function keepScroll(swap: () => boolean = () => false) {
  swapping = swap
  if (keeping) return
  keeping = true
  history.scrollRestoration = 'manual'
  lastY = scrollY
  addEventListener('scroll', () => {
    if (holding) return
    lastY = scrollY
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(saveY, 120)
  }, { passive: true })
  // Leaving the page writes the entry only when it is out of date (a scroll the timer above hasn't saved yet). A
  // `replaceState` while the page goes into the back/forward cache gets it evicted, so Back reloads it (#772).
  addEventListener('pagehide', () => {
    const at = entry()
    if (Math.round(scrollY) !== (at.y ?? 0) || (pages ?? 1) !== (at.pages ?? 1)) saveY(scrollY)
    else { window.clearTimeout(saveTimer); stopHold() }
  })
  listen()
  const y = entry().y
  if (y) hold(y)
}
