visitor: No visible change.
engineering: mobile-core's first-load check allows the TRENDING list's lazy chunk (trendingLoad, #742). It loads once the page has settled and gone idle, and on a slow runner that sometimes landed inside the check's window, failing about 1 run in 5 on main.
