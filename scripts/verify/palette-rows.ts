/**
 * The command menu's rows (#682), for `pnpm verify`: each row shows one name, the one visitors see. A board row reads
 * its `boardLabel` once, and no row anywhere shows an internal board title that differs from its label (working names
 * like "DEERFLOW AIoT DASHBOARD: 12" stay in the search keywords only). Counts are quiet meta, never a keycap. Grouping
 * the ranked rows under their headings keeps the top hit first and every row it found.
 * On its own: `node_modules/.bin/tsx scripts/verify/palette-rows.ts`.
 */
import { pathToFileURL } from 'node:url'
import { PALETTE_GROUP_HEAD, paletteItems, type PaletteItem } from '../../src/components/palette/api'
import { byGroup, rank } from '../../src/components/palette/fuzzy'
import { boardLabel, boardManifest } from '../../src/widgets/manifest'
import { checker, type Assert } from '../lib/check'

/** Every row the menu can show: plain and Pro, with and without a card under the pointer. */
const allRows = (): PaletteItem[] => [false, true].flatMap(pro => [undefined, 'timer'].flatMap(h => paletteItems(h, pro)))

export function paletteRowChecks(assert: Assert) {
  const rows = allRows(), shown = (r: PaletteItem) => [r.text, r.meta ?? '', r.hint ?? ''].join(' ').toUpperCase()
  const internal = boardManifest.filter(m => m.title.toUpperCase() !== boardLabel(m.id).toUpperCase())
  const leaks = rows.flatMap(r => internal.filter(m => shown(r).includes(m.title.toUpperCase())).map(m => `${r.id} shows "${m.title}"`))
  assert('palette rows: no row shows an internal board title that differs from its label (#682)', internal.length > 10 && !leaks.length, leaks.slice(0, 4).join(', ') || `${internal.length} titles kept out of ${rows.length} rows`)

  const boards = rows.filter(r => r.group === 'Board'), labels = new Set(boardManifest.map(m => boardLabel(m.id)))
  const word = (label: string) => new RegExp(`(^|[^A-Z0-9])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Z0-9])`, 'gi')
  const twice = boards.filter(r => {
    const label = boardLabel(r.board ?? '')
    return r.text !== label || (shown(r).match(word(label)) ?? []).length !== 1
  })
  assert('palette rows: a board row is its visitor label, said once', boards.length >= boardManifest.length && !twice.length, twice.slice(0, 4).map(r => `${r.id}: "${r.text}" / "${r.meta}"`).join(', '))
  const cards = rows.filter(r => r.group === 'Card'), lost = cards.filter(r => !r.meta || !labels.has(r.meta))
  assert('palette rows: a card row\'s meta is its board\'s visitor label', cards.length > 200 && !lost.length, lost.slice(0, 4).map(r => `${r.id}: ${r.meta}`).join(', '))
  const chips = rows.filter(r => r.hint && /\d\s*[a-z]/i.test(r.hint) && !/^\d$/.test(r.hint))
  assert('palette rows: counts are quiet meta, not keycaps', !chips.length, chips.slice(0, 4).map(r => `${r.id}: ${r.hint}`).join(', '))
  const heads = new Set(rows.map(r => r.group)), unnamed = [...heads].filter(g => !PALETTE_GROUP_HEAD[g])
  assert('palette rows: every group has a heading', !unnamed.length, unnamed.join(', '))

  // grouping only moves rows under their heading: same rows, the same top hit, each group one run
  const items = paletteItems(undefined, false), bad: string[] = []
  for (const q of ['', 'essay', 'levels', 'queen', 'accent magenta', 'card size large', 'shell', 'deerflow', 'clock']) {
    const ranked = rank(items, q, 60), grouped = byGroup(ranked)
    const runs = grouped.map(r => r.item.group).filter((g, i, a) => i === 0 || a[i - 1] !== g)
    const same = grouped.length === ranked.length && ranked.every(r => grouped.includes(r))
    if (!same || grouped[0] !== ranked[0] || new Set(runs).size !== runs.length) bad.push(`"${q}"`)
  }
  assert('palette rows: grouping keeps every result and the top hit first, one run per group', !bad.length, bad.join(', '))
  const found = rank(items, 'deerflow', 60)[0]?.item
  assert('palette rows: a board is still found by its internal title (search unchanged)', found?.id === 'b:deerflow12', found?.id ?? 'nothing')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('palette rows')
  paletteRowChecks(assert)
  done('palette rows: all checks passed')
}
