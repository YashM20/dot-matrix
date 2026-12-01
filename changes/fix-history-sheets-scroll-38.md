visitor: On a phone, Back closes an open sheet or the search instead of leaving the page, and Back and Forward return you to where you were on the page.
engineering: src/site/history.ts makes each open phone sheet a history entry and keeps each entry's scroll with scrollRestoration manual; the nav probe now enforces its sheet and scroll checks (#38, PR #TBD).
