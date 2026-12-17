/**
 * The site bar's THEME control on the React pages (the blog, its posts, the lab; #34): `./ThemeShell.tsx` with the
 * panel mounted once it is wanted. The panel is a lazy chunk (the app's theme controls), so a reader who never opens
 * it never loads it: a hover or focus on the button starts it, and the first open mounts it.
 * A built post has this bar in its HTML (scripts/site/post-top-html.ts), and its popover opens with no script. When the
 * reader has it open as React takes the built top's place, this bar opens its own in turn, so the press isn't lost (#803).
 */
import { useEffect, useState } from 'react'
import { warmComponent } from '../../hooks/warmComponent'
import { THEME_ID } from './items'
import { ThemeShell } from './ThemeShell'

const themePanel = warmComponent(() => import('./ThemePanel').then(m => m.ThemePanel))
const Panel = themePanel.Component

/** The built bar's popover is open. Read while the first render is still to commit: the commit takes the built bar away. */
const builtOpen = () => typeof document !== 'undefined' && 'popover' in HTMLElement.prototype && !!document.getElementById(THEME_ID)?.matches(':popover-open')

export function BarTheme() {
  const [wasOpen] = useState(builtOpen)
  const [on, setOn] = useState(wasOpen)
  useEffect(() => {
    const pop = document.getElementById(THEME_ID)
    const open = (e: Event) => { if ((e as ToggleEvent).newState === 'open') setOn(true) }
    pop?.addEventListener('beforetoggle', open)
    if (wasOpen && pop && !pop.matches(':popover-open')) {
      // the button first: closing the popover gives focus back to what had it
      document.querySelector<HTMLElement>('.site-bar-theme')?.focus({ preventScroll: true })
      pop.showPopover()
    }
    return () => pop?.removeEventListener('beforetoggle', open)
  }, [wasOpen])
  return <ThemeShell warm={() => { themePanel.prefetch(); setOn(true) }}>{on && <Panel />}</ThemeShell>
}
