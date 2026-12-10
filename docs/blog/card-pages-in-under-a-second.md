# Card pages in under a second

<!-- VISUAL: kind=diagram · what=lcp-by-pr · notice=three pull requests moved the bar by half a second or less, and one of them made it worse; the red bar at the bottom is the one that brought it down to 0.91 s -->

Most visitors who find this site through search land on a card page, like `/widget/pond-koi/`. When the work started, card pages were 278 of the 334 URLs in the sitemap. On a phone, Lighthouse put the largest contentful paint (LCP) of pond-koi's page at 4.91 s. Google calls anything under 2.5 s good, and 2.5 to 4 s needs improvement.

Four pull requests later the same page measures 0.91 s, and so do the timer and weather pages. The first two each took off about half a second. The third cut real work and moved nothing. The fourth put the text in the HTML. This post goes through all four, what Lighthouse's mobile LCP counts, and a race with a web font we found on the way. The numbers come from Lighthouse runs on CI and from the issue that tracked the work ([#617](https://github.com/YashM20/dot-matrix/issues/617)).

## What the largest paint is

<!-- VISUAL: kind=card · what=pond-koi · notice=the pond is a canvas of dots, so it can't be the largest paint; on a phone the line of text under it is -->

LCP is the time until the biggest image or block of text on the first screen has painted. A card is a canvas or an SVG of dots, and Lighthouse doesn't count either as a candidate. So on a phone, where the card sits on top and the text runs under it, the largest paint is a paragraph in the rail below the card.

On pond-koi it's the blurb: "Six koi in a pond of glyph tiles: tap to feed them, hold still to lure them." On the timer and weather pages it's the concept credit, the line that says the card rebuilds Henry Li's ESP-Mosaico screens.

That text came from React. The page's HTML loaded the app's entry script, the entry loaded the card page's chunk, the card page loaded the card's board, and then React drew the rail. The text could only paint at the end of that chain.

## What Lighthouse simulates

Lighthouse's mobile run loads the page once on the CI machine, which is fast. It records every request and every main-thread task. Then it works out which of them the LCP paint depended on, and replays those on a model phone. In our reports the model has a 150 ms round trip, a link of about 1.6 Mbit/s and a CPU 4 times slower than the runner.

So the number in the report is a prediction, and it can be far from what happened on the runner. In one pond-koi run the blurb painted 647 ms after the page started loading. Lighthouse reported an LCP of 3.97 s, because that paint sat at the end of the script chain, and every link in the chain costs round trips and bytes on the model's slow link. In the next run the same words painted at 191 ms from a copy in the HTML, and Lighthouse reported 0.91 s, the same as its first paint.

That difference decides what helps. Anything that shortens the chain helps a lot. Work on the main thread counts only when it sits on the chain.

## Two fixes that helped a little

