visitor: Opening a card from ALL or a category page is quicker.
engineering: A card opened from ALL or a category page leaves that page mounted behind it, hidden, and it unmounts in two idle tasks after the card page's first frame (src/components/browse/kept.ts), and the cards' entrance delays share one timer (src/components/enterTimer.ts), so the tap no longer tears the grid down (#794).
