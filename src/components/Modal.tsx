import { useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react'

/**
 * A modal `<dialog>` while mounted (#208): `showModal()` makes the page behind it inert, so focus stays inside with
 * no trap code, and Escape closes it (its `cancel` event calls `onClose`). Focus moves to the child marked
 * `data-autofocus` (else the browser's pick, the first focusable child) and goes back to the opener on unmount.
 * A press on the dialog itself, outside its content, closes it too: the dialog is the full-screen scrim, so its
 * own class styles it (the UA box is reset in src/site/app/chrome.css). Escape already closes it, so that press
 * is only a pointer shortcut.
 */
/** Ref-counted toggle for `.topbar` / `.tabbar` under a modal sheet or palette: drops their blur without a global
 * `html:has(...)` rule watching every DOM mutation on the document (#683). */
let underCount = 0
function setBarsUnder(on: boolean) {
  if (on) {
    if (underCount++ === 0) document.querySelectorAll('.topbar, .tabbar').forEach(el => el.setAttribute('data-under-layer', ''))
  } else if (underCount > 0 && --underCount === 0) {
    document.querySelectorAll('.topbar, .tabbar').forEach(el => el.removeAttribute('data-under-layer'))
  }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useModal(onClose: () => void, { modal = true, opener, deferFocus = false }: { modal?: boolean; opener?: HTMLElement | null; deferFocus?: boolean } = {}) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    const backTo = opener ?? (document.activeElement as HTMLElement | null)
    const dimBars = d.classList.contains('sheet') || d.classList.contains('pal-backdrop')
    if (modal) {
      if (dimBars) setBarsUnder(true)
      if (!d.open) d.showModal()
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
      const cancel = (e: Event) => { e.preventDefault(); close.current() }
      d.addEventListener('cancel', cancel)
      return () => {
        d.removeEventListener('cancel', cancel)
        if (d.open) d.close()
        if (dimBars) setBarsUnder(false)
        backTo?.focus?.({ preventScroll: true })
      }
    }
    // Non-modal open dialog with aria-modal and a Tab focus trap: skips showModal()'s full-document inert restyle (#683)
    if (!deferFocus) {
      const target = d.querySelector<HTMLElement>('[data-autofocus]') ?? d.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus({ preventScroll: true })
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'Tab') return
      const list = [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null)
      if (!list.length) { e.preventDefault(); return }
      const first = list[0], last = list[list.length - 1], cur = document.activeElement as HTMLElement | null
      if (e.shiftKey) { if (!cur || cur === first || !d.contains(cur)) { e.preventDefault(); last.focus({ preventScroll: true }) } }
      else if (!cur || cur === last || !d.contains(cur)) { e.preventDefault(); first.focus({ preventScroll: true }) }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      backTo?.focus?.({ preventScroll: true })
    }
  }, [modal, opener, deferFocus])
  // For non-modal pointer opens, defer bar blur toggle and focus past the opening frame's paint so neither forces layout
  // inside frame 1's rAF turn (#683).
  useEffect(() => {
    if (modal) return
    const d = ref.current
    if (!d) return
    const dimBars = d.classList.contains('sheet') || d.classList.contains('pal-backdrop')
    if (!dimBars && !deferFocus) return
    let barsDimmed = false, timer = 0
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        timer = 0
        if (dimBars) { setBarsUnder(true); barsDimmed = true }
        if (deferFocus) {
          const target = d.querySelector<HTMLElement>('[data-autofocus]') ?? d.querySelector<HTMLElement>(FOCUSABLE)
          target?.focus({ preventScroll: true })
        }
      }, 0)
    })
    return () => {
      cancelAnimationFrame(raf)
      if (timer) window.clearTimeout(timer)
      if (barsDimmed) setBarsUnder(false)
    }
  }, [modal, deferFocus])
  return ref
}

/** `scrim={false}`: a press on the dialog itself doesn't close it (a full-screen view with no scrim, like the game). */
export function Modal({ onClose, scrim = true, children, ...rest }: Omit<ComponentProps<'dialog'>, 'ref' | 'open' | 'onCancel'> & { onClose: () => void; scrim?: boolean }) {
  const ref = useModal(onClose)
  return <dialog ref={ref} {...rest} onPointerDown={scrim ? e => { if (e.target === e.currentTarget) onClose() } : undefined}>{children}</dialog>
}
