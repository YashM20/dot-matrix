import { useEffect } from 'react'
import { scrollBehavior } from '../site/motion'
import { replaceUrl, safeDecode } from '../site/safe-url'

/**
 * ABOUT's in-page anchors (#405): a link to a part inside a fold (the older releases, a folded shortcut table) opens
 * every closed <details> around it, then scrolls there. A plain `#hash` click would push a history entry, and the
 * app's scroll keeper (src/site/history.ts) puts a new entry at the top, so the jump replaces the address instead.
 */
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]'

/** Opens the folds around (and at) the element named by `hash` and scrolls to it; false when there is no such element. */
export function jumpTo(hash: string, { smooth = false, focus = false } = {}): boolean {
  const id = hash.length > 1 ? safeDecode(hash.slice(1)) : undefined
  const el = id ? document.getElementById(id) : null
  if (!el) return false
  for (let n: Element | null = el; n; n = n.parentElement) if (n instanceof HTMLDetailsElement && !n.open) n.open = true
  el.scrollIntoView({ behavior: smooth ? scrollBehavior() : 'instant', block: 'start' })
  // the next Tab goes on from the target, not from the link: focus lands on the part's heading (its ring marks the spot)
  if (focus) {
    const to = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>('h2, h3') ?? el
    if (!to.matches(FOCUSABLE)) to.setAttribute('tabindex', '-1')
    to.focus({ preventScroll: true })
  }
  return true
}

/** A click on a same-page `#` link inside ABOUT: open, scroll, move focus, and replace the address. */
function onAnchorClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  const a = e.target instanceof Element ? e.target.closest('.about-view a[href^="#"]') : null
  const hash = a?.getAttribute('href') ?? ''
  if (!a || !jumpTo(hash, { smooth: true, focus: true })) return
  e.preventDefault()
  replaceUrl(location.pathname + location.search + hash)
}

const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * Arrival at `/about/#part`: the view is a lazy chunk, so the browser's own jump found nothing to land on. Jump once
 * it is drawn, and again while late parts (the credit, fonts) move it, for up to 2 s or until the reader acts.
 */
function arrive(hash: string): () => void {
  if (!jumpTo(hash)) return () => {}
  const ro = new ResizeObserver(() => jumpTo(hash))
  const timer = window.setTimeout(() => stop(), 2000)
  function stop() {
    ro.disconnect(); window.clearTimeout(timer)
    for (const t of INPUT) removeEventListener(t, stop, true)
  }
  ro.observe(document.querySelector('.about-view') ?? document.body)
  for (const t of INPUT) addEventListener(t, stop, { capture: true, passive: true })
  return stop
}

/** ABOUT's anchors while it is open, and the jump on arrival. */
export function useAboutAnchors() {
  useEffect(() => {
    document.addEventListener('click', onAnchorClick)
    let stop = () => {}
    const raf = location.hash ? requestAnimationFrame(() => { stop = arrive(location.hash) }) : 0
    return () => { document.removeEventListener('click', onAnchorClick); cancelAnimationFrame(raf); stop() }
  }, [])
}
