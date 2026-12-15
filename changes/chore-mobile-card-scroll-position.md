visitor: none
engineering: The nav probe checks that a card page opened far down ALL, a board or a category opens at the top with the card on screen, and that Back to the board keeps its scroll (#767). It never reproduced on main: the opens from ALL and categories call toTop(), and a board card's OPEN gets a hold at 0 from its new history entry.
