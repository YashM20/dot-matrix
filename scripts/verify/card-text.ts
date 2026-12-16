/**
 * Which of a card page's texts is the largest on a phone's first screen, without a browser (#777). Largest Contentful
 * Paint picks the text with the largest box inside the screen, so a text that only the page draws, larger than every text
 * in its static copy (scripts/site/rail-html.ts), makes LCP wait for the page's chunks. `./card-rail.ts` fails on it.
 *
 * The model stacks the page's boxes (src/components/widget/WidgetPage.css) at a touch phone's width and wraps each text
 * greedily by its characters' widths: Oxanium's own at weight 400 for the sans text, one width for the mono text. A
 * text's size is what Chrome reports: its widest line by the height from its first line's letters to its last's, cut off
 * at the bottom of the screen. Read against the live Lighthouse sweep of 16 December 2026 (412 × 823, every card page):
 * the same 766 px top for the TRY line, the same 28 pages with that line as the largest text, and sizes within 10% on
 * nine pages in ten (the browser's `text-wrap: pretty` breaks some lines earlier). So two texts of about one size can
 * swap here, and the check asks only that the copy carries the winner.
 */
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { dot480 } from '../../src/engine/theme/tokens'
import { flag } from '../../src/site/flags'
import { widgetTitle } from '../../src/site/widget-meta'
import { conceptCredit, hasConcept } from '../../src/widgets/blurbs'
import { cardTag } from '../../src/widgets/fresh'
import { cardChips } from '../../src/widgets/meta'
import { tryLine } from '../../src/widgets/try'
import { creditsOf, type WidgetPreset } from '../../src/widgets/types'
import { NAME_PITCH } from '../site/rail-html'
import type { WidgetRow } from '../site/seo-html'

/** Phones the check reads: Lighthouse's, then a small, a common and a large one. */
export const SCREENS = [[412, 823], [360, 640], [390, 844], [430, 932]] as const

/** Oxanium's advance widths at weight 400, in 1/1000 em, for the characters from space to `~` (its hmtx and HVAR tables). */
const SANS = ('240 260 390 670 578 860 660 214 311 311 500 578 260 360 260 390 578 578 578 578 578 578 578 578 578 578 260 260 578 578 578 500 '
  + '800 630 644 610 680 590 570 670 700 264 604 630 534 863 720 700 630 700 640 580 592 688 620 920 610 580 600 340 390 340 540 580 '
  + '500 542 582 504 582 574 380 582 586 240 240 528 260 896 586 584 582 582 372 500 392 586 520 785 520 520 510 380 274 380 578').split(' ').map(Number)
const OTHER: Record<string, number> = { '·': 260, '’': 260, '“': 440, '”': 440 }
/** A mono character's width and letter height, in em (DejaVu Sans Mono, what `ui-monospace, Consolas, monospace` is on a runner). */
const MONO = 0.602, MONO_H = 1.164

interface Type { size: number; line: number; mono?: boolean; track?: number }
const advance = (c: string, t: Type) => ((t.mono ? MONO : (SANS[c.charCodeAt(0) - 32] ?? OTHER[c] ?? (c > '\u2e80' ? 1000 : 578)) / 1000) + (t.track ?? 0)) * t.size
const width = (s: string, t: Type) => { let w = 0; for (const c of s) w += advance(c, t); return w }

/** Greedy wrap (after a space or a hyphen) to `max` px: the widest line and the line count. `lead`: px in front of the first word. */
function wrapText(text: string, t: Type, max: number, lead = 0): { lines: number; widest: number } {
  let lines = 1, at = lead, widest = 0
  for (const word of text.split(/(?<=[ -])/)) {
    const ink = width(word.trimEnd(), t)
    if (at > 0 && at + ink > max) { lines++; at = 0 }
    widest = Math.max(widest, Math.min(max, at + ink))
    at += width(word, t)
  }
  return { lines, widest }
}

/** `area`: the px Chrome would count for it on that screen. `kind`: which of the page's texts it is. */
export interface PageText { kind: string; text: string; top: number; area: number }

const LABEL = 12, COPY: Type = { size: 14, line: 21 }, CREDIT: Type = { size: LABEL, line: 18 }, FACT: Type = { size: LABEL, line: LABEL * 1.65, mono: true }

