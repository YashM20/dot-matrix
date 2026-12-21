/**
 * Reduced motion, from one place (#351). The palette's setting (on, off, system) wins over the OS query both ways,
 * in JS and in CSS:
 * - JS asks `reducedMotion()` (and `scrollBehavior()` for smooth scrolls), and `onMotionChange` hears a change.
 * - CSS keys off `<html data-motion="reduce|full">`, which this module writes at boot and on every change. The
 *   reduced-motion rules sit under `:where([data-motion="reduce"])`; `src/site/app/a11y.css` keeps the media query
 *   as the fallback for the moment before this runs.
 * The setting persists in localStorage `dot480:motion` (`on` or `off`; system removes the key). It is read once, at
 * module load, before the first `changed()`, so the first paint already has the right `data-motion`. Any other
 * stored value counts as system.
 * Node-safe: without a window it answers false and writes nothing. `win` lets a module with an injected window
 * (`src/site/light.ts`) ask the same question.
 */
export type MotionSetting = 'system' | 'on' | 'off'

const QUERY = '(prefers-reduced-motion: reduce)', KEY = 'dot480:motion'
const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage ?? null } catch { return null } }
/** The stored setting as an override: `on` is true, `off` false, anything else (or no storage) null, the OS. */
const stored = (): boolean | null => {
  try { const v = store()?.getItem(KEY); return v === 'on' ? true : v === 'off' ? false : null } catch { return null }
}
let override: boolean | null | undefined
const getOverride = (): boolean | null => (override === undefined ? (override = stored()) : override)
const listeners = new Set<() => void>()
type Win = Pick<Window, 'matchMedia'>
let mql: MediaQueryList | null | undefined
const getMql = (): MediaQueryList | null => {
  if (mql !== undefined) return mql
  mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null
  if (typeof mql?.addEventListener === 'function') mql.addEventListener('change', changed)
  return mql
}

export const reducedMotion = (win?: Win | null): boolean => {
  const o = getOverride()
  if (o !== null) return o
  if (win === undefined) return !!getMql()?.matches
  try { return !!win?.matchMedia?.(QUERY).matches } catch { return false }
}
export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth')
export const motionSetting = (): MotionSetting => { const o = getOverride(); return o === null ? 'system' : o ? 'on' : 'off' }

/** Hear the answer change (the setting or the OS query). Returns the unsubscribe. */
export function onMotionChange(cb: () => void): () => void {
  getMql()
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

function syncAttr() {
  if (typeof document === 'undefined') return
  const want = reducedMotion() ? 'reduce' : 'full'
  if (document.documentElement.dataset.motion !== want) document.documentElement.dataset.motion = want
}

function changed() {
  syncAttr()
  for (const l of [...listeners]) l()
}

export function setReducedMotion(s: MotionSetting) {
  override = s === 'system' ? null : s === 'on'
  try { if (s === 'system') store()?.removeItem(KEY); else store()?.setItem(KEY, s) } catch { /* storage blocked: this page only */ }
  getMql()
  changed()
}

// a saved override beats the OS before first paint; with no override CSS's @media fallback already matches the OS, so
// writing data-motion waits a task and avoids dirtying <html> styles during module evaluation (#794)
if (typeof document !== 'undefined') {
  if (getOverride() !== null) syncAttr()
  else setTimeout(() => { getMql(); syncAttr() }, 0)
}
