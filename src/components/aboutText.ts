/**
 * ABOUT's first words: its title, its jump row and its lede. One source for the view (./About.tsx), the page's
 * crawlable block (scripts/site/seo-html.ts) and its static head (scripts/site/board-head-html.ts, #780), so the copy
 * a phone paints first is the text the view then draws. Pure, no React.
 */
export const ABOUT_TITLE = 'ABOUT: MATRIX'

/** The in-page links under the title: the part's id and its label. */
export const ABOUT_JUMP: readonly (readonly [id: string, label: string])[] = [
  ['credits', 'CREDITS'], ['shortcuts', 'SHORTCUTS'], ['changelog', 'CHANGELOG'], ['coming-up', 'COMING UP'],
]

/** What this is; `make`: the MAKE flag is on, so the lede names it. */
export const aboutLede = (make: boolean) => 'MATRIX runs on Dot/480, an interface engine where everything you see is dots. Every card is a field, a function that says how bright each point is; a sampler reads it onto a quantized grid of dots, and a renderer (SVG, Canvas or WebGL) draws them, live. '
  + (make ? 'EXPLORE has the boards; MAKE lets you tune a preset, compose a card from layers, write a field program or paint dots by hand.' : 'EXPLORE has the boards.')
