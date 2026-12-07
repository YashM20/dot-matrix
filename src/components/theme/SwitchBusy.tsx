/**
 * The busy state of a theme or DISPLAY pick (#578, `src/site/switching.ts`): the pick shows at once, and while the
 * page applies it the pressed header button shows `BusyDots` in place of its caret, the theme controls show them in
 * their head, and `SwitchStatus` says "Applying theme" (or display) politely to a screen reader. Styles: `.switch-busy`
 * in src/site/theme/wipe.css. First load (the header buttons use it), so it stays this small.
 */
import { useSyncExternalStore } from 'react'
import { subscribeSwitch, switchState, type SwitchKind } from '../../site/switching'

const IDLE = switchState()
/** True while a pick of this kind applies. */
export const useSwitching = (kind: SwitchKind): boolean => useSyncExternalStore(subscribeSwitch, switchState, () => IDLE)[kind]

export function BusyDots() {
  return <span className="switch-busy" aria-hidden="true"><i /><i /><i /></span>
}

/**
 * A polite live region: one line while a pick applies, empty otherwise. Needs the page's `.sr-only` (the app's
 * src/site/app/a11y.css, the essay's essay.css, the legal pages' legal.css).
 */
export function SwitchStatus() {
  const s = useSyncExternalStore(subscribeSwitch, switchState, () => IDLE)
  return <span className="sr-only" role="status">{s.theme ? 'Applying theme' : s.display ? 'Applying display' : ''}</span>
}
