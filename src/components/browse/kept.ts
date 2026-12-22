/**
 * The page left behind a card page (#794). A card opened from ALL or a category page used to unmount that page in the
 * tap's own task: React removed its whole grid (8 to 17 ms of `removeChild` traced at 4x on a desktop) and ran every
 * card's cleanup, and the task sat at the 50 ms long-task line. Now the tap leaves the page mounted behind the card
 * page, hidden (`data-kept`: `content-visibility: hidden`, `inert`, `aria-hidden`, ./Browse.css), so it only builds
 * the card page. The left-behind page then goes in two small tasks of its own: its cards right after the card page's
 * first frame (./useWindow.ts drains them), and the rest once the page is idle (App drops it).
 *
 * It is never shown again. Showing it on Back was tried: the page came back with every slot laid out and painted
 * (51 ms of layout and 107 ms of paint at 4x, where a fresh ALL lays out 19 ms of what is on screen), since the slots
 * off screen lost their `content-visibility: auto` skip while hidden. Back mounts ALL afresh, as before.
 *
 * Each page App renders has a generation (`gen`, its React key): the left-behind page keeps its key, so React moves
 * nothing, and a page opened next (Back before the drop) gets the next one. At most one page is left behind, so hopping
 * between ALL and cards never grows memory. A board is never left behind: its open and its Back are view transitions
 * that fly the card between the board and the card page, and a second copy of the card would get in their way.
 *
 * Plain logic, so a Node check can walk it (scripts/verify/kept-place.ts).
 */

/** The places that may be left behind: ALL (`EXPLORE|*`) and a category page (`EXPLORE|@<id>`), as App's swap key names them. */
export const keepable = (place: string) => /^EXPLORE\|(\*|@.)/.test(place)

/** A page left behind a card page: its generation (its React key) and the place it shows. */
export interface LeftBehind { gen: number; shown: string }

/** What App knew at its last render: was a card page up, the place on screen, the live generation and the page left behind. */
export interface KeptState { card: boolean; shown: string; gen: number; left: LeftBehind | null }

/**
 * The state for this render, from the last one and this one's `card` (a card page is up), `shown` (the place the exit
 * swap shows) and `at` (the place asked for). A card page that just opened over ALL or a category page, settled on
 * screen, leaves that page behind and moves the live generation on. Anything else keeps what is left behind until
 * `dropped`. A second page left behind replaces the first, which then unmounts in that commit (a quick ALL, card,
 * Back, card), so there is never more than one.
 */
export function nextKept(last: KeptState, card: boolean, shown: string, at: string): KeptState {
  const opened = card && !last.card && last.shown === shown && shown === at && keepable(shown)
  const left = opened ? { gen: last.gen, shown } : last.left
  const gen = opened ? last.gen + 1 : last.gen
  return left === last.left && gen === last.gen && card === last.card && shown === last.shown ? last : { card, shown, gen, left }
}

/** The state once the page left behind has unmounted. */
export const dropped = (s: KeptState): KeptState => (s.left ? { ...s, left: null } : s)
