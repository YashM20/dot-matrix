import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

/** How the menu opened: on its first item (a click, Enter, Space, ↓), its last (↑), or with no focus (hover intent). */
export type MenuOpen = false | 'first' | 'last' | 'hover'

// what an open menu does lives in ./menuWiring.ts, loaded when a menu button is first pointed at, focused or opened
// (#539); every menu shares the one module
type Wiring = typeof import('./menuWiring')
let wiring: Wiring | null = null, loading: Promise<Wiring> | null = null
const loadWiring = () => (loading ??= import('./menuWiring').then(m => (wiring = m), (error: unknown) => { loading = null; throw error }))
const warm = () => { void loadWiring().catch(() => {}) }

/**
 * The WAI-ARIA menu button (#352), shared by the card row's MORE, the widget page's MORE and DISPLAY ▾:
 *  - the button has `aria-haspopup`, `aria-expanded` and, while open, `aria-controls`; ↑ ↓ on it open the menu on the
 *    last or the first item (in a radio menu the checked item wins over the first);
 *  - in the menu ↑ ↓ wrap, Home and End jump, a letter moves to the next item that starts with it; Escape closes with
 *    focus back on the button; Tab closes and moves on; a press outside the button and the menu closes;
 *  - one placement rule: under the button with the right edges lined up, above it when there is no room below, kept
 *    8 px inside the viewport, read again each frame while the page scrolls or resizes. It opens with no motion
 *    (DESIGN.md › Chrome states).
 * Spread `button` on the button and `menu` on the menu; the menu's items are `[role^=menuitem]` with `tabIndex={-1}`.
 */
export function useMenuButton() {
  const [open, setOpen] = useState<MenuOpen>(false)
  const [w, setW] = useState(wiring)
  const btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus({ preventScroll: true }) }
  const shown = !!open

  useEffect(() => { if (shown && !w) loadWiring().then(setW, () => {}) }, [shown, w])
  useLayoutEffect(() => {
    const m = menu.current, b = btn.current
    if (shown && w && m && b) return w.place(m, b)
  }, [shown, w])
  useEffect(() => {
    if (open && w && menu.current) return w.listen(menu.current, btn.current, open, () => setOpen(false), close)
  }, [open, w]) // eslint-disable-line react-hooks/exhaustive-deps

  const onButtonKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault(); e.stopPropagation()
    setOpen(e.key === 'ArrowUp' ? 'last' : 'first')
  }
  const onMenuKey = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (w && menu.current) w.menuKey(e, menu.current, close)
  }

  return {
    open, setOpen, close,
    /** A click on the button: open on the first item, or close (focus stays on the button). */
    toggle: () => setOpen(o => (o ? false : 'first')),
    button: { ref: btn, 'aria-haspopup': 'menu' as const, 'aria-expanded': shown, 'aria-controls': shown ? id : undefined, onKeyDown: onButtonKey, onPointerEnter: warm, onFocus: warm },
    menu: { ref: menu, id, role: 'menu' as const, onKeyDown: onMenuKey },
  }
}