/** The card page's texts in order on a touch phone of `screen` (width, height), with their place and size. */
export function pageTexts(w: WidgetRow, preset: WidgetPreset, items: readonly { id: string }[], screen: readonly [number, number]): PageText[] {
  const [vw, vh] = screen, column = vw - 32, rail = column - 8, out: PageText[] = []
  const add = (kind: string, text: string, t: Type, y: number, max: number, lead = 0, shape = text) => {
    const { lines, widest } = wrapText(shape, t, max, lead), glyphs = t.size * (t.mono ? MONO_H : 1), top = y + (t.line - glyphs) / 2
    const bottom = Math.min(vh, top + (lines - 1) * t.line + glyphs)
    out.push({ kind, text, top: y, area: Math.max(0, bottom - Math.floor(top)) * Math.ceil(widest) })
    return lines * t.line
  }
  const pitch = preset.grid.pitch ?? dot480.gridPx, num = String(items.findIndex(p => p.id === preset.id) + 1).padStart(2, '0')
  // the pinned pills' room (two group steps and a touch toolbar), the square card, the caption
  let y = 70 + Math.min(column, preset.grid.cols * pitch * 2 + 32) + 8
  const fig = `FIG ${num}`, grid = w.grid ?? { cols: preset.grid.cols, rows: preset.grid.rows, pitch }
  const cap: Type = { size: LABEL, line: 18, mono: true, track: 0.02 }
  // the renderer's slot is as wide as CANVAS, whatever it says
  const caption = `${w.slug} · ${grid.cols} × ${grid.rows} dots · ${grid.pitch} px · `
  y += add('caption', caption + (w.renderer ?? '').toUpperCase(), cap, y, Math.min(column, preset.grid.cols * pitch * 2 + 32), width(fig, { ...cap, track: 0.12 }) + 8, `${caption}CANVAS`)
  // the rail: the eyebrow (a tag's dot box makes its line 2 px taller), the name, the blurb
  y += 12 + 4 + (cardTag(preset.id) ? 16 : 14) + 8 + nameHeight(nameLines(widgetTitle(preset.name).toUpperCase(), rail, NAME_PITCH).length, NAME_PITCH) + 12
  y += add('blurb', w.blurb, COPY, y, rail) + 16
  if (preset.typing) y += 44 + 16
  if (flag('likes')) y += 44 + 12
  for (const c of creditsOf(preset)) { y -= 8; y += add('credit', `by ${c.by.join(', ')} · ${c.title}${c.note ? ` · ${c.note}` : ''}`, CREDIT, y, rail) + 16 }
  if (hasConcept(w.board, preset)) { y -= 8; y += add('concept', `This card rebuilds the ESP-Mosaico concept screens by ${conceptCredit.by} (${conceptCredit.handle}), posted on X on 20 Aug 2026: first post, second post.`, CREDIT, y, rail) + 16 }
  // the toolbar, the chips, the facts table's rows
  y += 46 + 16
  const chip: Type = { size: LABEL, line: 14, mono: true, track: 0.16 }
  let rows = 0, x = Infinity
  for (const c of cardChips(w)) { const box = 4 + 8 + width(c, chip); if (x + 16 + box > rail) { rows++; x = box } else x += 16 + box }
  if (rows) y += rows * 14 + (rows - 1) * 8 + 12
  y += 1
  const facts: [string, string | undefined][] = [
    ['try', tryLine(w.slug)], ['board', w.board], ['kind', w.group], ['grid', `${grid.cols} × ${grid.rows} dots${preset.narrow?.grid ? `, ${preset.narrow.grid.cols} × ${preset.narrow.grid.rows} on a phone` : ''} · ${grid.pitch} px pitch`],
    ['dots', String(w.dots ?? 0)], ['renderer', w.renderer], ['layers', w.layers && `${w.layerCount} · ${w.layers.join(', ')}`],
    ['controls', w.controls?.length ? w.controls.join(', ') : undefined], ['tags', w.tags.join(' · ')], ['id', `${w.slug} ${w.uid}`],
  ]
  for (const [kind, text] of facts) if (text) y += add(kind, text, FACT, y + 8, rail - 84 - 12) + 8 + 8 + 1
  return out
}

/** The largest of `texts` on the screen (the first of equals, as LCP keeps it). */
export const largest = (texts: readonly PageText[]): PageText => texts.reduce((a, t) => (t.area > a.area ? t : a))
