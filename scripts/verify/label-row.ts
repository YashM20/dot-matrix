/**
 * LABEL ROW (#680): the wallpaper maker's LABEL option drops every layer tagged `part: 'label'` (src/engine/types.ts),
 * one switch for all cards. This keeps that true as cards come and go:
 *  - the shared chrome (`cardChrome`: the name and the live dot) and `caption()` on row 0 are tagged;
 *  - every card that draws text on its label row (the first three rows) has it tagged, or is listed in `CONTENT` below
 *    because that text is the card's content (a score, a clock, a chart's legend). A new card fails here until it
 *    picks one: tag it in its kit or helper with `asLabel` (one place for many cards), or list it with a reason;
 *  - a listed card that no longer draws untagged text there fails too, so the list never goes stale.
 * Reads every card at its defaults, t = 0, as `describe()` does. On its own: `pnpm exec tsx scripts/verify/label-row.ts`.
 */
import type { Layer } from '../../src/engine/types'
import { widgetPresets } from '../../src/widgets'
import { cardChrome, withChrome } from '../../src/widgets/types'
import { caption } from '../../src/widgets/captions'
import { checker, type Assert } from '../lib/check'

/** The label row: text that starts on one of these card rows sits on it (the chrome's label is rows 0 to 6). */
const LABEL_TOP = 2

/** Cards whose top text is their content, not a label, with the reason. Kept short: tag a helper before adding here. */
export const CONTENT: Record<string, string> = {
  // CHARTS: the legend sits on the label row; charts-kit.ts is held by the Sankey PR (#677), tag its legend there next
  'chart-bar': 'legend (charts-kit, #677)', 'chart-line': 'legend (charts-kit, #677)', 'chart-area': 'legend (charts-kit, #677)',
  'chart-donut': 'legend (charts-kit, #677)', 'chart-heatmap': 'legend (charts-kit, #677)', 'chart-spark': 'legend (charts-kit, #677)',
  'chart-candle': 'legend (charts-kit, #677)',
  'arc-knock': 'the score', 'arc-hopline': 'the score', 'arc-poise': 'the score',
  'sq-teletext': 'the teletext page header is the picture', 'live-aurora': 'when the shown slot began',
  'light-sector': 'the light\'s pattern, which the beam draws', 'frames-rain': 'the scene\'s reading', 'frames-city': 'the scene\'s reading',
  'frames-crossing': 'the scene\'s clock', 'frames-snow': 'the wind reading', 'optics-finder': 'the range reading', 'optics-darkroom': 'the print\'s stage', 'desk-printer': 'the receipt\'s number',
  'watch-faces': 'the face picker', 'world-iss': 'the view switch', 'chart-sankey': 'the month switch (JAN, JUL)',
  'desk-typewriter': 'the ribbon switch (BLACK, RED)',
}

/** The first card row a layer's cells can light, from its bounds (a lattice layer's in its own cells). */
function topRow(l: Layer): number | undefined {
  if (l.sites) return Math.min(...l.sites.map(s => s[1]))
  const b = l.field.bounds
  if (!b) return undefined
  const ky = Array.isArray(l.lattice) ? l.lattice[1] : l.lattice ?? 1
  return (l.origin?.[1] ?? 0) + b[1] * ky
}

/** The card's untagged text that starts on the label row. */
export function untaggedLabelText(layers: readonly Layer[]): string[] {
  return layers.filter(l => l.part !== 'label' && l.field.text?.trim() && (topRow(l) ?? Infinity) <= LABEL_TOP).map(l => l.field.text!)
}

export function labelRowChecks(assert: Assert) {
  const seen = new Set<string>(), bad: string[] = [], stale: string[] = [], chromeBad: string[] = []
  let tagged = 0
  for (const p of widgetPresets) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    if (cardChrome(p).some(l => l.part !== 'label')) chromeBad.push(p.id)
    let layers: Layer[] = []
    try { layers = withChrome(p)({ t: 0, data: { ...p.defaults }, pure: true }) } catch { continue }
    if (layers.some(l => l.part === 'label')) tagged++
    const loose = untaggedLabelText(layers)
    if (loose.length && !CONTENT[p.id]) bad.push(`${p.id} [${loose.join(', ')}]`)
    if (!loose.length && CONTENT[p.id]) stale.push(p.id)
  }
  assert('label row: the chrome\'s name and live dot, and a caption on row 0, are tagged as the label; one lower down is not',
    !chromeBad.length && caption('X').part === 'label' && caption('X', 0, 9).part === undefined, chromeBad.slice(0, 5).join(', '))
  assert('label row: every card\'s text on its label row is tagged as the label, or listed as the card\'s content (#680)',
    seen.size > 200 && !bad.length, `${seen.size} cards, ${tagged} with a tagged label; untagged: ${bad.join('; ')}`)
  assert('label row: every card listed as content still draws untagged text there (the list is not stale)', !stale.length, stale.join(', '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/label-row.ts')) {
  const { assert, done } = checker('label row')
  labelRowChecks(assert)
  done('label row: all checks passed')
}
