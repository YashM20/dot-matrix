/**
 * The built page's static head (scripts/site/board-head-html.ts: boards #644, `/`, the category pages and ABOUT #780):
 * `.dot-board`, a copy of the top of the page after the root, named by the place it was built for in `data-at`, App's
 * swap key (`EXPLORE|light`, `EXPLORE|*`, `EXPLORE|@play`, `ABOUT|*`). First-load code: one line, no imports.
 */

/** Takes the copy out unless it was built for `at`; with no place, always (the page has drawn its own words). */
export const dropHead = (at = '') => document.querySelector(`.dot-board:not([data-at="${at}"])`)?.remove()
