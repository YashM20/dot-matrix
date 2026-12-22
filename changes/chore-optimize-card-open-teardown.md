visitor: Opening a card from ALL or a category page does a little less work in the tap.
engineering: The cards' entrance delays share one timer (src/components/enterTimer.ts): cards due together share one timeout, and a card that unmounts clears none, so a grid torn down by a card open no longer calls clearTimeout once per card (#794).
