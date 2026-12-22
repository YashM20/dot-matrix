/**
 * The card page's static rail (#617): on a phone a card page's largest text (the blurb, or the concept credit on the
 * cards that rebuild Henry Li's sheets) waited for the card page's chunk chain, so LCP landed about 3 s after FCP.
 * `scripts/site/seo.ts` puts this copy of the top of the page into every built card page, after the root, so the
 * browser paints that text from the HTML with first-load CSS (the tokens, `.fig-cap`) and the rules below:
 *
 * - it sits where the page will put the same text: phones only (`max-width: 760px`, the page's one-column layout), an
 *   absolute overlay that mirrors the page's boxes (src/components/widget/WidgetPage.css, src/site/app/chrome.css:
 *   the shell's padding, the pinned pills' room, the square card, the caption, the rail's eyebrow, name, blurb and the like row's place);
 * - under the credits it carries the TRY line (`src/widgets/try.ts`, #777), the first row of the facts table, with the
 *   toolbar's place and the chips above it: on a card with a short blurb that line is the first screen's largest text;
 * - its sentences are cut into the same text nodes as React's (`cut`): a browser rounds each node's box, and one node
 *   in place of three left the copy a pixel narrower than the page, whose own text then counted as a larger LCP (#777);
 * - the dot name's height comes from DotName's own wrap (src/components/dotNameLines.ts) as container queries, and its
 *   box holds the name's built SVG at each wrap a phone reaches (./static-name.ts);
 * - React never touches it (`createRoot` clears only the root): the card page removes it in the commit that draws its
 *   rail (or its missing and failed states), App when the visitor leaves for another view, and CSS hides it the same
 *   frame as a backstop. While it shows, the loading page's square placeholder is hidden under its card frame, and so is the footer, which
 *   stands a screen down, where a long copy ends. A cold load draws its card a commit before its rail (#794): from then
 *   the copy's frame and caption hide and the page's own card shows, with the copy's rail words still over the empty rail.
 *
 * It is `aria-hidden` (the crawlable block in the root carries the same words) and its links are plain spans.
 * Change a rule the rail mirrors and this file changes with it: `scripts/verify/card-rail.ts` checks the words,
 * that the mirrored rules still match the page's CSS, and that each card's largest first-screen text is in its copy.
 */
import { boardLabel } from '../../src/widgets/manifest'
import { conceptCredit, hasConcept } from '../../src/widgets/blurbs'
import { cardTag, tagSince, TAG_TEXT } from '../../src/widgets/fresh'
import { releases } from '../../src/changelog'
import { cardChips } from '../../src/widgets/meta'
import { tryLine } from '../../src/widgets/try'
import { creditsOf, type WidgetPreset } from '../../src/widgets/types'
import { widgetTitle } from '../../src/site/widget-meta'
import { dot480 } from '../../src/engine/theme/tokens'
import { nameHeight } from '../../src/components/dotNameLines'
import { nameSvgCss, staticName, type StaticName } from './static-name'
import { darkInset } from '../../src/site/theme/polarity'
import { THEME_TABLE } from '../../src/site/theme/table'
import { ACCENTS } from '../../src/site/theme/names'
import { flag } from '../../src/site/flags'
import { RAIL_CLASS, RAIL_FONT } from '../../src/components/widget/railHold'
import { esc, type WidgetRow } from './seo-html'

/** The overlay's class; its parts are `${RAIL}-<part>`. The card page holds its first draw on it (#764). */
export const RAIL = RAIL_CLASS
/** The name's dot pitch on the card page (`<DotName pitch={4}>` in WidgetPage.tsx). */
export const NAME_PITCH = 4
const R = RAIL
/** A link's look, on a span (the overlay is aria-hidden, so it holds nothing focusable). */
const link = (color: string) => `color:var(${color});text-decoration:underline dotted var(--line-hover);text-decoration-thickness:1px;text-underline-offset:3px`

/** The short landscape touch screen's condition, as src/site/mobile/touch.css writes it for the shell. */
export const SHORT_TOUCH = '@media (max-height: 500px) and (pointer: coarse)'

