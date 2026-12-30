visitor: On a board, cards that are ready draw while a slower card next to them is still warming up, so fewer cards sit blank on a slow phone.
engineering: The first-draw queue lets a card that warms up give its turn back while it warms and ask again in its old place; warm-ups still start one at a time, at most WARM_MS apart (#929).
