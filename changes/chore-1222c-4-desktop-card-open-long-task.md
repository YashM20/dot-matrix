visitor: A card's OPEN on a board opens its page right away, even in the first seconds after the board loads.
engineering: A card's own OPEN goes to App's first-load opener (src/site/app/cardOpen.ts) instead of waiting in the card action queue until the command layer loads, which made desktop pond opens take 2 to 3 s at 4x CPU (#794, #891).
