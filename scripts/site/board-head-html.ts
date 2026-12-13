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
 *   src/components/dotNameLines.ts, as container queries) and the subtitle as text, so the browser wraps it.
 * - React never touches it: the board removes it in the commit that draws its blurb, App when the place is not a
 *   board, and CSS hides it the same frame as a backstop.
 *
 * It shares the rail's `aria-hidden` copy rules and its block-display face (`railFont`, so the blurb never paints in
 * the fallback face first). `scripts/verify/board-head.ts` checks the words and that the mirrored rules still match.
 */
import { boardIds, boardManifest } from '../../src/widgets/manifest'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { textSize } from '../../src/engine/layout'
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { RAIL_FONT, SHORT_TOUCH } from './rail-html'
import { esc } from './seo-html'

/** The overlay's class; its parts are `${HEAD}-<part>`. */
export const HEAD = 'dot-board'
/** The board name's dot pitch (`<DotName>`'s default in BoardTitle, src/components/DotName.tsx). */
export const BOARD_PITCH = 3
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
  `.${H}-board{container:${H}-board/inline-size;margin-top:var(--gap-group)}`,
  // .board-title: the dot name's box and the subtitle in a flex wrap; .board-title-sub
  `.${H}-title{display:flex;flex-wrap:wrap;align-items:flex-end;gap:var(--space-2) var(--space-4);margin:0;color:var(--mute);font:500 var(--fs-label-12)/1 var(--mono);letter-spacing:var(--track-caps)}`,
  `.${H}-name{display:block;flex:none;max-width:100%}`,
  `.${H}-sub{padding-bottom:var(--space-1)}`,
  `.${H}-blurb{min-height:1.5em;max-width:var(--measure);margin:var(--space-2) 0 0;color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--rail-sans);text-wrap:pretty}`,
  // the visitor closed the intro (the boot's data-intro): App draws no intro, so the picker has no step above it
  `[data-intro=off] .${H}-intro{display:none}[data-intro=off] .${H}-picker{margin-top:0}`,
  '}',
  // below 360 px the intro steps out and the view's top step is a group step (phone.css)
  `@media (max-width:359px){.${H}-intro{display:none}.${H}-view{padding-top:calc(var(--app-top) + var(--gap-group))}.${H}-intro + .${H}-picker{margin-top:0}}`,
  // .shell on a short touch screen (src/site/mobile/touch.css): its sides clear the notch
  `${SHORT_TOUCH}{.${H}{padding-inline:max(var(--frame-pad), env(safe-area-inset-left)) max(var(--frame-pad), env(safe-area-inset-right))}}`,
  // gone the frame the page draws its blurb, a failed board, or another place (the board and App remove it too)
  `body:has(#root :is(.board-blurb,.board-view .load-failed,.browse,.shell--widget,.shell:not([data-view=EXPLORE]))) .${H}{display:none}`,
].join('')

/** The dot name's box at each width band of the board: DotName's wrap, its columns and its rows, as container queries. */
export function boardNameRules(name: string): string {
  const upper = name.toUpperCase()
  const box = (w: number) => {
    const lines = nameLines(upper, w, BOARD_PITCH), cols = Math.max(...lines.map(l => Math.ceil(textSize(l)[0]))) + 1
    return `width:${cols * BOARD_PITCH}px;height:${nameHeight(lines.length, BOARD_PITCH)}px`
  }
  const rules = [`.${H}-name{${box(1)}}`]
  for (let w = 2; w <= 800; w++) if (box(w) !== box(w - 1)) rules.push(`@container ${H}-board (min-width:${w}px){.${H}-name{${box(w)}}}`)
  return rules.join('')
}

export interface BoardHead { head: string; body: string }

/** One board page's overlay: `head` (its name rules) and `body` (the markup, after the root). Undefined for an unknown id. */
export function boardHeadHtml(id: string): BoardHead | undefined {
  const b = boardManifest.find(x => x.id === id), blurb = boardBlurbs[id as keyof typeof boardBlurbs]
  if (!b || !blurb) return undefined
  const [name, sub] = splitTitle(b.title)
  const body = `<div class="${H}" aria-hidden="true"><div class="${H}-view"><div class="${H}-intro"></div><div class="${H}-picker"></div>`
    + `<div class="${H}-board"><p class="${H}-title"><span class="${H}-name"></span>${sub ? `<span class="${H}-sub">${esc(sub)}</span>` : ''}</p>`
    + `<p class="${H}-blurb">${esc(blurb)}</p></div></div></div>`
  return { head: `<style>${boardNameRules(name)}</style>`, body }
}

/** Every board with a static head. */
export const boardHeads = () => boardIds.flatMap(id => { const h = boardHeadHtml(id); return h ? [[id, h] as const] : [] })
