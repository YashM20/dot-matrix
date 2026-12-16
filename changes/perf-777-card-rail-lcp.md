visitor: Card pages show their Try line right away on phones, with the rest of the first screen's text.
engineering: The static rail carries the TRY line, drops tags that have expired, the page holds its first draw until the copy is on screen (Element Timing), and `card-rail.ts` fails when a card's largest first-screen text is missing from its copy (#777).
