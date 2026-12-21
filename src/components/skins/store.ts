/**
 * The global display skin (C7): one value for the whole site. A `?skin=` link decides, else localStorage
 * `dot480:skin`, default `oled` (`pickSkin`: a link or save naming an unknown or removed skin opens on OLED, no error).
 * `setSkin(name)` is the public entry point (switcher, command palette, a terminal `skin crt`); it keeps the
 * URL and storage in sync.
 */
import { useSyncExternalStore } from 'react'
import { isSkinName, pickSkin, type SkinName } from '../../engine/display/names'
import { replaceUrl } from '../../site/safe-url'
import { useTransitionStore } from '../../hooks/useTransitionStore'
import { beginSwitch, settleSwitch } from '../../site/switching'
import { onActivate } from '../../site/activation'

const KEY = 'dot480:skin'

function initialSkin(): SkinName {
  if (typeof window === 'undefined') return 'oled'
  let stored: string | null = null
  try { stored = localStorage.getItem(KEY) } catch { /* storage blocked */ }
  return pickSkin(new URLSearchParams(window.location.search).get('skin'), stored)
}

let skin: SkinName | undefined
const currentSkin = (): SkinName => (skin ??= initialSkin())
/** Seconds (performance clock) of the last switch: cards time their refresh from it. */
let changedAt = 0
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }

// a prerendered page (#707): a DISPLAY picked in this tab after the prerender started shows once the page is opened
if (typeof window !== 'undefined') onActivate(() => {
  const next = initialSkin()
  if (next === currentSkin()) return
  skin = next
  changedAt = performance.now() / 1000
  emit()
})

export const getSkin = (): SkinName => currentSkin()
export const skinChangedAt = (): number => changedAt
export function subscribeSkin(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb) } }

/** Switch every board to `name` (ignored if unknown). Updates `?skin=` (dropped for the default) and localStorage. */
export function setSkin(name: string): void {
  if (!isSkinName(name) || name === currentSkin()) return
  skin = name
  changedAt = performance.now() / 1000
  try { localStorage.setItem(KEY, name) } catch { /* storage blocked */ }
  try {
    const url = new URL(window.location.href)
    if (name === 'oled') url.searchParams.delete('skin'); else url.searchParams.set('skin', name)
    replaceUrl(url)
  } catch { /* no history (sandboxed frame) */ }
  // the menu and the busy dots show it at once; the cards and their overlays follow in a transition (#578)
  beginSwitch('display')
  emit()
  settleSwitch('display')
}

export const useDisplaySkin = (): SkinName => useSyncExternalStore(subscribeSkin, getSkin, () => 'oled')
/** `useDisplaySkin()` for the cards and their overlays (#578): a switch re-renders them in a transition, after the menu has shown it. */
export const useDisplaySkinLater = (): SkinName => useTransitionStore(subscribeSkin, getSkin)