**Preload hints ([#574](https://github.com/YashM20/dot-matrix/pull/574)).** Each built card page now names the card page's chunk and its board's chunk as `<link rel="modulepreload">`. The browser starts fetching them with the entry script, one round trip earlier. On a pond page that's 31 files and 105.77 kB gz in the first burst. The page always loaded those files, only later. Pond-koi went from 4.91 s to 4.43 s. The timer page stayed about where it was (3.93 s, then 4.00 s).

**Hold the idle work ([#621](https://github.com/YashM20/dot-matrix/pull/621)).** A cold card page went idle while its own chunks were still loading. The site uses idle time to fetch the command palette, the shell, the theme picker and the footer's live band. On the timer page that was about 30 requests and 85 kB between the first paint at 0.98 s and the largest paint at 1.51 s, as measured on the runner. A small gate now holds that idle work until the card page has drawn. The concept credit's words also lived in a lazy chunk that the page asked for only after the card mounted. In the timer report it was the last script before LCP: requested at 1457 ms, with LCP at 1506 ms. The card page now imports those words directly, so the preload hints fetch them with the board.

The timer page went from 4.12 s to 3.62 s and pond-koi from 4.28 s to 3.79 s. First paint didn't move from about 0.91 s, so close to 3 s still sat between the first paint and the largest one.

## Less CPU work moved nothing

<!-- VISUAL: kind=card · what=timer · notice=the timer page's largest paint is the credit line under this card, and on a phone it waited for the same chain of scripts as pond-koi's -->

The next suspect was a second draw. Before the rail painted, the card page drew the card's first frame once more and sampled it, only to count the lit dots for the facts table. In the pond-koi trace that took about 85 ms. On a CPU 4 times slower, that looked like a third of a second.

The build already counts those dots for every card. So [#631](https://github.com/YashM20/dot-matrix/pull/631) wrote the counts into each built card page and let the page read them in place of the second draw. Some cards draw different facts at different times of day: 31 of the 280 cards came out different at a second pinned time, pond-koi among them. Those pages painted the build's counts first and sampled the card again right after the paint.

It worked on the runner. The time between the first byte of the page and the blurb's paint, which Lighthouse calls render delay, dropped by about 30 ms, from 650 to 621 ms. Lighthouse's LCP didn't drop with it. In the same batch as main, the timer page went from 3.60 s to 3.92 s and pond-koi from 3.85 s to 3.94 s.

First paint was still about 0.9 s and LCP about 3.8 s. The gap was the script chain the rail text waited for, and a shorter task on the main thread doesn't shorten a chain of downloads. We closed the pull request without merging it.

## The text in the HTML

<!-- VISUAL: kind=card · what=weather · notice=the weather page's credit line comes in the HTML now, so on a phone it paints with the page's first paint, before this card has loaded -->

[#635](https://github.com/YashM20/dot-matrix/pull/635) gives every built card page a static copy of the top of its page, right after the React root. It has the card's square frame, the caption, the eyebrow, room for the dot name, the blurb, the credit lines and the concept credit. It only shows at 760 px wide and below, where the page is one column.

The copy is an overlay that sits exactly where the page will draw the same text. It uses the CSS the page already loads first and about 1.9 kB of inline rules. React leaves it alone because it sits outside the root. The card page removes it in the same commit that draws its own rail, so the words never show twice and nothing moves. The dot name's height comes from the same wrap code the name itself uses, so the lines below it start in the right place. The copy is hidden from screen readers and holds nothing you can tab to, because the page's own text is still there for both.

Now the largest paint depends on the HTML, the CSS and the font. Nothing else. Lighthouse, mobile, 5 runs a page after the merge:

| Page | Before (main) | After, median | After, every run |
|---|---:|---:|---|
| `/widget/timer/` | 3.62 s | 0.91 s | 3.40, 0.91, 0.91, 0.91, 0.91 |
| `/widget/pond-koi/` | 3.79 s | 0.91 s | 3.63, 0.91, 0.91, 0.91, 0.91 |
| `/widget/weather/` | not run | 0.91 s | 0.91 in all 5 |

Layout shift (CLS) was 0 in every run. In all 15 runs the largest paint was the copy's blurb or concept credit.

## The font race

The first push of #635 had a run that didn't fit. Pond-koi came in at 3.97 s in its first run and 0.91 s in the other two. The trace showed a race with the web font.

The rail's text is set in Oxanium, which the page loads with `font-display: swap`. Swap means the browser paints text in a fallback face first and swaps in Oxanium when the file arrives. In the slow run the first paint came at 210 ms and the font at 288 ms. So the copy's blurb painted in the fallback face, a box of 12,654 px², and that became the LCP candidate. At 293 ms the text reflowed in Oxanium: the blurb's line moved 1 px down and the credit lines 18 px up, for a CLS of 0.003. Then at 647 ms the page's own blurb painted in Oxanium at 12,880 px². That box was larger, so it replaced the copy as the LCP, and the LCP was back behind the script chain at 3.97 s.

In the two fast runs the font arrived about 130 ms in, before the first paint. The copy painted in Oxanium at 12,880 px² from the start, and the page's blurb, the same size, didn't replace it.

The fix gives the copy its own name for the same font, `Oxanium Rail`. It points at the same hashed files and the same character ranges as the page's face, with `font-display: block`. Block means those words stay invisible until the file arrives, so they paint in Oxanium or not at all. Card pages also preload the Latin file, so the copy and the page share one request. The eyebrow and the caption use the system's mono font, so they still paint with the first paint. A check in CI (`card-rail`) makes sure the copy's face keeps pointing at the page's own files with block display.

## The numbers

Pond-koi on a phone, Lighthouse's simulated LCP. Each before and after comes from one batch of runs, so the befores differ from row to row.

| Change | Before | After |
|---|---:|---:|
| #574 preload hints | 4.91 s | 4.43 s |
| #621 idle gate, credit words in the first paint | 4.28 s | 3.79 s |
| #631 card facts from the build (closed) | 3.85 s | 3.94 s |
| #635 rail text in the HTML | 3.79 s | 0.91 s |

## What's left

Two of the ten runs after #635 were still slow: the timer page's first run at 3.40 s and pond-koi's at 3.63 s. The other eight came in at 0.91 s. Both slow ones were the first run of their page, and the cause was our CI test server. It compressed each file with brotli the first time a browser asked for it, which takes about a second on a 200 kB chunk. So the first run waited 0.9 s for the shared chunks, and every run after got them from the server's cache. Vercel serves its files already compressed, so visitors never paid that. [#645](https://github.com/YashM20/dot-matrix/pull/645) compresses every file before the first Lighthouse run.

The copy only shows at 760 px and below, so a phone in landscape wider than that still waits for the script chain. Desktop never used the copy. Its LCP was already under a second (0.72 s on the timer page and 0.83 s on pond-koi after #621).

The second draw from #631 is still there too. It no longer holds up the text, but it still blocks the main thread after the first paint. Pond-koi's total blocking time is 600 to 800 ms, and that draw is a large share of it. [#651](https://github.com/YashM20/dot-matrix/issues/651) brings #631's idea back to cut that.
