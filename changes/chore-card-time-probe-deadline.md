visitor: none
engineering: The card-time browser probe draws 24 Canvas and 12 WebGL2 warm-up frames instead of 6 s of them, times the GL breakdown on every 4th frame, logs each step's seconds and warns past 60% of its deadline, and its secs in probe-list.ts now match what it takes, so a slow runner no longer fails it on the deadline (#794, #873).
