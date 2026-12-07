/**
 * Theme and DISPLAY picks in flight (#578). A pick shows at once: the picked option reads `pickedTheme()` before the
 * theme store has it, and the header control behind the pick shows busy dots (`switchState().theme` / `.display`) while
 * the page applies it and the cards re-sample in a transition (`useTransitionStore`). The two kinds are kept apart, so a
 * DISPLAY pick never drops a theme pick that is still waiting for its frame.
 * Busy ends a frame after the cards have committed the change (`afterReaders`), or after `CAP_MS` at most.
 * React-free apart from that one call, and small: the header reads it on first load.
 */
import type { ThemePrefs } from './theme/theme'
import { afterReaders } from '../hooks/useTransitionStore'

export type SwitchKind = 'theme' | 'display'
export interface SwitchState {
  readonly theme: boolean
  readonly display: boolean
  /** A theme pick the store doesn't have yet (merged: the last pick wins, key by key). */
  readonly pick: Partial<ThemePrefs> | null
}
/** The longest the busy dots stay after the store has the pick. */
export const CAP_MS = 800

let state: SwitchState = { theme: false, display: false, pick: null }
const tokens: Record<SwitchKind, number> = { theme: 0, display: 0 }
const listeners = new Set<() => void>()
const set = (next: Partial<SwitchState>) => { state = { ...state, ...next }; for (const l of listeners) l() }

export const switchState = (): SwitchState => state
export const pickedTheme = (): Partial<ThemePrefs> | null => state.pick
export function subscribeSwitch(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb) } }

/** A pick starts: the picked option and the busy dots show from the next frame. */
export function beginSwitch(kind: SwitchKind, pick?: Partial<ThemePrefs>): void {
  tokens[kind]++
  set(kind === 'theme' ? { theme: true, pick: pick ?? null } : { display: true })
}

/** The store has the pick: the picked option is the store's again, and busy ends once the cards have it. */
export function settleSwitch(kind: SwitchKind): void {
  const id = tokens[kind]
  if (kind === 'theme' && state.pick) set({ pick: null })
  let ended = false
  const end = () => { if (ended) return; ended = true; if (id === tokens[kind] && state[kind]) set({ [kind]: false }) }
  afterReaders(end)
  setTimeout(end, CAP_MS)
}

/** A pick taken back before it landed (picked back to what the store has): nothing is waiting and nothing is busy. */
export function cancelSwitch(kind: SwitchKind): void {
  tokens[kind]++
  if (state[kind] || (kind === 'theme' && state.pick)) set(kind === 'theme' ? { theme: false, pick: null } : { display: false })
}
