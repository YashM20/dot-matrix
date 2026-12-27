/**
 * The board page's static head (#644), the card page's static rail (./rail-html.ts, #617) applied to `/<board>/`: on a
 * phone a board page's largest text is its blurb, and it waited for the board's chunk, its blurbs chunk and the first
 * commit of every card, so LCP landed about 3 s after FCP (Lighthouse on main: /mosaic/, /henry/, /components/ at
 * 3.75 to 3.8 s, FCP 0.91 s). `scripts/site/seo.ts` puts this copy into every built board page, after the root, so the
 * browser paints the blurb from the HTML with first-load CSS and the rules below.
 *
 * - It sits where the page will put the same text: phones only (`max-width: 760px`), an absolute overlay that mirrors
 *   the boxes above the blurb (src/site/mobile/phone.css, src/site/app/explore.css): the top bar (`--app-top`), the
 *   view's top step, the intro line (one line on a phone; gone below 360 px, and gone when the visitor closed it: the
 *   theme boot sets `data-intro="off"` from the same store, src/site/theme/boot.ts), the picker's two 44 px strips,
 *   the board's group step, then the title row and the blurb.
 * - The title row is a flex wrap like `.board-title`: the dot name's box (its width and height from DotName's own wrap,
 *   src/components/dotNameLines.ts, as container queries) holding the name's built SVG at each wrap a phone reaches
 *   (./static-name.ts), and the subtitle as text, so the browser wraps it.
 * - React never touches it: the page removes it in the commit that draws its words, App when the place is not the one
 *   the copy names in `data-at` (src/site/static-head.ts), and CSS hides it the same frame as a backstop. A cold page
 *   waits for the copy's first paint before it draws (src/components/headHold.ts).
 *
 * `/`, the category pages and ABOUT carry one too (#780), with the same parts: ALL has one picker strip and its line; a
 * category page has its line, then its first board's heading and line; ABOUT has no intro or picker, and paints its jump
 * row and its lede. A board of one card (WORLD TREE, OPTICS) shows its intro under the card inside a phone's first
 * screen, a larger block than the blurb, so its copy holds the card's place and paints the intro too.
 *
 * It shares the rail's `aria-hidden` copy rules and its block-display face (`railFont`, so the blurb never paints in
 * the fallback face first). `scripts/verify/board-head.ts` and `front-heads.ts` check the words and that the mirrored
 * rules still match; `scripts/site/seo-check.ts` that every built page that needs a copy has one.
 */
import { boardIds, boardLabel, boardManifest } from '../../src/widgets/manifest'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { boardIntros } from '../../src/widgets/intros'
import { categories } from '../../src/widgets/categories'
import { catalog } from '../../src/widgets/catalog'
import { ABOUT_JUMP, ABOUT_TITLE, aboutLede } from '../../src/components/aboutText'
import { ALL_LINE, ALL_TITLE, boardRows, cardCount, categoryTitle } from '../../src/components/browse/data'
import { flag } from '../../src/site/flags'
import { textSize } from '../../src/engine/layout'
import { nameHeight } from '../../src/components/dotNameLines'
import { nameSvgCss, staticName, type StaticName } from './static-name'
import { RAIL_FONT, SHORT_TOUCH } from './rail-html'
import { esc } from './seo-html'

/** The overlay's class; its parts are `${HEAD}-<part>`. */
export const HEAD = 'dot-board'
/** The board name's dot pitch (`<DotName>`'s default in BoardTitle, src/components/DotName.tsx). */
export const BOARD_PITCH = 3
/** `--card-min` and `--spacing-cardGap` (src/tokens.css) in px, for a container query, which takes no variable. */
export const CARD_MIN = 240, CARD_GAP = 16
const H = HEAD

/** A board title is `NAME: what it is` (`splitTitle` in DotName.tsx). */
export const splitTitle = (title: string): [string, string] => { const i = title.indexOf(': '); return i < 0 ? [title, ''] : [title.slice(0, i), title.slice(i + 2)] }

