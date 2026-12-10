/**
 * Ambient mode's address (#667), the part on first load: `?ambient` shows today's card, `?ambient=<slug>` a given
 * card, behind the `ambient` flag (./flags.ts). Plain module, no React. Opening and leaving are ./ambient-open.ts,
 * which only lazy code imports; the gate App mounts is ./ambient.tsx.
 */
import { flag, subscribeFlags } from './flags'

export const AMBIENT_KEY = 'ambient'
/** Fired on `window` when ambient mode opens or leaves without a history move (a push, or the param dropped in place). */
export const AMBIENT_EVENT = 'dot480:ambient'

/** The card to show: a slug, '' for today's; null while closed or the flag is off. */
export const ambientCard = (): string | null =>
  flag('ambient') ? new URLSearchParams(location.search).get(AMBIENT_KEY)?.trim().toLowerCase() ?? null : null

export function subscribeAmbient(cb: () => void) {
  addEventListener('popstate', cb)
  addEventListener(AMBIENT_EVENT, cb)
  const off = subscribeFlags(cb)
  return () => { removeEventListener('popstate', cb); removeEventListener(AMBIENT_EVENT, cb); off() }
}
