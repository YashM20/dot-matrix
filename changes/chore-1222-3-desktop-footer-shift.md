visitor: On a computer, a card's page no longer moves its footer up into view a moment after it opens.
engineering: The card page's desktop frame (shell height, footer, loading placeholder) moved from the card chunk's CSS to first-load CSS, so the footer paints in place while the chunk loads; scripts/verify/card-frame.ts checks the cascade (#794).
