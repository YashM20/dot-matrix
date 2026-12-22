visitor: none
engineering: React's startup on a cold card page (#794, #886): the bars render a second time only when they held parts back, and only once the page has settled, and a phone's card page renders its footer once the card is up; guarded by `scripts/verify/shell-startup.ts`.
