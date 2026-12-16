visitor: none
engineering: A post, a front page and a board wait until their static copy is on screen, not only painted, before they take over, as card pages do since #784 (`src/site/shown.ts`): the essay's lede could be replaced in between, and React's copy then set LCP behind every script (#779, #780). The `describe` determinism check pins its clock.
