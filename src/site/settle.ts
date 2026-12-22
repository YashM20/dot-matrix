/**
 * The page's own content is up (#617). On a cold load of a card page the idle-time chunks (the command layer, the
 * footer's live band, the board sheet) wait until the card page has drawn its card and its text: on a slow phone the
 * page goes idle while its card's chunks are still on the wire, and those extras then took bandwidth and main-thread
 * time ahead of the page's largest paint. Every other page is settled from the start. A card page that never says so
 * (its view failed to load) settles after `HOLD_MS`.
 * A prerendered page (#707, `./activation.ts`) runs none of it until the visitor opens it: analytics, TRENDING's read
 * and the idle chunks all wait here, so a prerender nobody opens counts nothing and fetches nothing for the visitor.
 * First-load code, kept tiny.
 */
import { prerendering, whenShown } from './activation'

let settled = true, armed = false
const waiting = new Set<() => void>()

/** The longest a held page waits for its content before the idle work runs anyway. */
export const HOLD_MS = 5000

function flush() {
  if (!settled || prerendering()) return
  for (const f of waiting) f()
  waiting.clear()
}

/** Hold idle work until `settle()` (or `HOLD_MS`). Called once, at load, by a page whose content loads lazily. */
export function holdSettle() {
  if (!settled) return
  settled = false
  setTimeout(settle, HOLD_MS)
}
/** The page's content has rendered: what waited runs now (on a prerender, once it is shown). */
export function settle() {
  if (settled) return
  settled = true
  flush()
}
/** True once the page has settled and is shown: `onSettled` would run its callback at once. */
export const isSettled = () => settled && !prerendering()
/** Run `f` once the page has settled and is shown (now, if both). Returns the cleanup, for an effect. */
export function onSettled(f: () => void): () => void {
  if (isSettled()) { f(); return () => {} }
  waiting.add(f)
  if (!armed && prerendering()) { armed = true; whenShown(() => { armed = false; flush() }) }
  return () => { waiting.delete(f) }
}
