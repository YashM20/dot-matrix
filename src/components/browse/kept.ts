/**
 * The place kept behind a card page (#794). A card opened from ALL or a category page used to unmount that page in the
 * tap's own task: React removed its whole grid (14 to 17 ms of `removeChild` traced at 4x on a desktop) and ran every
 * card's cleanup, and the task sat at the 50 ms long-task line. Now the page stays mounted behind the card page,
 * hidden (`data-kept`: `content-visibility: hidden`, `inert`, `aria-hidden`, ./Browse.css), so the tap only builds the
 * card page, and Back shows the page again with its DOM, its cards and its layout as they were.
 *
 * At most one place is kept, so hopping between ALL and cards never grows memory: PREV / NEXT keep the same one, and
 * any other move drops it. A board is never kept: its open and its Back are view transitions that fly the card between
 * the board and the card page (src/site/viewTransition.ts), and a second copy of the card would get in their way.
 *
 * Plain logic, so a Node check can walk it (scripts/verify/kept-place.ts).
 */

/** The places that may be kept: ALL (`EXPLORE|*`) and a category page (`EXPLORE|@<id>`), as App's swap key names them. */
export const keepable = (place: string) => /^EXPLORE\|(\*|@.)/.test(place)

/** What App knew at its last render: was a card page up, which place was on screen and which one was kept. */
export interface KeptState { card: boolean; shown: string; kept: string }

/**
 * The place to keep hidden now ('' for none), from the last render's state and this one's: `card` (a card page is up),
 * `shown` (the place the exit swap shows) and `at` (the place asked for).
 *  - A card page over a kept place keeps it while that place stays asked for (PREV / NEXT, the side panel).
 *  - A card page that just opened over ALL or a category page, settled on screen, keeps it.
 *  - Leaving a card page for somewhere else keeps the old place hidden through the exit swap, until it unmounts: it
 *    never shows again on the way out.
 *  - Back to the kept place (no card page, the same place asked for) shows it: nothing is kept.
 */
export function keptPlace(last: KeptState, card: boolean, shown: string, at: string): string {
  if (card) {
    if (last.kept) return last.kept === shown && shown === at ? last.kept : ''
    return !last.card && last.shown === shown && shown === at && keepable(shown) ? shown : ''
  }
  return last.kept && shown === last.kept && at !== shown ? last.kept : ''
}
