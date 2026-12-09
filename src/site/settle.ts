/**
 * The page's own content is up (#617). On a cold load of a card page the idle-time chunks (the command layer, the
 * footer's live band, the board sheet) wait until the card page has drawn its card and its text: on a slow phone the
 * page goes idle while its card's chunks are still on the wire, and those extras then took bandwidth and main-thread
 * time ahead of the page's largest paint. Every other page is settled from the start. A card page that never says so
 * (its view failed to load) settles after `HOLD_MS`. First-load code, kept tiny.
 */
let settled = true
const waiting = new Set<() => void>()

/** The longest a held page waits for its content before the idle work runs anyway. */
export const HOLD_MS = 5000

/** Hold idle work until `settle()` (or `HOLD_MS`). Called once, at load, by a page whose content loads lazily. */
export function holdSettle() {
  if (!settled) return
  settled = false
  setTimeout(settle, HOLD_MS)
}
/** The page's content has rendered: what waited runs now. */
export function settle() {
  if (settled) return
  settled = true
  for (const f of waiting) f()
  waiting.clear()
}
/** Run `f` once the page has settled (now, if it has). Returns the cleanup, for an effect. */
export function onSettled(f: () => void): () => void {
  if (settled) { f(); return () => {} }
  waiting.add(f)
  return () => { waiting.delete(f) }
}
