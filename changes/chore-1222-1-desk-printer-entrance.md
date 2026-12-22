visitor: none
engineering: A card that enters on the main thread keeps its last whole frame through the reveal and masks a copy (`liveCpu`, `revealInto`), so each reveal frame samples only its dirty cells or nothing; DESK's printer no longer re-runs the whole sampler five times as /desk/ loads (#794).
