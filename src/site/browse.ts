/**
 * ALL (#315, was BROWSE #182): every card from every board in one grid, EXPLORE's view on `/`. This module is the
 * part the first load needs (the old path and the query keys); the grid, its data and the query parser load lazily
 * (`src/components/browse/`). Pure and DOM-free.
 */

/** BROWSE's old page: it redirects to `/` (vercel.json) and the app reads it as ALL (src/site/views.ts). */
export const BROWSE_PATH = '/browse/'
/** ALL's filters in the query: `tag` = a card tag, `q` = name search. ALL keeps them, other views drop them. BROWSE's
 * old `in=<board>` filter opens that board instead (src/site/views.ts). */
export const BROWSE_PARAMS = ['tag', 'q'] as const

/** Sent on `window` when something outside ALL asks for a tag filter (`wantTag`): ALL, if it is showing, takes it at once. */
export const WANT_TAG_EVENT = 'dot480:want-tag'
let wanted: string | undefined
/** Open ALL on a tag (the palette's "New cards", #498): ALL takes it when it mounts, or at once if it is showing. */
export function wantTag(tag: string) { wanted = tag; window.dispatchEvent(new Event(WANT_TAG_EVENT)) }
/** The tag asked for and not yet taken (ALL's first render reads it; its mount effect clears it). */
export const wantedTag = (): string | undefined => wanted
export const clearWantedTag = () => { wanted = undefined }
