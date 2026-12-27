/**
 * Escape closes a card's page (its close button's move), but only when nothing else on the page takes the key: an open
 * menu, popover, sheet or dialog, the palette or the dot shell, ambient mode, a card's own controls (engaged, or holding
 * focus), a text field or a slider. Whether something did is read when the key goes down, in the capture phase, before
 * any of those handlers runs: a menu that closes on this very press is gone by the time the bubble phase arrives, and
 * that press must only close the menu. A handler that calls `preventDefault` keeps the key as well.
 */
import { useEffect, useEffectEvent } from 'react'

/** Layers that close on Escape themselves, wherever focus is. The command layer's warm-up copy doesn't count. */
const LAYERS = ':is(.pal-backdrop, .pal-shell, dialog[open], [aria-modal="true"], [aria-haspopup][aria-expanded="true"], [role="menu"], .dot-card--engaged, .dot-card-menu, .amb):not(.warm-probe *)'
/** Controls that use Escape while they hold focus. */
const OWNERS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="slider"], [role="menu"], [role="listbox"], [role="combobox"], [role="dialog"], dialog, .dot-card'

/** True when something on the page takes this Escape: a layer is open, or the focused control uses the key. */
export function escapeTaken(doc: Pick<Document, 'querySelector'>, target: EventTarget | null): boolean {
  const el = target as Element | null
  if (el?.closest?.(OWNERS)) return true
  if (doc.querySelector(LAYERS)) return true
  try { return !!doc.querySelector(':popover-open') } catch { return false }
}

/** Calls `close` on an Escape nothing else takes. `cardOwns`: the card maps Escape to one of its own keys. */
export function useEscapeClose(close: () => void, cardOwns = false): void {
  const onKey = useEffectEvent(close)
  useEffect(() => {
    if (cardOwns) return
    let taken = false
    const first = (e: KeyboardEvent) => { if (e.key === 'Escape') taken = escapeTaken(document, e.target) }
    const last = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || taken || e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      e.preventDefault()
      onKey()
    }
    window.addEventListener('keydown', first, true)
    window.addEventListener('keydown', last)
    return () => { window.removeEventListener('keydown', first, true); window.removeEventListener('keydown', last) }
  }, [cardOwns])
}
