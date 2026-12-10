import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'

/** How the menu opened: on its first item (a click, Enter, Space, ↓), its last (↑), or with no focus (hover intent). */
export type MenuOpen = false | 'first' | 'last' | 'hover'

// placement and the arrow / letter keys live in ./menuWiring.ts, loaded when a menu button is first pointed at,
// focused or opened (#539); every menu shares the one module. Focus on open, a press outside, Escape and Tab stay
// here, so a menu opened before it arrives still takes focus and still closes. Until it arrives the menu is see-through
// and lets presses through (its CSS resting place can be the page's top-left corner, #598) but keeps its focus, so
// Escape and Tab act as on a shown menu, while its items ignore activation (Enter, Space and a click all arrive as a
// click): nobody can see what they would run (#605); if it fails to load the menu shows unplaced
type Wiring = typeof import('./menuWiring')
let wiring: Wiring | null = null, loading: Promise<Wiring> | null = null
const loadWiring = () => (loading ??= import('./menuWiring').then(m => (wiring = m), (error: unknown) => { loading = null; throw error }))
const warm = () => { void loadWiring().catch(() => {}) }
/** Preload the shared menu placement module on idle (called by CommandLayer, off first load). */
export const warmMenuWiring = warm

/** Not `visibility: hidden`: a hidden menu can't hold focus, and the keys need it there before it shows. */
const HOLD = { opacity: 0, pointerEvents: 'none' } as const

export const MENU_ITEMS = '[role^="menuitem"]'
/** The menu's items that show. */
export const menuItems = (m: HTMLElement | null) => [...(m?.querySelectorAll<HTMLElement>(MENU_ITEMS) ?? [])].filter(el => el.offsetParent !== null)

/**
 * Menu panel placement, initial focus, Escape/Tab/outside-press closing and arrow/typeahead keys.
 * Split out so menus mounted only while open (like CardRow's MORE across 287 ALL cards) pay zero effects while closed.
 */
export function useMenuPanel(open: MenuOpen, btn: RefObject<HTMLButtonElement | null>, close: (focus?: boolean) => void, id: string) {
  // the state only re-renders when the module arrives; read the module itself, so a menu whose button warmed it
  // (pointed at, focused) is placed on its first frame, not one render later
  const [loaded, setLoaded] = useState(wiring), w = loaded ?? wiring
  const [failed, setFailed] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const shown = !!open
  // open before placement can run: laid out and focused but not seen, so the first frame that shows it has it placed (#598)
  const hold = shown && !w && !failed

  useEffect(() => { if (shown && !w) loadWiring().then(setLoaded, () => setFailed(true)) }, [shown, w])
  useLayoutEffect(() => {
    const m = menu.current, b = btn.current
    if (shown && w && m && b) return w.place(m, b)
  }, [shown, w, btn])
  // a layout effect, as placement is: the frame that shows the menu already has its focus, Escape and press-outside
  // wired. A hover-opened menu opens from a timer, and React runs that update's passive effects after the paint, so
  // an Escape right after it showed found no listener and left it open (#642)
  useLayoutEffect(() => {
    if (!open) return
    if (open !== 'hover') {
      const all = menuItems(menu.current), to = open === 'last' ? all[all.length - 1] : all.find(el => el.matches('[role=menuitemradio][aria-checked=true]')) ?? all[0]
      to?.focus({ preventScroll: true })
    }
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(false) }
    // a menu opened by hover holds no focus: Escape still closes it
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !menu.current?.contains(e.target as Node)) close(document.activeElement === btn.current) }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const onMenuKey = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    if (e.key === 'Tab') { close(false); return }
    if (w && menu.current) w.menuKey(e, menu.current)
  }
  // before any item's own onClick: a held menu runs nothing
  const onMenuClick = (e: MouseEvent) => { if (hold) { e.preventDefault(); e.stopPropagation() } }
  return { ref: menu, id, role: 'menu' as const, onKeyDown: onMenuKey, onClickCapture: onMenuClick, style: hold ? HOLD : undefined }
}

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
  const btn = useRef<HTMLButtonElement>(null)
  const id = useId()
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus({ preventScroll: true }) }
  const shown = !!open
  const menu = useMenuPanel(open, btn, close, id)

  const onButtonKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault(); e.stopPropagation()
    setOpen(e.key === 'ArrowUp' ? 'last' : 'first')
  }

  return {
    open, setOpen, close,
    /** A click on the button: open on the first item, or close (focus stays on the button). */
    toggle: () => setOpen(o => (o ? false : 'first')),
    button: { ref: btn, 'aria-haspopup': 'menu' as const, 'aria-expanded': shown, 'aria-controls': shown ? id : undefined, onKeyDown: onButtonKey, onPointerEnter: warm, onFocus: warm, onPointerDown: warm },
    menu,
  }
}
