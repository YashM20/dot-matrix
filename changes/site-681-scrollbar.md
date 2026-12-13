visitor: Scrollbars across the site are now thin and quiet, with no arrow buttons, and get brighter when you point at the area they scroll.
engineering: One scrollbar style in src/site/scroll.css (thin, --dim thumb on a clear track, --mute on hover, press and focus, a WebKit fallback for Safari before 26.2, system bar under forced colors), checked by scripts/verify/scrollbar.ts (#681, #730).
