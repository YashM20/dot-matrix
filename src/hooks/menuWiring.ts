/**
 * An open menu's placement and its arrow and letter keys (`useMenuButton`, #352), loaded the first time a menu button
 * is pointed at, focused or opened (#539), so first load carries only the button. Focus on open, a press outside,
 * Escape and Tab stay in the hook, so a menu that opens before this arrives still behaves; the hook keeps it unseen
 * until this places it (its CSS resting place can be the page's corner, #598), and it ignores ↑ ↓ Home End and
 * letters for that moment.
 */
import type { KeyboardEvent } from 'react'
import { menuItems } from './useMenuButton'

const EDGE = 8, GAP = 4

/**
 * Under the button with the right edges lined up (the left edges with `start`), above it when there is no room
 * below, kept 8 px inside the viewport. The menu's own CSS gives its resting place; this moves it with one transform,
 * read again each frame while the page scrolls or resizes, and when the menu's own size changes. Returns the cleanup.
 */
export function place(m: HTMLElement, b: HTMLElement, start = false): () => void {
  let lastW = -1, lastH = -1
  const at = () => {
    if (m.style.transform && m.style.transform !== 'none') m.style.transform = 'none'
    const o = m.getBoundingClientRect(), r = b.getBoundingClientRect()
    lastW = o.width; lastH = o.height
    const x = Math.max(EDGE, Math.min(start ? r.left : r.right - o.width, innerWidth - o.width - EDGE))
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
  // the menu's own size can change after it opens (a font, a label): its callback runs after layout and before
  // paint, so place right there and the frame paints placed (skip the initial fire when size matches `at()`, #683)
  const ro = new ResizeObserver(entries => {
    const box = entries[0]?.borderBoxSize?.[0]
    if (box && Math.abs(box.inlineSize - lastW) <= 0.5 && Math.abs(box.blockSize - lastH) <= 0.5) return
    at()
  })
  ro.observe(m)
  return () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('resize', queue); removeEventListener('scroll', queue, true) }
}

/** ↑ ↓ wrap, Home and End jump, a letter moves to the next item that starts with it. */
export function menuKey(e: KeyboardEvent, m: HTMLElement) {
  const all = menuItems(m), n = all.length, i = all.indexOf(document.activeElement as HTMLElement)
  let j = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
  if (j < 0 && e.key.length === 1 && /\w/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLowerCase()
    for (let s = 1; s <= n && j < 0; s++) if (all[(i + s) % n].textContent?.trim().toLowerCase().startsWith(k)) j = (i + s) % n
  }
  if (j < 0 || !n) return
  e.preventDefault(); all[j].focus()
}
