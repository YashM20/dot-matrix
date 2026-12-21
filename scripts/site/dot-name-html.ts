/**
 * Each built page's own dot name, drawn ahead of time (#794). DotName (src/components/DotName.tsx) sampled and rendered
 * the page's name in the shell's first commit: about a quarter of a board page's first render task at 4x CPU. The name
 * is known when the page is built, so `scripts/site/seo.ts` puts it in the page's head, already drawn: the name's layers
 * (`nameLayers`), sampled by the grid sampler and rendered by the SVG renderer at every wrap the name can take
 * (`nameWraps`). DotName draws its first frame from that (src/components/dotNameTable.ts).
 *
 * The SVG is written for a stand-in theme whose value tone is `@fill@`, so the page fills in its own theme's paint, and
 * its marker ids under `@id@`. `scripts/verify/dot-name.ts` checks that filled in, it is the renderer's markup for a
 * live sample of every board and card name, at every wrap, in every theme.
 */
import type { ThemeTokens } from '../../src/engine/types'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { renderSVG } from '../../src/engine/renderer/svgRenderer'
import { dot480 } from '../../src/engine/theme/tokens'
import { nameGrid, nameLayers, nameStyle, nameWraps } from '../../src/components/dotNameLines'
import { countVisible } from '../../src/components/renderMode'
import { FILL, NAME_TABLE_ID, PREFIX, nameKey, type NameTable } from '../../src/components/dotNameTable'

/** The theme the build draws in: the value tone is the fill DotName puts the page's own paint in. */
const STAND_IN: ThemeTokens = { ...dot480, value: FILL.slice('fill="'.length, -1) }

/** One wrap of a name as the pipeline draws it: the SVG and the dots it shows. */
export function drawName(lines: string[], pitch: number, theme: ThemeTokens): { svg: string; dots: number } {
  const grid = nameGrid(lines, pitch)
  const dots = sampleLayers(nameLayers(grid, lines), grid, nameStyle(pitch), theme)
  return { svg: renderSVG(dots, grid.cols * pitch, grid.rows * pitch), dots: countVisible(dots) }
}

/** The renderer's marker id prefix in `svg` (`d<n>-`). */
export const idPrefix = (svg: string): string | undefined => /\bid="(d[0-9a-z]+-)/.exec(svg)?.[1]

/** Every wrap of `name` at `pitch`, keyed as DotName looks it up. Throws if a wrap has a paint other than the value tone's. */
export function nameEntries(name: string, pitch: number): NameTable {
  const out: NameTable = {}
  for (const lines of nameWraps(name.toUpperCase())) {
    const { svg, dots } = drawName(lines, pitch, STAND_IN), prefix = idPrefix(svg)
    const paints = svg.match(/\bfill="(?!none")[^"]*"/g) ?? []
    if (!prefix || !paints.length || paints.some(p => p !== FILL)) throw new Error(`dot name "${name}": a wrap draws a paint other than the value tone (${[...new Set(paints)].join(' ')})`)
    out[nameKey(pitch, lines.join('\n'))] = [dots, svg.replaceAll(prefix, PREFIX)]
  }
  return out
}

/** The page's names as its head carries them: JSON in a `<script>` that never runs (`<` escaped, so no tag closes it). */
export function nameTableHead(names: readonly (readonly [name: string, pitch: number])[]): string {
  const table: NameTable = Object.assign({}, ...names.map(([n, p]) => nameEntries(n, p)))
  return `<script type="application/json" id="${NAME_TABLE_ID}">${JSON.stringify(table).replace(/</g, '\\u003c')}</script>`
}