/** The shared rules, once per card page head. */
export const RAIL_CSS = [
  // the sans text's face: the page's own until railFont() names the block-display copy of it
  `.${R}{display:none;--rail-sans:var(--sans)}`,
  '@media (max-width:760px){',
  // .shell on a phone: no top padding, the frame's side padding
  `.${R}{display:block;position:absolute;top:0;left:0;right:0;padding:0 var(--frame-pad);pointer-events:none}`,
  // .wp (the pinned pills' room) and .wp-main (one column, a group step between the stage and the rail)
  `.${R}-wp{display:grid;grid-template-columns:minmax(0,1fr);row-gap:var(--gap-group);padding-top:calc(2 * var(--gap-group) + var(--pillbar-h) + env(safe-area-inset-top))}`,
  `.${R}-stage{display:grid;place-items:center;min-width:0}`,
  `.${R}-fig{width:min(100%,var(--wp-max));margin:0}`,
  // .wp-renderer: the caption's renderer slot, as wide as CANVAS (#651)
  `.${R}-renderer{display:inline-block;min-width:calc(6ch + 6 * var(--track-snug))}`,
  // .dot-card: a square frame on the page's surface, or a dark inset's (insetCss) (the card draws into it)
  `.${R}-card{aspect-ratio:1;border:1px solid var(--line);border-radius:var(--radius-card);background:var(--surface);box-shadow:var(--card-edge)}`,
  `.${R}-rail{container:${R}-rail/inline-size;min-width:0;padding:var(--space-1);color:var(--label);font:500 var(--fs-label-12)/var(--lh-loose) var(--mono);text-align:left}`,
  `.${R}-eyebrow{margin:0 0 var(--space-2);color:var(--mute);font:500 var(--fs-label-12) var(--mono);letter-spacing:var(--track-wide)}`,
  `.${R}-eyebrow .${R}-tag{margin-left:var(--space-2)}`,
  // .card-tag (src/components/CardTag.css): the dot and the word, as the page's eyebrow draws them
  `.${R}-tag{display:inline-flex;flex-shrink:0;align-items:center;gap:var(--space-1);color:var(--label);white-space:nowrap}`,
  `.${R}-tag::before{content:"";width:var(--space-1);height:var(--space-1);border-radius:50%;background:var(--dot-mid)}`,
  `.${R}-name{margin:0 0 var(--space-3)}`,
  nameSvgCss(R),
  `.${R}-blurb{margin:0 0 var(--space-4);color:var(--label);font:400 var(--fs-copy-14)/var(--lh-body) var(--rail-sans);letter-spacing:0}`,
  // .lk-slot: the like row's place, held while the likes flag is on (#758)
  `.${R}-like{min-height:36px;margin:0 0 var(--gap-group)}`,
  // .wp-type: a typing card's text field (`.field`, src/site/controls.css) and its step, the field's place held (#777)
  `.${R}-type{min-height:36px;margin:0 0 var(--space-4)}`,
  `@media (pointer: coarse){.${R}-like{min-height:var(--tap)}.${R}-type{min-height:var(--tap)}}`,
  `.${R}-credit{margin:calc(-1 * var(--space-2)) 0 var(--space-4);color:var(--label);font:400 var(--fs-label-12)/var(--lh-body) var(--rail-sans)}`,
  `.${R}-credit .${R}-a{${link('--value')}}`,
  `.${R}-concept{max-width:var(--measure);margin:calc(-1 * var(--space-2)) 0 var(--space-4);color:var(--mute);font:400 var(--fs-label-12)/var(--lh-body) var(--rail-sans);text-wrap:pretty}`,
  `.${R}-concept .${R}-a{${link('--label')}}`,
  // .wp-actions (its pills' height), .wp-chips and the facts table's first row, .wp-facts > div under the table's top line (#777)
  `.${R}-acts{height:var(--pillbar-h);margin:0 0 var(--space-4)}`,
  `.${R}-chips{display:flex;flex-wrap:wrap;gap:var(--space-2);margin:0 0 var(--gap-group)}`,
  `.${R}-chip{display:inline-flex;align-items:center;gap:var(--space-2);color:var(--mute);font:500 var(--fs-label-12) var(--mono);letter-spacing:var(--track-wide)}`,
  `.${R}-chip::before{content:'';width:var(--space-1);height:var(--space-1);border-radius:50%;background:var(--dot-mid)}`,
  `.${R}-chip + .${R}-chip{margin-left:var(--space-2)}`,
  `.${R}-try{margin:0;display:grid;grid-template-columns:84px minmax(0,1fr);gap:var(--space-3);padding:var(--space-2) 0;border-block:1px solid var(--line);border-image:var(--hair-x) 1}`,
  `.${R}-try dt{color:var(--mute);font-size:var(--fs-label-12);letter-spacing:var(--track-wide);text-transform:uppercase}`,
  `.${R}-try dd{margin:0;color:var(--value);overflow-wrap:anywhere}`,
  // the loading page's placeholder square sits a step lower than the card: the overlay's frame stands in for it. The footer
  // stands under the loading page's one screen, where a copy longer than that would run over it
  `body:has(>.${R}) #root :is(.wp-loading,.bottom){visibility:hidden}`,
  '}',
  // .shell on a short touch screen (src/site/mobile/touch.css): its sides clear the notch
  `${SHORT_TOUCH}{.${R}{padding-inline:max(var(--frame-pad), env(safe-area-inset-left)) max(var(--frame-pad), env(safe-area-inset-right))}}`,
  // a cold load draws the card before its rail (#794, src/components/widget/CardRail.tsx): from that commit the page's
  // own card and caption show where the copy's frame stood, and the copy keeps only the rail's words until the rail draws
  `body:has(#root .wp-stage) .${R}-stage{visibility:hidden}`,
  // gone the frame the page draws its rail, its missing or failed state, or another view (App and the page remove it too)
  `body:has(#root :is(.wp-rail,.wp--missing,.view-loading:not([aria-busy]),.shell:not(.shell--widget))) .${R}{display:none}`,
].join('')

