/**
 * Back to a board (#794): the cards near the window render in the view transition's update, the rest just after it.
 *
 * Back from a card's page renders the whole board in the transition's update, so the card can fly home (#870). On a
 * phone at 4x CPU the pond's 13 cards cost about 35 ms of React there, and their layout about as much again, for the
 * one or two cards on screen. So while a board is shown, one ResizeObserver keeps each slot's place on the page and its
 * height (read in the observer's callback, after layout, so they cost no forced layout), with the window's width and
 * height and the root's look (the DISPLAY card size, the ruled grid). Back to that board at its saved scroll, in the same
 * window and look, renders the slots within half a window of the screen (`MARGIN`) and holds each other slot's place at
 * its height (`later`), so the page is as tall as before and the scroll lands where it was. ./Board.tsx fills them in
 * once the transition has its new snapshot (`fillLater`).
 */
type Slot = { top: number; h: number }
type Seen = { board: string; width: number; vh: number; look: string; slots: Map<string, Slot> }

/** The last board shown in this tab, as it was laid out. */
let seen: Seen | undefined

/** Half a window above and below the screen: room for a scroll a little off, or a page that moved a little since. */
const MARGIN = 0.5

/** What the root says about the cards' size (DISPLAY's card size and skin, the ruled grid): a change moves every slot. */
const lookOf = () => { const r = document.documentElement, d = r.dataset; return `${d.cards}|${d.grid}|${/\bskin-\w+/.exec(r.className)?.[0]}` }

/**
 * Watches board `board`'s slots while it is shown (`start` to `stop`, the board's mount effect). `slot(id)` is a slot's
 * ref callback (the same function each render, so React doesn't detach it), `view` the board section's: its size moves
 * when its title or blurb above the grid does. Does nothing without a ResizeObserver.
 */
export function watchBoard(board: string) {
  const els = new Map<string, Element>(), refs = new Map<string, (el: Element | null) => void>()
  const s: Seen = { board, width: 0, vh: 0, look: '', slots: new Map() }
  let on = false
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!on) return
    seen = s
    const y = scrollY
    for (const [id, el] of els) { const r = el.getBoundingClientRect(); s.slots.set(id, { top: r.top + y, h: r.height }) }
    s.width = innerWidth; s.vh = innerHeight; s.look = lookOf()
  }) : undefined
  const watch = (id: string) => (el: Element | null) => {
    const old = els.get(id)
    if (old && old !== el) { ro?.unobserve(old); els.delete(id) }
    if (el && old !== el) { els.set(id, el); if (on) ro?.observe(el) }
  }
  return {
    slot: (id: string) => { let f = refs.get(id); if (!f) refs.set(id, f = watch(id)); return f },
    view: watch(''),
    start: () => { on = true; for (const el of els.values()) ro?.observe(el); return () => { on = false; ro?.disconnect() } },
  }
}

/**
 * The slots to hold at their height for a first render of board `board` at scroll `y` (an entry's saved scroll: Back or
 * Forward), by id: those more than `MARGIN` windows off the screen, measured the last time this board was shown, in a
 * window of the same width and the same look. Null when nothing is known, or nothing is that far.
 */
export function later(board: string, y: number | undefined): Map<string, number> | null {
  const s = seen
  if (y === undefined || !s || s.board !== board || !s.slots.size || s.look !== lookOf()) return null
  if (!matchMedia(`(min-width: ${s.width - 0.5}px) and (max-width: ${s.width + 0.5}px)`).matches) return null
  const lo = y - s.vh * MARGIN, hi = y + s.vh * (1 + MARGIN), out = new Map<string, number>()
  for (const [id, { top, h }] of s.slots) if (id && h > 0 && (top + h < lo || top > hi)) out.set(id, h)
  return out.size ? out : null
}

/**
 * Fills the held slots in (`fill`, a state setter in a transition) once the page has had a frame: inside a view
 * transition no frame runs until it has its new snapshot, so the held cards never hold up the card flying home. A task
 * after that frame, so the frame itself stays short. Returns the cleanup.
 */
export function fillLater(fill: () => void): () => void {
  let t = 0
  const r = requestAnimationFrame(() => { t = window.setTimeout(fill, 0) })
  return () => { cancelAnimationFrame(r); window.clearTimeout(t) }
}
