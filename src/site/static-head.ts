/**
 * The built page's static head (scripts/site/board-head-html.ts: boards #644, `/`, the category pages and ABOUT #780):
 * `.dot-board`, a copy of the top of the page after the root, named by the place it was built for in `data-at`, App's
 * swap key (`EXPLORE|light`, `EXPLORE|*`, `EXPLORE|@play`, `ABOUT|*`). First-load code: a few lines, no imports.
 */

/** The copy's own stylesheet (scripts/site/seo.ts). */
export const HEAD_CSS_ID = 'dot-board-css'
/**
 * Takes the copy out unless it was built for `at`; with no place, always (the page has drawn its own words). With the
 * copy gone its rules go too: their `body:has(#root ...)` hide rule made every node added to the page restyle the whole
 * page, cards and their controls included (#794).
 */
export const dropHead = (at = '') => {
  document.querySelector(`.dot-board:not([data-at="${at}"])`)?.remove()
  if (!document.querySelector('.dot-board')) document.getElementById(HEAD_CSS_ID)?.remove()
}