/** The sans face's files (`@fontsource-variable/oxanium`, hashed into dist/assets) and their ranges, as its CSS declares them. */
export const OXANIUM = [
  ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'],
] as const
/** The copy's face: the same files as the page's Oxanium under its own name, `font-display: block` (the card page waits on it, #764). */
export { RAIL_FONT }

/**
 * The copy's sans text paints in the face or not at all (#617, Lighthouse on #635): the page's Oxanium is
 * `font-display: swap`, so when the file came after the first paint the copy's blurb painted in the fallback face, a
 * smaller box that set LCP, then reflowed (CLS 0.003), and the page's own blurb in Oxanium counted as a larger, later
 * LCP. Under its own block-display name the copy's sans words stay invisible until the file (preloaded, the same
 * request as the page's) is in, then paint at the page's size and lines. `files` maps a subset to its built file name.
 */
export function railFont(files: Partial<Record<(typeof OXANIUM)[number][0], string>>): string {
  const faces = OXANIUM.filter(([k]) => files[k]).map(([k, range]) =>
    `@font-face{font-family:'${RAIL_FONT}';font-style:normal;font-display:block;font-weight:200 800;src:url(/assets/${files[k]}) format('woff2-variations');unicode-range:${range}}`)
  return faces.length ? `${faces.join('')}.${R}{--rail-sans:'${RAIL_FONT}',var(--sans)}` : ''
}

/** The roles the card's frame reads (`.dot-card`: background, border, the top highlight `--card-edge` makes from `--tint`). */
export const FRAME_ROLES = ['surface', 'line', 'tint'] as const

/**
 * A dark inset's frame (#641): on a light page a photo, camera or `inset: 'dark'` card pins the dark scheme with the
 * page's accent (`data-scheme` and `data-accent` on the card, src/site/theme/polarity.ts), so its frame is dark. The copy
 * carries `data-scheme="dark"` (the default accent's dark roles, and tokens.css builds the materials from them there);
 * the HTML can't know the visitor's accent, so these rules give the frame each other accent's dark roles off the
 * page's `data-accent`, which the boot script sets before first paint. The custom hue keeps the default's.
 */
export function insetCss(): string {
  const base = THEME_TABLE.dark_signal
  return ACCENTS.flatMap(a => {
    const roles = FRAME_ROLES.filter(r => THEME_TABLE[`dark_${a}`][r] !== base[r]).map(r => `--${r}:${THEME_TABLE[`dark_${a}`][r]}`)
    return roles.length ? [`:root[data-accent="${a}"] .${R}-card[data-scheme="dark"]{${roles.join(';')}}`] : []
  }).join('')
}

/** The name's height rules (one line count per width band of the rail, as DotName wraps it there) and its SVGs. */
export const railName = (name: string): StaticName =>
  staticName(R, `${R}-rail`, widgetTitle(name).toUpperCase(), NAME_PITCH, 'rail', lines => `height:${nameHeight(lines.length, NAME_PITCH)}px`)
/** The name's rules alone. */
export const nameRules = (name: string): string => railName(name).css

/** A sentence from its parts, cut into one text node a part, as React writes them (an empty comment between two nodes). */
const cut = (...parts: (string | number)[]) => parts.map(p => esc(String(p))).join('<!---->')

