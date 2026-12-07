/**
 * The body of the site bar's THEME popover (#34), a lazy chunk: the app's own `ThemeControls` (scheme, the accents,
 * the custom hue, CONTRAST: MORE, the share-link opt-in), on the same store (`src/site/theme/theme.ts`) and storage
 * (`dot480:theme`), so a pick here is the app's theme too. No card size: these pages have no card grid.
 * As in the app's THEME popover, hovering or focusing a swatch or a scheme previews it on the popover only (its
 * `data-scheme` and `data-accent`), and a pick switches the page with the halftone wipe from the pressed control
 * (`src/site/theme/wipe.css`). Opening it puts focus on the current scheme; the popover itself handles Escape and focus return.
 * The React bar mounts it inside the popover (`./BarTheme.tsx`); the legal pages give it its own root
 * (src/legal/theme-root.tsx).
 */
import { useEffect, useRef, useState } from 'react'
import { ThemeControls, usePickedTheme, type ThemePreview } from '../../components/theme/ThemePicker'
import { SwitchStatus } from '../../components/theme/SwitchBusy'
// ring.css and wipe.css come through bar-theme.css's @import (inlined): a JS import would split them into a stylesheet
// shared with the app's first load, a second render-blocking file on every app page
import './bar-theme.css'

export function ThemePanel() {
  const t = usePickedTheme(), box = useRef<HTMLDivElement>(null)
  const [p, setP] = useState<ThemePreview>({})
  const [open, setOpen] = useState(false)
  const shown = { scheme: p.scheme ?? t.resolved, accent: p.accent ?? t.accent }
  // follow the popover: open puts focus inside (ThemeControls' `focus`), closed ends any preview
  useEffect(() => {
    const pop = box.current?.closest<HTMLElement>('[popover]')
    if (!pop) return
    const sync = () => { const o = pop.matches(':popover-open'); setOpen(o); if (!o) setP({}) }
    sync()
    pop.addEventListener('toggle', sync)
    return () => pop.removeEventListener('toggle', sync)
  }, [])
  // the preview re-scopes the popover itself, so its surface and its controls take the shown theme
  useEffect(() => {
    const pop = box.current?.closest<HTMLElement>('[popover]')
    if (pop) { pop.dataset.scheme = shown.scheme; pop.dataset.accent = shown.accent }
  }, [shown.scheme, shown.accent])
  // the polite "Applying theme" line: these pages have no app shell to hold it
  return <div ref={box}><ThemeControls shown={shown} onPreview={setP} focus={open} /><SwitchStatus /></div>
}
