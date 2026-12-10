/**
 * The card page's static rail (#617): on a phone a card page's largest text (the blurb, or the concept credit on the
 * cards that rebuild Henry Li's sheets) waited for the card page's chunk chain, so LCP landed about 3 s after FCP.
 * `scripts/site/seo.ts` puts this copy of the top of the page into every built card page, after the root, so the
 * browser paints that text from the HTML with first-load CSS (the tokens, `.fig-cap`) and the rules below:
 *
 * - it sits where the page will put the same text: phones only (`max-width: 760px`, the page's one-column layout), an
 *   absolute overlay that mirrors the page's boxes (src/components/widget/WidgetPage.css, src/site/app/chrome.css:
 *   the shell's padding, the pinned pills' room, the square card, the caption, the rail's eyebrow, name and blurb);
 * - the dot name's height comes from DotName's own wrap (src/components/dotNameLines.ts) as container queries;
 * - React never touches it (`createRoot` clears only the root): the card page removes it in the commit that draws its
 *   rail (or its missing and failed states), App when the visitor leaves for another view, and CSS hides it the same
 *   frame as a backstop. While it shows, the loading page's square placeholder is hidden under its card frame.
 *
 * It is `aria-hidden` (the crawlable block in the root carries the same words) and its links are plain spans.
 * Change a rule the rail mirrors and this file changes with it: `scripts/verify/card-rail.ts` checks the words and
 * that the mirrored rules still match the page's CSS.
 */
import { boardLabel } from '../../src/widgets/manifest'
import { conceptCredit, hasConcept } from '../../src/widgets/blurbs'
import { cardTag, TAG_TEXT } from '../../src/widgets/fresh'
import { creditsOf, type WidgetPreset } from '../../src/widgets/types'
import { widgetTitle } from '../../src/site/meta'
import { dot480 } from '../../src/engine/theme/tokens'
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { esc, type WidgetRow } from './seo-html'

/** The overlay's class; its parts are `${RAIL}-<part>`. */
export const RAIL = 'dot-rail'
/** The name's dot pitch on the card page (`<DotName pitch={4}>` in WidgetPage.tsx). */
export const NAME_PITCH = 4
const R = RAIL
/** A link's look, on a span (the overlay is aria-hidden, so it holds nothing focusable). */
const link = (color: string) => `color:var(${color});text-decoration:underline dotted var(--line-hover);text-decoration-thickness:1px;text-underline-offset:3px`

/** The shared rules, once per card page head. */
export const RAIL_CSS = [
  `.${R}{display:none}`,
  '@media (max-width:760px){',
  // .shell on a phone: no top padding, the frame's side padding
  `.${R}{display:block;position:absolute;top:0;left:0;right:0;padding:0 var(--frame-pad);pointer-events:none}`,
  // .wp (the pinned pills' room) and .wp-main (one column, a group step between the stage and the rail)
  `.${R}-wp{display:grid;grid-template-columns:minmax(0,1fr);row-gap:var(--gap-group);padding-top:calc(2 * var(--gap-group) + var(--pillbar-h) + env(safe-area-inset-top))}`,
  `.${R}-stage{display:grid;place-items:center;min-width:0}`,
  `.${R}-fig{width:min(100%,var(--wp-max));margin:0}`,
  // .dot-card: a square frame on the page's surface (the card draws into it)
  `.${R}-card{aspect-ratio:1;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);box-shadow:var(--card-edge)}`,
  `.${R}-rail{container:${R}-rail/inline-size;min-width:0;padding:var(--space-1);color:var(--label);font:500 var(--fs-label-12)/var(--lh-loose) var(--mono);text-align:left}`,
  `.${R}-eyebrow{margin:0 0 var(--space-2);color:var(--mute);font:500 var(--fs-label-12) var(--mono);letter-spacing:var(--track-wide)}`,
  `.${R}-eyebrow .${R}-tag{margin-left:var(--space-2)}`,
  `.${R}-name{margin:0 0 var(--space-3)}`,
  `.${R}-blurb{margin:0 0 var(--space-4);color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--sans);letter-spacing:0}`,
  `.${R}-credit{margin:calc(-1 * var(--space-2)) 0 var(--space-4);color:var(--label);font:400 var(--fs-label-12)/var(--lh-body) var(--sans)}`,
  `.${R}-credit .${R}-a{${link('--value')}}`,
  `.${R}-concept{max-width:var(--measure);margin:calc(-1 * var(--space-2)) 0 var(--space-4);color:var(--mute);font:400 var(--fs-label-12)/var(--lh-body) var(--sans)}`,
  `.${R}-concept .${R}-a{${link('--label')}}`,
  // the loading page's placeholder square sits a step lower than the card: the overlay's frame stands in for it
  `body:has(>.${R}) #root .wp-loading{visibility:hidden}`,
  '}',
  // gone the frame the page draws its rail, its missing or failed state, or another view (App and the page remove it too)
  `body:has(#root :is(.wp-rail,.wp--missing,.view-loading:not([aria-busy]),.shell:not(.shell--widget))) .${R}{display:none}`,
].join('')

