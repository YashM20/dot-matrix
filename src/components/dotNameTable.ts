/**
 * The page's own dot name, drawn at build time (#794). The build samples and renders each built page's name through the
 * pipeline (Field → Grid Sampler → Renderer, scripts/site/dot-name-html.ts) at every wrap it can take, and puts the
 * SVG in the page's HTML as JSON: a board, category, ALL or ABOUT page its title's name, a card page its card's name.
 * DotName draws the first frame from it, so a cold page's first commit doesn't sample or render the name.
 * `scripts/verify/dot-name.ts` checks the markup is the renderer's own for every name, wrap and theme.
 *
 * The markup is theme-free: every dot of a name is the theme's value tone at full opacity, so the build writes the
 * fill as `FILL` and the page puts the renderer's own fill for its theme there (`fillOf`). The marker ids are
 * document-global, so the build writes their prefix as `PREFIX` and each name on the page gets its own.
 */
import { fillOf } from '../engine/renderer/svgRenderer'

/** The JSON's element id (`<script type="application/json">` in the page's head). */
export const NAME_TABLE_ID = 'dot-names'
/** The fill and the marker id prefix as the build writes them. */
export const FILL = 'fill="@fill@"', PREFIX = '@id@'
/** One wrap: the dots it shows and the SVG with `FILL` and `PREFIX` in it. */
export type NameEntry = [dots: number, svg: string]
/** By `nameKey`. */
export type NameTable = Record<string, NameEntry>

/** An entry's key: the pitch and the lines. */
export const nameKey = (pitch: number, lines: string): string => `${pitch}|${lines}`

let table: NameTable | null | undefined
function read(): NameTable | null {
  if (table !== undefined) return table
  table = null
  try {
    const text = typeof document === 'undefined' ? null : document.getElementById(NAME_TABLE_ID)?.textContent
    if (text) table = JSON.parse(text) as NameTable
  } catch { /* no table: DotName samples the name */ }
  return table
}

/** The id prefixes this page hands out; the renderers' own start with `d` and `q`. */
let seq = 0
export const namePrefix = (): string => `n${(seq++).toString(36)}-`

/** The built name for `lines` at `pitch` in the fill `color`, with marker ids under `prefix`; undefined when the page has none. */
export function builtName(pitch: number, lines: string, color: string, prefix: string): { svg: string; dots: number } | undefined {
  const e = read()?.[nameKey(pitch, lines)]
  if (!e) return undefined
  const fill = fillOf(`${color}|1`)
  return { svg: e[1].replaceAll(FILL, () => fill).replaceAll(PREFIX, () => prefix), dots: e[0] }
}

/** Tests: a table as a page's HTML would carry it (`null`: none; `undefined`: read the document again). */
export function setNameTable(t: NameTable | null | undefined): void { table = t }
