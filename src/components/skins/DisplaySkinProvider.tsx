import { useEffect, type ReactNode } from 'react'
import { pickSkin, SKIN_NAMES } from '../../engine/display/names'
import { setSkin, useDisplaySkinLater } from './store'
import { SwitchStatus } from '../theme/SwitchBusy'

/**
 * Global display skin (C7). Mirrors the current skin on `<html data-skin>` and `.skin-<name>` (page-level
 * CSS hooks), follows `?skin=` on back/forward, and exposes `window.dot480.setSkin` for consoles and
 * tooling. Cards read the skin themselves (`DisplaySurface`), so this never re-renders a board. It also holds the polite
 * live region that says a theme or DISPLAY pick is applying (#578).
 */
export function DisplaySkinProvider({ children }: { children?: ReactNode }) {
  'use no memo' // first-load bytes: its effects name their dependencies and its children come from the parent (#794)
  // `<html data-skin>` follows with the cards (#578): changing it restyles the page, which the pick's first frame skips
  const skin = useDisplaySkinLater()
  useEffect(() => {
    const root = document.documentElement
    root.dataset.skin = skin
    for (const s of SKIN_NAMES) root.classList.toggle(`skin-${s}`, s === skin)
  }, [skin])
  useEffect(() => {
    const onPop = () => setSkin(pickSkin(new URLSearchParams(window.location.search).get('skin'), null))
    window.addEventListener('popstate', onPop)
    window.dot480 = { ...window.dot480, setSkin }
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return <>{children}<SwitchStatus /></>
}
