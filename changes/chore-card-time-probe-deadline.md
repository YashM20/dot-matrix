visitor: none
engineering: The card-time browser probe draws 12 warm-up frames instead of 6 s of them and splits the WebGL time apart on every 4th frame, logs each step's seconds and warns past 60% of its deadline, and its secs in probe-list.ts match what it takes, so a slow runner no longer fails it on the deadline (#794).
