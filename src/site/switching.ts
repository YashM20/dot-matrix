/**
 * A theme or DISPLAY pick in flight (#578). The pick shows at once: the picked option reads `pickedTheme()` before the
 * theme store has it, and the header control behind the pick shows busy dots (`switching()`), while the page applies it
 * and the cards re-sample in a transition (`useTransitionStore`). The busy state ends the next time the main thread
 * goes idle, so it covers the cards' work and no more. React-free and tiny: the header reads it on first load.
 */
import type { ThemePrefs } from './theme/theme'

export type SwitchKind = 'theme' | 'display'
interface Switch { kind: SwitchKind; pick: Partial<ThemePrefs> | null }

let now: Switch | null = null, seq = 0
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }

export const switching = (): SwitchKind | null => now?.kind ?? null
export const pickedTheme = (): Partial<ThemePrefs> | null => now?.pick ?? null
export function subscribeSwitch(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb) } }

/** A pick starts: the picked option and the busy dots show from the next frame. */
export function beginSwitch(kind: SwitchKind, pick?: Partial<ThemePrefs>): void {
  seq++
  now = { kind, pick: pick ?? null }
  emit()
}

/** The store has the pick: busy ends once the page is idle (the cards have re-sampled and drawn). */
export function settleSwitch(): void {
  const id = seq
  const idle = typeof requestIdleCallback === 'function' ? (f: () => void) => requestIdleCallback(f, { timeout: 2000 }) : (f: () => void) => setTimeout(f, 300)
  const end = () => { if (id === seq && now) { now = null; emit() } }
  // a frame first: the update has only queued the cards' work, and an idle period could open before it starts
  if (typeof requestAnimationFrame === 'function' && document.visibilityState !== 'hidden') requestAnimationFrame(() => idle(end))
  else idle(end)
}
