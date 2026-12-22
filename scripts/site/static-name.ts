/**
 * The page's own dot name in its phone static head (#794): the board head (./board-head-html.ts) and the card rail
 * (./rail-html.ts) held an empty box for the name until React's first commit drew it, so on a phone the name came in
 * late. The build already draws the name through the pipeline at every wrap (./dot-name-html.ts, `nameEntries`); this
 * puts the SVG of each wrap a phone can reach into the copy's box, and container queries show the one the box's width
 * gives, the same wrap DotName takes there (`nameLines`). No script: the copy paints with the HTML.
 *
 * The paint is the theme's value tone: the marker paths fill with `currentColor` and the SVG's `color` is `--value`, the
 * variable `themeTokens()` reads DotName's paint from (src/site/theme/theme.ts), so the boot's theme is already in it.
 * Each wrap's marker ids get their own prefix (`sn<k>-`; the renderers' are `d` and `q`, DotName's `n`).
 * `scripts/verify/static-name.ts` checks every board and card page shows its name's pixels at every phone width.
 */
import { BOX_CSS, boxWidth, type NameBox } from '../../src/components/dotNameBox'
import { nameLines } from '../../src/components/dotNameLines'
import { FILL, PREFIX, nameKey } from '../../src/components/dotNameTable'
import { nameEntries } from './dot-name-html'

/** The narrowest window the copy draws the name for: a narrower one keeps the empty box (the page draws it on mount). */
export const PHONE_MIN = 320
/** The widest box the rules cover, past a phone's widest box (the copy shows at 760 px windows and under). */
const MAX_W = 800
/** A wrap's marker id prefix in the copy. */
export const staticPrefix = (k: number) => `sn${k}-`

/** The rules shared by every copy: the wraps start hidden and take the SVG frame's box (`.dot-svg svg`, chrome.css). */
export const nameSvgCss = (part: string) => `.${part}-name>svg{display:none;max-width:100%;height:auto;color:var(--value);image-rendering:pixelated}`

/** One wrap's band: the first box width that takes it and its lines. */
export interface Band { from: number; lines: string[] }

/** The wraps of `upper` at `pitch` over box widths 1 to 800, in order, each with the first width that takes it. */
export function nameBands(upper: string, pitch: number): Band[] {
  const bands: Band[] = []
  for (let w = 1; w <= MAX_W; w++) {
    const lines = nameLines(upper, w, pitch)
    if (!bands.length || bands[bands.length - 1].lines.join('\n') !== lines.join('\n')) bands.push({ from: w, lines })
  }
  return bands
}

/** The box widths a phone gives `box`: from the narrowest window's (rounded down) to the widest's. */
export const phoneBoxes = (box: NameBox): [lo: number, hi: number] => [Math.floor(boxWidth(box, PHONE_MIN)), boxWidth(box, BOX_CSS.phoneMax)]

export interface StaticName { css: string; svgs: string }

/**
 * The name's box rules and its SVGs. `part` is the copy's class prefix (`.${part}-name` is the box), `container` the
 * query container round it, `box` which DotName box it stands for, and `size` the box's declarations for a wrap. Each
 * band's block starts with the box rule (the checks read it there), then shows its wrap and hides the others.
 */
export function staticName(part: string, container: string, upper: string, pitch: number, box: NameBox, size: (lines: string[]) => string): StaticName {
  const [lo, hi] = phoneBoxes(box), bands = nameBands(upper, pitch), built = nameEntries(upper, pitch)
  const name = `.${part}-name`
  let css = '', svgs = '', k = 0
  bands.forEach((b, i) => {
    const next = bands[i + 1]?.from ?? Infinity, shown = b.from <= hi && next > lo
    let rule = `${name}{${size(b.lines)}}`
    if (shown) {
      const e = built[nameKey(pitch, b.lines.join('\n'))]
      if (!e) throw new Error(`static name "${upper}": no built wrap for ${JSON.stringify(b.lines)}`)
      const w = `${part}-w${k}`
      svgs += e[1].replace('<svg xmlns="http://www.w3.org/2000/svg" ', `<svg class="${w}" `).replaceAll(FILL, 'fill="currentColor"').replaceAll(PREFIX, staticPrefix(k))
      rule += `${name}>.${w}{display:block}${k ? `${name}>:not(.${w}){display:none}` : ''}`
      k++
    }
    css += i ? `@container ${container} (min-width:${b.from}px){${rule}}` : rule
  })
  return { css, svgs }
}