/** The shared rules, once per board page head. */
export const BOARD_HEAD_CSS = [
  // the sans text's face: the rail's block-display copy of the page's Oxanium (an unknown family falls through to the page's)
  `.${H}{display:none;--rail-sans:'${RAIL_FONT}',var(--sans)}`,
  '@media (max-width:760px){',
  // .shell on a phone: no top padding, the frame's side padding
  `.${H}{display:block;position:absolute;top:0;left:0;right:0;padding:0 var(--frame-pad);pointer-events:none}`,
  // the sticky top bar (min-height --app-top), then .boards-view's top step
  `.${H}-view{padding-top:calc(var(--app-top) + var(--gap-action))}`,
  // .intro-line on a phone: one line of the label size at the body's leading (its link and × overhang it)
  `.${H}-intro{height:calc(var(--fs-label-12) * var(--lh-body))}`,
  `.${H}-intro + .${H}-picker{margin-top:var(--gap-group)}`,
  // the picker: the group strip and the board strip, each a row of 44 px targets
  `.${H}-picker{height:calc(2 * var(--tap))}`,
  // ALL shows the category strip alone
  `.${H}-picker--one{height:var(--tap)}`,
  `.${H}-board{container:${H}-board/inline-size;margin-top:var(--gap-group)}`,
  // .board-title: the dot name's box and the subtitle in a flex wrap; .board-title-sub
  `.${H}-title{display:flex;flex-wrap:wrap;align-items:flex-end;gap:var(--space-2) var(--space-4);margin:0;color:var(--mute);font:500 var(--fs-label-12)/1 var(--mono);letter-spacing:var(--track-caps)}`,
  `.${H}-name{display:block;flex:none;max-width:100%}`,
  nameSvgCss(H),
  `.${H}-sub{padding-bottom:var(--space-1)}`,
  `.${H}-blurb{min-height:1.5em;max-width:var(--measure);margin:var(--space-2) 0 0;color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--rail-sans);text-wrap:pretty}`,
  // a category page's first board (src/components/browse/Category.css): .category-sub, .category-head, .category-blurb
  `.${H}-first{margin-top:var(--gap-action)}`,
  `.${H}-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2) var(--space-4);margin:0;color:var(--mute);font:500 var(--fs-label-12) var(--mono);letter-spacing:var(--track-caps)}`,
  `.${H}-link{display:inline-flex;align-items:center;min-height:var(--tap-min);color:var(--value);font-weight:600;text-decoration:none}.${H}-link .glyph-mark{margin-inline-start:.35em}`,
  `.${H}-line{display:-webkit-box;max-width:var(--measure);margin:var(--space-1) 0 0;overflow:hidden;color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--rail-sans);text-wrap:pretty;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2}`,
  // a board's one card and its row (grid.css, src/components/CardRow.css), empty, then its intro (.board-intro)
  `.${H}-card{width:100%;max-width:var(--card-max);margin:var(--gap-group) auto 0;aspect-ratio:1}`,
  // two columns (src/components/Board.css: from two --card-min and a gap, 496 px; at COMPACT on any phone): one column's width
  `@container ${H}-board (width >= ${2 * CARD_MIN + CARD_GAP}px){.${H}-card{width:calc((100% - var(--spacing-cardGap)) / 2)}}`,
  `[data-cards="s"] .${H}-card{width:calc((100% - var(--spacing-cardGap)) / 2)}`,
  `.${H}-row{height:16px;margin-top:var(--space-1)}`,
  `.${H}-intro-text{max-width:var(--measure);margin:var(--gap-action) 0 0;color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--rail-sans);text-wrap:pretty}`,
  // ABOUT (src/site/app/views.css: .about-view's top step; src/components/About.css: .about-jump, .about-lede)
  `.${H}-about{container:${H}-board/inline-size;padding-top:calc(var(--app-top) + var(--gap-action))}`,
  `.${H}-jump{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-5);margin:var(--gap-group) 0 0;font:500 var(--fs-label-12) var(--mono);letter-spacing:var(--track-wide)}`,
  `.${H}-jump span{display:inline-flex;align-items:center;min-height:24px;color:var(--label);text-decoration:none}`,
  `.${H}-lede{max-width:var(--measure);margin:var(--gap-group) 0 0;color:var(--label);font:400 var(--fs-lead-18)/var(--lh-loose) var(--rail-sans);text-wrap:pretty}`,
  // the visitor closed the intro (the boot's data-intro): App draws no intro, so the picker has no step above it
  `[data-intro=off] .${H}-intro{display:none}[data-intro=off] .${H}-picker{margin-top:0}`,
  '}',
  // touch: 44 px links (a board heading's overhangs its line), and a 28 px row under a card
  `@media (max-width:760px) and (pointer:coarse){.${H}-link,.${H}-jump span{min-height:var(--tap)}.${H}-link{margin-block:calc((var(--tap-min) - var(--tap)) / 2)}}`,
  `@media (max-width:760px) and (hover:none),(max-width:760px) and (pointer:coarse){.${H}-row{height:28px;margin-top:0}}`,
  // below 360 px the intro steps out and the view's top step is a group step (phone.css)
  `@media (max-width:359px){.${H}-intro{display:none}.${H}-view{padding-top:calc(var(--app-top) + var(--gap-group))}.${H}-intro + .${H}-picker{margin-top:0}}`,
  // and ALL's and a category page's title and line step out, so a category's first board follows the picker
  `@media (max-width:359px){.${H}--list :is(.${H}-title,.${H}-blurb){display:none}.${H}--list .${H}-first{margin-top:0}}`,
  // .shell on a short touch screen (src/site/mobile/touch.css): its sides clear the notch
  `${SHORT_TOUCH}{.${H}{padding-inline:max(var(--frame-pad), env(safe-area-inset-left)) max(var(--frame-pad), env(safe-area-inset-right))}}`,
  // gone the frame the page draws its words, a part that failed to load, or another place (the page and App remove it too)
  `body:has(#root :is(.board-blurb:not(:empty),.about-intro,.load-failed,.root-crash,.shell--widget,.shell[data-view=MAKE])) .${H}{display:none}`,
].join('')

