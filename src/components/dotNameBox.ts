/**
 * The width of DotName's box at a window `vw` px wide, from the page's CSS, so its first wrap needs no layout read (#794).
 * DotName wraps its name to its box (the parent's `clientWidth`, read in a ResizeObserver callback). Its first render
 * can't read the box without forcing the page's first layout, so it guesses the box from the window's width, which it
 * reads from media queries (`mediaWidth`): `innerWidth` lays a phone page out first. The window itself was the guess,
 * and the box is narrower: a card name that fits one line in a 412 px window but not in the
 * 372 px rail took one line in the first paint and two after it, and pushed the rail down (CLS 0.011 on
 * /widget/retail-analytics/). These follow the boxes the CSS gives:
 *
 * - a title (board, category, ALL, ABOUT; `.board-title`) is the frame's content box: `.shell` is at most
 *   `--frame-max` wide, padding included, with `--frame-pad` on each side (src/tokens.css, src/site/app/chrome.css);
 * - a card page's name sits in its rail's `h1` (src/components/widget/WidgetPage-frame.css, -widths.css): on a phone
 *   the rail is the frame's one column, wider it is the grid's second column, `minmax(280px, 340px)` after a
 *   `--space-6` gap; either way less the rail's `--space-1` padding.
 *
 * A scrollbar, a notch's safe area or a zoomed page can still move the box: DotName's observer redraws it then.
 * `scripts/verify/dot-name-box.ts` reads these numbers back from the CSS and checks every name's first wrap.
 * Plain module, no React.
 */

/** The CSS numbers the boxes come from, in px (`vw`: a fraction of the window's width). */
export const BOX_CSS = {
  /** `--frame-pad: clamp(16px, 3vw, 40px)` */
  padMin: 16, padVw: .03, padMax: 40,
  /** `--frame-max: 90rem` */
  frameMax: 1440,
  /** the card page's one-column layout: `@media (max-width: 760px)` */
  phoneMax: 760,
  /** `.wp-main`: `grid-template-columns: minmax(0, 1fr) minmax(280px, 340px)`, column gap `--space-6` */
  railMin: 280, railMax: 340, railGap: 32,
  /** `.wp-rail`: `padding: var(--space-1)` */
  railPad: 4,
} as const

const C = BOX_CSS
/** `--frame-pad` at a window `vw` px wide. */
const pad = (vw: number) => Math.min(C.padMax, Math.max(C.padMin, C.padVw * vw))

/** The frame's content width: a page title's box (BoardTitle). */
export const titleBox = (vw: number): number => Math.max(1, Math.min(vw, C.frameMax) - 2 * pad(vw))

/** A card page's rail `h1`: the card name's box (CardRail). */
export function railBox(vw: number): number {
  const frame = Math.min(vw, C.frameMax) - 2 * pad(vw)
  const col = vw <= C.phoneMax ? frame : Math.min(C.railMax, Math.max(C.railMin, frame - C.railGap))
  return Math.max(1, col - 2 * C.railPad)
}

/** Which box a DotName sits in. */
export type NameBox = 'title' | 'rail'
/** The box's width at a window `vw` px wide. */
export const boxWidth = (box: NameBox, vw: number): number => box === 'rail' ? railBox(vw) : titleBox(vw)

/** The widest window `mediaWidth` tells apart; any wider window boxes every name as this one does. */
const MAX_VW = 4096
/**
 * The window's width in whole CSS px (`innerWidth`, rounded down), from `min-width` media queries in a binary search
 * (12 of them). A media query reads the viewport without a layout; `innerWidth` on a phone page lays the page out
 * first, since the page's scale can follow its content (37 ms traced at 4x in a category page's commit, #794).
 */
export function mediaWidth(mm: (q: string) => { matches: boolean } = q => matchMedia(q)): number {
  let lo = 0, hi = MAX_VW
  if (mm(`(min-width: ${hi}px)`).matches) return hi
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (mm(`(min-width: ${mid}px)`).matches) lo = mid
    else hi = mid
  }
  return lo
}
