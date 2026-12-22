visitor: none
engineering: A card page's first live frame can come from the sample worker behind the new `workerfirst` release flag, off by default: the worker starts as the page opens, loads and samples the card once, and the card's first frame is its reply (#794).