/** The name's height rules: one line count per width band of the rail, as DotName wraps it there. */
export function nameRules(name: string): string {
  const upper = widgetTitle(name).toUpperCase(), at = (w: number) => nameLines(upper, w, NAME_PITCH).length
  const rules = [`.${R}-name{height:${nameHeight(at(1), NAME_PITCH)}px}`]
  for (let w = 2; w <= 800; w++) if (at(w) !== at(w - 1)) rules.push(`@container ${R}-rail (min-width:${w}px){.${R}-name{height:${nameHeight(at(w), NAME_PITCH)}px}}`)
  return rules.join('')
}

/** The concept credit's words as ConceptCredit.tsx sets them on a card page (links as spans). */
export function conceptHtml(): string {
  const c = conceptCredit, a = (s: string) => `<span class="${R}-a">${esc(s)}</span>`
  return `This card rebuilds the ESP-Mosaico concept screens by ${a(c.by)} (${esc(c.handle)}), posted on X on 20 Aug 2026: ${a('first post')}, ${a('second post')}.`
}

export interface Rail { head: string; body: string }

/**
 * One card page's overlay: `head` (its name rules) and `body` (the markup, after the root). `items` is the card's board
 * as the page walks it (deduplicated), for the eyebrow's number. A card with a text field (`typing`) stops after the
 * blurb: the field's height is the page's, and what follows it would land in the wrong place.
 */
export function railHtml(w: WidgetRow, preset: WidgetPreset, items: readonly { id: string }[]): Rail {
  const i = items.findIndex(p => p.id === preset.id), num = String(i + 1).padStart(2, '0'), tag = cardTag(preset.id)
  const pitch = (preset.grid.pitch ?? dot480.gridPx) * 2, max = preset.grid.cols * pitch + 32
  const grid = w.grid ?? { cols: preset.grid.cols, rows: preset.grid.rows, pitch: preset.grid.pitch ?? dot480.gridPx }
  const cap = `<b>FIG ${num}</b>${esc(w.slug)} · ${grid.cols} × ${grid.rows} dots · ${grid.pitch} px · ${esc((w.renderer ?? '').toUpperCase())}`
  const credits = preset.typing ? '' : creditsOf(preset).map(c => `<p class="${R}-credit">by ${esc(c.by.join(', '))} · <span class="${R}-a">${esc(c.title)}</span>${c.note ? ` · ${esc(c.note)}` : ''}</p>`).join('')
  const concept = !preset.typing && hasConcept(w.board, preset) ? `<p class="${R}-concept">${conceptHtml()}</p>` : ''
  // the eyebrow's tag is the word a step after the number, as a cold card page draws it (its dot is in CardRow.css, which a board brings)
  const eyebrow = `${esc(boardLabel(w.board))} · ${num}${tag ? `<span class="${R}-tag">${TAG_TEXT[tag]}</span>` : ''}`
  const body = `<div class="${R}" aria-hidden="true"><div class="${R}-wp"><div class="${R}-stage"><figure class="${R}-fig" style="--wp-max:${max}px">`
    + `<div class="${R}-card"></div><figcaption class="fig-cap">${cap}</figcaption></figure></div>`
    + `<div class="${R}-rail"><p class="${R}-eyebrow">${eyebrow}</p><div class="${R}-name"></div><p class="${R}-blurb">${esc(w.blurb)}</p>${credits}${concept}</div></div></div>`
  return { head: `<style>${nameRules(preset.name)}</style>`, body }
}
