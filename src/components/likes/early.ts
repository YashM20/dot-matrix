/**
 * The card page's early likes read (#758): it goes out while the page's board loads, so the rail knows on its first
 * paint whether to hold the like row's place (./slot.tsx). One read per page load, shared with the button's (./client.ts).
 */
import { flag } from '../../site/flags'

/** What the widgets read answered: `off` is a 404 (no likes on this deployment). */
let answer: 'off' | 'on' | undefined
let read: Promise<void> | undefined

/** The answer so far: `off`, `on`, or undefined while the read runs (or before it starts). */
export const likesAnswer = () => answer

/** Start the widgets read now, once (again after a read that could not load its chunk). */
export function readLikes(): Promise<void> {
  if (import.meta.env.VITE_FLAG_LIKES === 'kill' || !flag('likes')) return Promise.resolve()
  return read ??= import('./client').then(c => c.widgetsAnswer()).then(why => { answer = why === 'off' ? 'off' : 'on' }, () => { read = undefined })
}
