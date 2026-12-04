/**
 * What an open menu does (`useMenuButton`, #352), loaded the first time a menu opens or its button is pointed at or
 * focused (#539), so first load carries only the button: placement, the focus it opens on, a press outside, Escape,
 * and the keys inside the menu.
 */
import type { KeyboardEvent } from 'react'
import type { MenuOpen } from './useMenuButton'

const EDGE = 8, GAP = 4
const ITEMS = '[role^="menuitem"]'

const items = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>(ITEMS)].filter(el => el.offsetParent !== null)

/**
 * Under the button with the right edges lined up, above it when there is no room below, kept 8 px inside the
 * viewport. The menu's own CSS gives its resting place; this moves it with one transform, read again each frame while
 * the page scrolls or resizes. Returns the cleanup.
 */
export function place(m: HTMLElement, b: HTMLElement): () => void {
  const at = () => {
    m.style.transform = 'none'
    const o = m.getBoundingClientRect(), r = b.getBoundingClientRect()
    const x = Math.max(EDGE, Math.min(r.right - o.width, innerWidth - o.width - EDGE))
    let y = r.bottom + GAP
    if (y + o.height > innerHeight - EDGE && r.top - GAP - o.height >= EDGE) y = r.top - GAP - o.height
    y = Math.max(EDGE, Math.min(y, innerHeight - o.height - EDGE))
    m.style.transform = `translate(${Math.round(x - o.left)}px, ${Math.round(y - o.top)}px)`
  }
  at()
  // scroll and resize fire many times a frame: place once per frame (a scroll inside the menu moves nothing)
  let raf = 0
  const queue = (e: Event) => {
    if (e.type === 'scroll' && m.contains(e.target as Node)) return
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; at() })
  }
  addEventListener('resize', queue); addEventListener('scroll', queue, true)
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', queue); removeEventListener('scroll', queue, true) }
}

/**
 * The menu as it opens: focus on its first item (in a radio menu the checked one), its last (↑), or none (hover);
 * a press outside the button and the menu closes it; Escape closes a hover-opened menu too. Returns the cleanup.
 */
export function listen(m: HTMLElement, b: HTMLElement | null, open: Exclude<MenuOpen, false>, shut: () => void, close: (focus?: boolean) => void): () => void {
  if (open !== 'hover') {
    const all = items(m), to = open === 'last' ? all[all.length - 1] : all.find(el => el.matches('[role=menuitemradio][aria-checked=true]')) ?? all[0]
    to?.focus({ preventScroll: true })
  }
  const away = (e: PointerEvent) => { const t = e.target as Node; if (!m.contains(t) && !b?.contains(t)) shut() }
  // a menu opened by hover holds no focus: Escape still closes it
  const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !m.contains(e.target as Node)) close(document.activeElement === b) }
  document.addEventListener('pointerdown', away, true)
  document.addEventListener('keydown', esc)
  return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc) }
}

/** Keys inside the menu: ↑ ↓ wrap, Home and End jump, a letter moves to the next item that starts with it; Escape closes with focus back on the button; Tab closes and moves on. */
export function menuKey(e: KeyboardEvent, m: HTMLElement, close: (focus?: boolean) => void) {
  if (e.key === 'Escape') { e.preventDefault(); close(); return }
  if (e.key === 'Tab') { close(false); return }
  const all = items(m), n = all.length, i = all.indexOf(document.activeElement as HTMLElement)
  let j = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
  if (j < 0 && e.key.length === 1 && /\w/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase()
    for (let s = 1; s <= n && j < 0; s++) if (all[(i + s) % n].textContent?.trim().toLowerCase().startsWith(k)) j = (i + s) % n
  }
  if (j < 0 || !n) return
  e.preventDefault(); all[j].focus()
}
