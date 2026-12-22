import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { sheetEntry } from '../site/history'
import { lockScroll } from '../site/scroll-lock'
import { reducedMotion } from '../site/motion'
import { useModal } from './Modal'
// the layer's styles (the sheet, the palette, the shell, the tools and the time machine): no first view uses them, so
// they load with this module, which every layer imports (./layer/layer.css, #794)
import './layer/layer.css'

/**
 * A bottom sheet (phones): a native `<dialog>` (modal by default, or non-modal with focus trap when `modal={false}`
 * to avoid full-document inert restyles on open, #683), so focus stays inside, Escape closes it and focus returns to
 * the opener. It is a scroll-snap sheet (src/components/layer/sheet.css): the dialog scrolls between two stops, "closed"
 * (an empty screen above the panel) and "open" (the panel's end), so dragging it down is the browser's own scroll,
 * with no gesture code. It opens at the open stop; a drag or flick that settles on the closed stop closes it, as do
 * DONE, Escape and a tap above or beside the panel. The scrim follows the scroll. The page under it doesn't scroll
 * (the shared lock, src/site/scroll-lock.ts). Mounted only while open. While open it is a history entry, so Back
 * closes it (src/site/history.ts, #38).
 * A sheet that mounts before its content (`ready` false at first, the help sheet) has a third stop while it opens,
 * the peek: its head shows on the first frame, and it slides on up once the content is in (#683, #726).
 */
export function Sheet({ label, onClose, children, className = '', modal = true, opener, deferFocus = false, ready = true }: { label: string; onClose: () => void; children: ReactNode; className?: string; modal?: boolean; opener?: HTMLElement | null; deferFocus?: boolean; ready?: boolean }) {
  const ref = useModal(onClose, { modal, opener, deferFocus }), close = useRef(onClose), downOnScrim = useRef(false)
  const mountedReady = useRef(ready), peekRef = useRef<HTMLElement>(null)
  const [peeks] = useState(!ready)
  useEffect(() => { close.current = onClose })
  // the history entry goes in at mount, so Back in the opening frames closes the sheet and stays on the page (#726);
  // only the scroll lock (a measurement and root style writes) waits until the opening frame has painted (#683)
  useEffect(() => {
    const dropEntry = sheetEntry(() => close.current())
    let unlock: (() => void) | undefined, timer = 0
    const raf = requestAnimationFrame(() => { timer = window.setTimeout(() => { timer = 0; unlock = lockScroll({ scrim: true }) }, 0) })
    return () => { cancelAnimationFrame(raf); if (timer) window.clearTimeout(timer); dropEntry(); unlock?.() }
  }, [])
  // the peek, in the first frame's animation callback: the layout read there is the one that frame does anyway. It is
  // asked for in a layout effect, in the commit that adds the sheet: a passive effect can run after that first frame
  // on a slow CPU (a cold open renders when the lazy chunk lands, outside the press), and the frame then paints the
  // sheet with its panel still below the screen (#817)
  useLayoutEffect(() => {
    if (!peeks) return
    const raf = requestAnimationFrame(() => {
      const d = ref.current, p = peekRef.current
      if (d && p && d.scrollTop < 1) d.scrollTop = p.offsetTop + p.offsetHeight - d.clientHeight
    })
    return () => cancelAnimationFrame(raf)
  }, [ref, peeks])
  useEffect(() => {
    const d = ref.current
    if (!d || !ready) return
    // the marked row (the current board) takes focus and the middle of the list; else the dialog's default
    const sel = d.querySelector<HTMLElement>('[data-sheet-focus]')
    if (sel) { sel.focus({ preventScroll: true }); sel.scrollIntoView({ block: 'center' }) }
    // arrive on the next frame so reading scrollHeight never forces layout before the opening frame paints (#683)
    const end = () => d.scrollHeight - d.clientHeight
    let armed = false, raf = 0
    // once at the open stop the peek stop goes, so a drag down runs all the way to the closed stop
    const settle = () => { armed = true; peekRef.current?.style.setProperty('scroll-snap-align', 'none') }
    const arrive = () => {
      if (reducedMotion()) { d.scrollTop = end(); settle() }
      else d.scrollTo({ top: end(), behavior: 'smooth' })
    }
    if (sel && !reducedMotion()) d.scrollTop = 0
    if (mountedReady.current) raf = requestAnimationFrame(() => { raf = 0; arrive() })
    else arrive()
    const onScroll = () => { if (!armed) { if (d.scrollTop >= end() - 2) settle() } else if (d.scrollTop < 2) close.current() }
    d.addEventListener('scroll', onScroll, { passive: true })
    return () => { if (raf) cancelAnimationFrame(raf); d.removeEventListener('scroll', onScroll) }
  }, [ref, ready])
  // a press that starts on the dialog itself or on the rest above the panel is a tap on the scrim (#726)
  return <dialog ref={ref} open={!modal || undefined} aria-modal={!modal ? 'true' : undefined} className={`sheet${ready ? ' sheet--ready' : ''} ${className}`} aria-label={label}
    onPointerDown={e => { downOnScrim.current = e.target === e.currentTarget || (e.target as Element).classList.contains('sheet-rest') }}
    onClick={e => { if ((downOnScrim.current || e.detail === 0) && e.target === e.currentTarget) onClose(); downOnScrim.current = false }}>
    <div className="sheet-rest" aria-hidden="true"
      onClick={e => { if (downOnScrim.current || e.detail === 0) onClose(); downOnScrim.current = false }} />
    {peeks && <i ref={peekRef} className="sheet-peek" aria-hidden="true" />}
    <div className="sheet-panel">
      <div className="sheet-grab" aria-hidden="true"><i /></div>
      <header className="sheet-head"><h2>{label}</h2><button type="button" className="sheet-done" onClick={onClose}>DONE</button></header>
      <div className="sheet-body">{children}</div>
    </div>
  </dialog>
}
