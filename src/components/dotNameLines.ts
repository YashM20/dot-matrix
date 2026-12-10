/**
 * DotName's word wrap (DotName.tsx), kept pure so the card page's static rail (scripts/site/rail-html.ts, #617) can
 * reserve the height the name will take before React draws it.
 */
import { textSize } from '../engine/layout'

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

/** The lines of an upper-cased name in a box `width` px wide at `pitch` (0: not measured yet, so one line). */
export const nameLines = (upper: string, width: number, pitch: number): string[] =>
  wrap(upper, width ? Math.max(6, Math.floor(width / pitch) - 1) : Infinity)

/** The name's height in px: `lines` rows of glyphs with two empty rows between them. */
export const nameHeight = (lines: number, pitch: number): number => (lines * LINE - 1) * pitch
