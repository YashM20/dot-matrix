visitor: COMPONENTS has three new parts: a range slider with two thumbs, a select menu that opens a list of units, and a date picker with a month grid.
engineering: ui-range, ui-select and ui-date in components-pickers.ts. A control's drag `map` now gets the card's data at press as a fourth argument, so the range pins stop at each other and the select's list answers only while it is open (#652).