/** The concept credit's words as ConceptCredit.tsx sets them on a card page (links as spans). */
export function conceptHtml(): string {
  const c = conceptCredit, a = (s: string) => `<span class="${R}-a">${esc(s)}</span>`
  return `This card rebuilds the ESP-Mosaico concept screens by ${a(c.by)}${cut(' (', c.handle, '), posted on X on 20 Aug 2026:', ' ')}${a('first post')}${cut(',', ' ')}${a('second post')}.`
}

/**
 * The tag a card page shows at this release. The build gives the app its floor as `__TAG_SINCE__` (vite.config.ts), which
 * this step in Node doesn't have: every tag ever given then showed in the copy, and an expired UPDATED made its eyebrow
 * 2 px taller than the page's, with everything under it 2 px low (#777, light-torch).
 */
export const TAG_FLOOR = tagSince(releases.map(r => r.version))
export const railTag = (slug: string) => cardTag(slug, TAG_FLOOR)

export interface Rail { head: string; body: string }

/**
 * One card page's overlay: `head` (its name rules) and `body` (the markup, after the root). `items` is the card's board
 * as the page walks it (deduplicated), for the eyebrow's number. A text field (`typing`) and the like row (while the likes
 * flag is on at build time) are the page's: the copy holds their places under the blurb. The blurb carries
 * `elementtiming`: the page reads there that the copy is on screen (`railPainted`, #777).
 */
export function railHtml(w: WidgetRow, preset: WidgetPreset, items: readonly { id: string }[]): Rail {
  // the visitor's display skin is theirs to pick and the HTML can't see it: the copy assumes the default, OLED
  const dark = darkInset(preset, 'oled'), name = railName(preset.name)
  const i = items.findIndex(p => p.id === preset.id), num = String(i + 1).padStart(2, '0'), tag = railTag(preset.id)
  const pitch = (preset.grid.pitch ?? dot480.gridPx) * 2, max = preset.grid.cols * pitch + 32
  const grid = w.grid ?? { cols: preset.grid.cols, rows: preset.grid.rows, pitch: preset.grid.pitch ?? dot480.gridPx }
  const cap = `<b>${cut('FIG ', num)}</b>${cut(w.slug, ' · ', grid.cols, ' × ', grid.rows, ' dots · ', grid.pitch, ' px · ')}<span class="${R}-renderer">${esc((w.renderer ?? '').toUpperCase())}</span>`
  const credits = creditsOf(preset).map(c => `<p class="${R}-credit">${cut('by ', c.by.join(', '), ' · ')}<span class="${R}-a">${esc(c.title)}</span>${c.note ? cut(' · ', c.note) : ''}</p>`).join('')
  const concept = hasConcept(w.board, preset) ? `<p class="${R}-concept">${conceptHtml()}</p>` : ''
  const tryIt = tryLine(w.slug), chips = tryIt ? cardChips(w).map(c => `<span class="${R}-chip">${c}</span>`).join('') : ''
  const facts = tryIt ? `<div class="${R}-acts"></div>${chips && `<div class="${R}-chips">${chips}</div>`}<dl class="${R}-try"><dt>Try</dt><dd>${esc(tryIt)}</dd></dl>` : ''
  // the like row's place, as the page holds it from its first paint (src/components/likes/slot.tsx, #758)
  const like = flag('likes') ? `<div class="${R}-like"></div>` : ''
  const type = preset.typing ? `<div class="${R}-type"></div>` : ''
  // the eyebrow's tag is a dot and the word a step after the number, as the card page draws it (#641: the copy had the word only)
  const eyebrow = `${esc(boardLabel(w.board))} · ${num}${tag ? `<span class="${R}-tag">${TAG_TEXT[tag]}</span>` : ''}`
  const body = `<div class="${R}" aria-hidden="true"><div class="${R}-wp"><div class="${R}-stage"><figure class="${R}-fig" style="--wp-max:${max}px">`
    + `<div class="${R}-card"${dark ? ' data-scheme="dark"' : ''}></div><figcaption class="fig-cap">${cap}</figcaption></figure></div>`
    + `<div class="${R}-rail"><p class="${R}-eyebrow">${eyebrow}</p><div class="${R}-name">${name.svgs}</div><p class="${R}-blurb" elementtiming="${R}">${esc(w.blurb)}</p>${type}${like}${credits}${concept}${facts}</div></div></div>`
  return { head: `<style>${name.css}${dark ? insetCss() : ''}</style>`, body }
}
