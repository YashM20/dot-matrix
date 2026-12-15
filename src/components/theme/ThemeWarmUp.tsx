/**
 * The header THEME popover, ready before its first open (#753). Mounted by the command layer, which imports ThemePicker
 * itself, so none of this fetches anything:
 *  - it fills ThemeButton's slot (`./themePopover.ts`), so a first click renders the popover on its own frame instead
 *    of a frame or two later, when the slot's import resolves;
 *  - once the page is idle, where the header's THEME button shows (not on phones or a card's page), it renders the
 *    popover one time in a hidden host and lays it out, then removes it in the same task, before any paint, as
 *    `warmDialogStyles` does for the palette (#683). The first real open then skips React's first mount of these
 *    components and Blink's first style match of their rules.
 * Probes read `__themePopoverReady` once the slot is filled.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { scheduleIdle } from '../../hooks/warmComponent'
import { TEST_HOOKS } from '../../lib/testHooks'
import { prefetching } from '../../site/stale-deploy'
import { ThemePopover } from './ThemePicker'
import { themePopover } from './themePopover'

export function ThemeWarmUp() {
  const [on, setOn] = useState(false)
  const host = useRef<HTMLDivElement>(null), id = useId()
  useEffect(() => {
    let live = true, cancel = () => {}
    void prefetching(themePopover.warm).then(() => {
      if (TEST_HOOKS) (globalThis as { __themePopoverReady?: boolean }).__themePopoverReady = true
      if (!live) return
      // only where the button shows: phones and a card's page have no header THEME. Mounted, laid out and removed in
      // one idle task, so it never paints
      cancel = scheduleIdle(() => {
        if (!live || !document.querySelector<HTMLElement>('.theme-menu-btn')?.offsetParent) return
        flushSync(() => setOn(true))
        void host.current?.offsetHeight
        flushSync(() => setOn(false))
      }, 3000)
    }, () => {})
    return () => { live = false; cancel() }
  }, [])
  return on ? createPortal(<div ref={host} className="warm-probe" aria-hidden="true" inert><ThemePopover id={`${id}w`} focus={false} /></div>, document.body) : null
}
