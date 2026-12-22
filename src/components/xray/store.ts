/**
 * C10 "explorable layer" state: X-ray (per card + global), solo/mute per card, a renderer override,
 * the time machine (frozen shared clock) and a few app-wide toggles the ⌘K palette and the dot shell flip.
 * A tiny external store (no dependency): `useXR(select)` re-renders only when the selected slice changes.
 *
 * Nothing in here changes how a card renders while X-ray is off and every toggle is at its default. Every card reads
 * this store, so it stays small: what the toggles do (X-ray, solo / mute, the time machine) lives in ./actions.ts,
 * loaded with the palette, the shell and the X-ray overlay, off first load (#539).
 */
import { useSyncExternalStore } from 'react'
import type { DotStyle, GridConfig, Layer, ThemeTokens } from '../../engine'
import type { WidgetContext, WidgetPreset } from '../../widgets/types'

export type RendererOverride = 'auto' | 'svg' | 'canvas' | 'webgl'
export interface XRState {
  /** X-ray every card. */
  global: boolean
  /** Card instances X-rayed one by one (instance keys). */
  on: ReadonlySet<string>
  /** The card the inspector panel shows (follows the hovered X-ray card). */
  active: string | null
  /** Per card instance: the one layer index shown alone. */
  solo: Readonly<Record<string, number | undefined>>
  /** Per card instance: hidden layer indexes. */
  muted: Readonly<Record<string, readonly number[]>>
  renderer: RendererOverride
  /** Time machine: the shared clock is paused and scrubbable. */
  frozen: boolean
  /** Placeholder for display skins (C7): the palette / shell set it, nothing reads it yet but `dot480:skin` listeners. */
  skin: string
  fpsHud: boolean
  toast: { text: string; id: number } | null
}

let state: XRState = { global: false, on: new Set(), active: null, solo: {}, muted: {}, renderer: 'auto', frozen: false, skin: 'none', fpsHud: false, toast: null }
const listeners = new Set<() => void>()
export const xrState = () => state
export function setXR(patch: Partial<XRState> | ((s: XRState) => Partial<XRState>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export function useXR<T>(select: (s: XRState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state))
}

let toastId = 0
export function toast(text: string) {
  const id = ++toastId
  setXR({ toast: { text, id } })
  window.setTimeout(() => { if (state.toast?.id === id) setXR({ toast: null }) }, 2400)
}

// ── U2 card actions: the card strip (eager) hands them to the lazy command layer; queued until it listens ──
export type CardAction = 'how' | 'remix' | 'link' | 'png' | 'wallpaper' | 'open'
export interface CardActionArgs { key: string; preset: WidgetPreset; data: Record<string, number>; layers: (ctx: WidgetContext) => Layer[]; grid: GridConfig; style: DotStyle; theme: ThemeTokens; animated: boolean }
type CardActionFn = (action: CardAction, a: CardActionArgs) => void
let actionFn: CardActionFn | null = null, queued: Parameters<CardActionFn> | null = null
/** OPEN's own handler (App's, src/site/app/cardOpen.ts): first-load code, so an OPEN never waits in the queue (#794). */
let openFn: ((id: string) => void) | null = null
export function cardAction(...a: Parameters<CardActionFn>) {
  if (a[0] === 'open' && openFn) return openFn(a[1].preset.id)
  if (actionFn) actionFn(...a); else queued = a
}
export function onCardOpen(fn: (id: string) => void) {
  openFn = fn
  return () => { if (openFn === fn) openFn = null }
}
export function onCardAction(fn: CardActionFn) {
  actionFn = fn
  if (queued) { const q = queued; queued = null; fn(...q) }
  return () => { if (actionFn === fn) actionFn = null }
}

// ── X-ray ───────────────────────────────────────────────────────────────────────────────
export const isXRay = (s: XRState, key: string) => s.global || s.on.has(key)
