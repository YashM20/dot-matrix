/**
 * DotName's word wrap and its dot layout (DotName.tsx), kept pure so the build can use them too: the card page's static
 * rail (scripts/site/rail-html.ts, #617) reserves the height the name will take before React draws it, and the build
 * draws each page's own name through the pipeline ahead of time (scripts/site/dot-name-html.ts, #794).
 */
import type { DotStyle, GridConfig, Layer } from '../engine/types'
import { textAt, textSize } from '../engine/layout'
import { layer } from '../widgets/chrome'

/** One font row = one dot; two empty rows between lines. */
export const LINE = 9

/** Greedy word wrap to `max` cells per line (a word longer than a line keeps its own line). */
export function wrap(text: string, max: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w
    if (cur && textSize(next)[0] > max) { lines.push(cur); cur = w } else cur = next
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

/** The fewest cells a line may take (`nameLines`): a box narrower than this still wraps at it. */
const MIN_CELLS = 6
/** The lines of an upper-cased name in a box `width` px wide at `pitch` (0: not measured yet, so one line). */
export const nameLines = (upper: string, width: number, pitch: number): string[] =>
  wrap(upper, width ? Math.max(MIN_CELLS, Math.floor(width / pitch) - 1) : Infinity)

/**
 * Every set of lines `nameLines` can give for an upper-cased name, at any width: each line length from the narrowest
 * to the whole name on one line (a wider box gives that one line too). The build draws each of them (#794).
 */
export function nameWraps(upper: string): string[][] {
  const seen = new Map<string, string[]>(), full = Math.ceil(textSize(upper)[0])
  for (let max = MIN_CELLS; max <= Math.max(MIN_CELLS, full); max++) { const l = wrap(upper, max); seen.set(l.join('\n'), l) }
  const one = wrap(upper, Infinity)
  seen.set(one.join('\n'), one)
  return [...seen.values()]
}

/** The name's height in px: `lines` rows of glyphs with two empty rows between them. */
export const nameHeight = (lines: number, pitch: number): number => (lines * LINE - 1) * pitch

/** The name's grid: the widest line and one more column, `LINE` rows per line less the last gap row. */
export const nameGrid = (lines: string[], pitch: number): GridConfig =>
  ({ cols: Math.max(...lines.map(l => Math.ceil(textSize(l)[0]))) + 1, rows: lines.length * LINE - 1, pitch })

/** The name as layers: one `textAt` per line, in the theme's value tone, so every glyph pixel is one dot. */
export const nameLayers = (grid: GridConfig, lines: string[]): Layer[] => lines.map((s, i) => layer(textAt(grid, s, 0, 1 + i * LINE), 'value'))

/** Quantized like every UI dot; radii are px, so they scale with the pitch (a full dot is ~84% of the pitch). */
const STYLE: DotStyle = { shape: 'squircle', sizeMin: .12, sizeMax: .42, cornerRoundness: .25, opacityMode: 'fromValue', quantizeSteps: 5 }
/** The name's dot style at `pitch`. */
export const nameStyle = (pitch: number): DotStyle => ({ ...STYLE, sizeMin: STYLE.sizeMin * pitch, sizeMax: STYLE.sizeMax * pitch })
