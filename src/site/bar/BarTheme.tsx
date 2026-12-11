/**
 * The site bar's THEME control on the React pages (the blog, its posts, the lab; #34): `./ThemeShell.tsx` with the
 * panel mounted once it is wanted. The panel is a lazy chunk (the app's theme controls), so a reader who never opens
 * it never loads it: a hover or focus on the button starts it, and the first open mounts it.
 */
import { useEffect, useState } from 'react'
import { warmComponent } from '../../hooks/warmComponent'
import { THEME_ID } from './items'
import { ThemeShell } from './ThemeShell'

const themePanel = warmComponent(() => import('./ThemePanel').then(m => m.ThemePanel))
const Panel = themePanel.Component

export function BarTheme() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const pop = document.getElementById(THEME_ID)
    const open = (e: Event) => { if ((e as ToggleEvent).newState === 'open') setOn(true) }
    pop?.addEventListener('beforetoggle', open)
    return () => pop?.removeEventListener('beforetoggle', open)
  }, [])
  return <ThemeShell warm={() => { void themePanel.warm().catch(() => {}); setOn(true) }}>{on && <Panel />}</ThemeShell>
}
