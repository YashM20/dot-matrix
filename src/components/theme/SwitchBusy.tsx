/**
 * The busy state of a theme or DISPLAY pick (#578, `src/site/switching.ts`): the pick shows at once, and while the
 * page applies it the pressed header button shows `BusyDots` in place of its caret, the theme controls show them in
 * their head, and `SwitchStatus` says "Applying theme" (or display) politely to a screen reader. Styles: `.switch-busy`
 * in src/site/theme/wipe.css. First load (the header buttons use it), so it stays this small.
 */
import { useSyncExternalStore } from 'react'
import { subscribeSwitch, switching, type SwitchKind } from '../../site/switching'

export const useSwitching = (): SwitchKind | null => useSyncExternalStore(subscribeSwitch, switching, () => null)

export function BusyDots() {
  return <span className="switch-busy" aria-hidden="true"><i /><i /><i /></span>
}

/** A polite live region: one line while a pick applies, empty otherwise. */
export function SwitchStatus() {
  const kind = useSwitching()
  return <span className="sr-only" role="status">{kind ? `Applying ${kind}` : ''}</span>
}
