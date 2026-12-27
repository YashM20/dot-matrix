import { useEffect, type ReactNode } from 'react'
import { pickSkin, SKIN_NAMES } from '../../engine/display/names'
import { setSkin, useDisplaySkinLater } from './store'
import { SwitchStatus } from '../theme/SwitchBusy'

/**
 * Global display skin (C7). Mirrors the current skin on `<html>` as a `.skin-<name>` class (a page-level hook; not
 * `data-skin`, which skins.css keys on the card surfaces, so a change to it on `<html>` restyled every element, #794),
 * follows `?skin=` on back/forward, and exposes `window.dot480.setSkin` for consoles and
 * tooling. Cards read the skin themselves (`DisplaySurface`), so this never re-renders a board. It also holds the polite
 * live region that says a theme or DISPLAY pick is applying (#578).
 */
export function DisplaySkinProvider({ children }: { children?: ReactNode }) {
  'use no memo' // first-load bytes: its effects name their dependencies and its children come from the parent (#794)
  // `<html>`'s class follows with the cards (#578), after the pick's first frame
  const skin = useDisplaySkinLater()
  useEffect(() => {
    const root = document.documentElement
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
