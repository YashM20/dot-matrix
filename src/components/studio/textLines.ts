/**
 * Text layers of several lines (#33): the text holds `\n` between lines. Each line is set like a one-line text layer
 * (`textAt`, or `T.big` on its own lattice) and aligned on its own around the anchor column; line i sits `lineStep`
 * whole card rows below line 0. One line draws exactly what a one-line text layer drew before.
 */
import { glyphMetrics } from '../../engine/fields/bitmapFont'
import { scaleOf } from '../../engine/layout'

/** Empty font rows between two lines (5×7: a 7-row glyph and 3 rows, 10 rows a line, like the paused-program note). */
export const TEXT_LEADING = 3
/** The lines of a text layer's text. */
export const linesOf = (text: string): string[] => text.split('\n')
/**
 * Card rows from the top of one line to the top of the next, rounded to whole cells: the glyph height plus
 * `TEXT_LEADING` font rows (Scale2x text counts its rows double), times the scale and, for `T.big`, the lattice.
 */
export function lineStep(p: { scale: number; smooth: boolean }, lattice: number): number {
  const [, sy] = scaleOf({ scale: p.scale }), m = glyphMetrics({ smooth: p.smooth }), k = lattice > 1 ? lattice : 1
  return Math.max(1, Math.round((m.h + TEXT_LEADING * (p.smooth ? 2 : 1)) * sy * k))
}
