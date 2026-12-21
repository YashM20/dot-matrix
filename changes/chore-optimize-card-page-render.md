visitor: none
engineering: Card pages skip the layout of the hidden crawlable block while the app loads (off-screen, content-visibility: auto). A time-of-day card's facts are sampled in the sampling worker or in idle slices instead of one 60 ms task, except cards whose live frames draw on the main thread, which draw and sample in one slice so a live frame can't land in between (#794).
