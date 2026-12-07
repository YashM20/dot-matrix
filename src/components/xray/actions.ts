/**
 * What X-ray's toggles do (#539): X-ray one card or all, solo / mute a layer, the probes the inspector reads, and the
 * time machine. Split from ./store.ts, which every card reads in first load; only the palette, the shell and the X-ray
 * overlay import these, and they load lazily.
 */
import { sharedClock } from '../../engine/clock'
import type { DotStyle, GridConfig, Layer, ThemeTokens } from '../../engine'
import type { WidgetContext, WidgetPreset } from '../../widgets/types'
import { setXR, xrState } from './store'

export function toggleCard(key: string) {
  setXR(s => {
    // under global X-ray, X on one card switches just that card off (the rest stay lit, one by one)
    if (s.global) return { global: false, on: new Set(cardKeys().filter(k => k !== key)), active: s.active === key ? null : s.active }
    const on = new Set(s.on)
    if (on.has(key)) on.delete(key); else on.add(key)
    return { on, active: on.has(key) ? key : s.active === key ? null : s.active }
  })
}
export function toggleGlobal(force?: boolean) {
  setXR(s => {
    const global = force ?? !(s.global || s.on.size > 0)
    return { global, on: new Set(), active: global ? s.active : null }
  })
}
export function soloLayer(key: string, i: number) {
  setXR(s => ({ solo: { ...s.solo, [key]: s.solo[key] === i ? undefined : i } }))
}
export function muteLayer(key: string, i: number) {
  setXR(s => {
    const m = s.muted[key] ?? []
    return { muted: { ...s.muted, [key]: m.includes(i) ? m.filter(x => x !== i) : [...m, i] } }
  })
}

/** Every mounted card instance (the DOM is the registry: `DotWidget` stamps `data-xr-key`). */
export const cardKeys = () => [...document.querySelectorAll<HTMLElement>('[data-xr-key]')].map(el => el.dataset.xrKey!)
export const cardElement = (key: string) => document.querySelector<HTMLElement>(`[data-xr-key="${CSS.escape(key)}"]`)
/** The card under the pointer, if any. */
export function hoveredCard(): HTMLElement | null {
  const hovered = document.querySelectorAll<HTMLElement>('[data-xr-key]:hover')
  return hovered[hovered.length - 1] ?? null
}

/** What an X-ray overlay knows about its card (read by the inspector; refreshed on the overlay's render). */
export interface CardProbe {
  key: string
  preset: WidgetPreset
  /** The card's full layer function (before solo/mute). */
  layers: (ctx: WidgetContext) => Layer[]
  data: Record<string, number>
  grid: GridConfig
  style: DotStyle
  theme: ThemeTokens
  animated: boolean
  fps: number
  /** Renderer the canvas last reported (`svg` / `canvas`, or whatever DotCanvas reports, e.g. `webgl`). */
  mode: () => string
  worker: () => boolean
  stats: { fps: number; dots: number; t: number }
}
export const probes = new Map<string, CardProbe>()

// ── time machine ────────────────────────────────────────────────────────────────────────
let watching = false
function watchVisibility() {
  if (watching || typeof document === 'undefined') return
  watching = true
  // the shared clock resumes itself when the tab comes back; a frozen board must stay frozen
  sharedClock()
  document.addEventListener('visibilitychange', () => { if (xrState().frozen) sharedClock().pause() })
}
export function freeze() {
  watchVisibility()
  sharedClock().pause()
  if (!xrState().frozen) setXR({ frozen: true })
}
export function resume() {
  if (!xrState().frozen) return
  setXR({ frozen: false })
  if (document.visibilityState !== 'hidden') sharedClock().resume()
}
/** Jump board time to `t` seconds (freezes first). */
export function scrub(t: number) {
  freeze()
  sharedClock().seek(Math.max(0, t))
}
export const boardTime = () => sharedClock().time()