/** The dot name's box at each width band of the board (DotName's wrap, its columns and its rows, as container queries) and its SVGs. */
export function boardName(name: string): StaticName {
  return staticName(H, `${H}-board`, name.toUpperCase(), BOARD_PITCH, 'title', lines =>
    `width:${(Math.max(...lines.map(l => Math.ceil(textSize(l)[0]))) + 1) * BOARD_PITCH}px;height:${nameHeight(lines.length, BOARD_PITCH)}px`)
}
/** The name's rules alone. */
export const boardNameRules = (name: string): string => boardName(name).css

export interface BoardHead { head: string; body: string }

/** A link's arrow as the page draws it (`NextIcon`, src/components/icons.tsx; scripts/verify/front-heads.ts compares the two). */
export const ARROW = '<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path></svg>'

/** One overlay: the place it copies (App's swap key, src/App.tsx `at`), its name's rules and its markup round its title row. */
const overlay = (at: string, title: string, inner: (row: string) => string, list = false): BoardHead => {
  const name = boardName(splitTitle(title)[0])
  return { head: `<style>${name.css}</style>`, body: `<div class="${H}${list ? ` ${H}--list` : ''}" data-at="${at}" aria-hidden="true">${inner(titleRow(title, name.svgs))}</div>` }
}
/** `mark`: the copy's main text, where the page reads that the copy is on screen (src/site/shown.ts). */
const p = (part: string, text: string, mark = part === 'blurb' || part === 'lede') => `<p class="${H}-${part}"${mark ? ` elementtiming="${H}"` : ''}>${esc(text)}</p>`
const titleRow = (title: string, svgs: string) => { const [, sub] = splitTitle(title); return `<p class="${H}-title"><span class="${H}-name">${svgs}</span>${sub ? `<span class="${H}-sub">${esc(sub)}</span>` : ''}</p>` }
/** EXPLORE's boxes round `inner`: the intro line, the picker's strips, then the board, ALL or the category. */
const explore = (inner: string, strips: 1 | 2 = 2) => `<div class="${H}-view"><div class="${H}-intro"></div><div class="${H}-picker${strips === 1 ? ` ${H}-picker--one` : ''}"></div><div class="${H}-board">${inner}</div></div>`

/** The boards of one card: their intro is inside a phone's first screen. */
export const oneCard = (id: string) => catalog.filter(r => r[2] === id).length === 1

/** One board page's overlay: `head` (its name rules) and `body` (the markup, after the root). Undefined for an unknown id. */
export function boardHeadHtml(id: string): BoardHead | undefined {
  const b = boardManifest.find(x => x.id === id), blurb = boardBlurbs[id as keyof typeof boardBlurbs]
  if (!b || !blurb) return undefined
  const intro = oneCard(id) ? `<div class="${H}-card"></div><div class="${H}-row"></div>${p('intro-text', boardIntros[b.id].text)}` : ''
  return overlay(`EXPLORE|${id}`, b.title, row => explore(row + p('blurb', blurb) + intro))
}

/** ALL's overlay, for `/` (#780). */
export const homeHeadHtml = (): BoardHead => overlay('EXPLORE|*', ALL_TITLE, row => explore(row + p('blurb', ALL_LINE), 1), true)

/** A category page's overlay (#780): its title and line, then its first board's heading and line. */
export function categoryHeadHtml(id: string): BoardHead {
  const c = categories.find(x => x.id === id)!, first = c.boards[0], title = categoryTitle(c)
  const head = `<p class="${H}-head"><span class="${H}-link">${esc(boardLabel(first))}<span class="glyph-mark">${ARROW}</span></span><span>${cardCount(boardRows(first).length)}</span></p>`
  return overlay(`EXPLORE|@${id}`, title, row => explore(`${row}${p('blurb', c.blurb)}<div class="${H}-first">${head}${p('line', boardBlurbs[first])}</div>`), true)
}

/** ABOUT's overlay (#780), with the `make` flag as the build has it. */
export const aboutHeadHtml = (): BoardHead => overlay('ABOUT|*', ABOUT_TITLE, row =>
  `<div class="${H}-about">${row}<div class="${H}-jump">${ABOUT_JUMP.map(([, label]) => `<span>${label}</span>`).join('')}</div>${p('lede', aboutLede(flag('make')))}</div>`)

/** Every built page with a static head, by its path: boards, then `/`, the categories and ABOUT. */
export const staticHeads = (): (readonly [path: string, head: BoardHead])[] => [
  ...boardIds.flatMap(id => { const h = boardHeadHtml(id); return h ? [[`/${id}/`, h] as const] : [] }),
  ['/', homeHeadHtml()], ...categories.map(c => [`/${c.id}/`, categoryHeadHtml(c.id)] as const), ['/about/', aboutHeadHtml()],
]
