import type { MouseEvent } from 'react'

/**
 * Real links the app opens in place (#540): a board chip, a view tab, a card's name. The `href` is the page's own URL,
 * so crawlers follow it and a modifier click (Ctrl, Cmd, Shift, Alt) or a middle click opens a new tab or window the
 * browser's way. A plain left click stays in the app: no reload, the same view transition and history entry as before.
 */
export const plainClick = (e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

/** The link's onClick: a plain click runs `go` instead of following the link; any other click is the browser's. */
export const inPlace = (go: () => void) => (e: MouseEvent) => {
  if (!plainClick(e)) return
  e.preventDefault()
  go()
}
