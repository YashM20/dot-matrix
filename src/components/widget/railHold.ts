/**
 * The built card page's static rail (scripts/site/rail-html.ts, #617) paints its sans words in its own block-display
 * face, so they stay invisible until the font file is in. Live Lighthouse on #764: when the file came in while the
 * page's chunks ran, the card page drew its rail (and removed the copy) before any frame painted the copy's words. The
 * copy's credit never painted, and the page's own credit, the same 363 × 49 box, became LCP at the mount (2.4 s instead
 * of 0.9 s). So the card page holds its first draw while the copy shows, until its face is in and a frame has painted
 * after it, or `HOLD_MS` at most.
 *
 * On screen, not only painted (`copyShown`, ../../site/shown.ts, #777): the copy's blurb carries the mark. Plain module, no React.
 */
import { copyShown } from '../../site/shown'

/** The copy's class (`RAIL` in scripts/site/rail-html.ts). */
export const RAIL_CLASS = 'dot-rail'
/** The copy's face: the page's Oxanium files under their own name, `font-display: block` (`railFont`). */
export const RAIL_FONT = 'Oxanium Rail'
/** The most the page waits for the copy's words: a font that never comes doesn't hold the page. */
export const HOLD_MS = 300

/** True while the copy shows (a phone's layout): the card page holds its first draw until `railPainted()`. */
export function railShowing(): boolean {
  if (typeof document === 'undefined') return false
  const el = document.querySelector(`.${RAIL_CLASS}`)
  return !!el && getComputedStyle(el).display !== 'none'
}

/** Resolves once the copy under `root` has its face in and its words on screen, or after `ms`. */
export function railPainted(ms = HOLD_MS, root = `.${RAIL_CLASS}`): Promise<void> {
  const face = document.fonts ? document.fonts.load(`400 12px '${RAIL_FONT}'`).then(() => undefined, () => undefined) : Promise.resolve()
  return Promise.race([face.then(() => copyShown(root)), new Promise<void>(done => setTimeout(done, ms))])
}
