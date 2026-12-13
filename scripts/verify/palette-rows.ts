/**
 * The command menu's rows (#682), for `pnpm verify`: each row shows one name, the one visitors see. A board row reads
 * its `boardLabel` once, and no row anywhere shows an internal board title that differs from its label (working names
 * like "DEERFLOW AIoT DASHBOARD: 12" stay in the search keywords only). Counts are quiet meta, never a keycap. Grouping
 * the ranked rows under their headings keeps the top hit first and every row it found.
 * On its own: `node_modules/.bin/tsx scripts/verify/palette-rows.ts`.
 */
import { pathToFileURL } from 'node:url'
import { PALETTE_GROUP_HEAD, paletteItems, type PaletteItem } from '../../src/components/palette/api'
import { byGroup, rank, WEAK } from '../../src/components/palette/fuzzy'
import { boardLabel, boardManifest } from '../../src/widgets/manifest'
import { categories } from '../../src/widgets/categories'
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
  const heads = new Set<keyof typeof PALETTE_GROUP_HEAD>([...rows.map(r => r.group), WEAK as 'More']), unnamed = [...heads].filter(g => !PALETTE_GROUP_HEAD[g])
  assert('palette rows: every group has a heading', !unnamed.length, unnamed.join(', '))

  // grouping only moves rows under their heading: same rows, the same top hit, each section one run, weak ones last
  const items = paletteItems(undefined, false), bad: string[] = []
  for (const q of ['', 'essay', 'levels', 'queen', 'accent magenta', 'card size large', 'shell', 'deerflow', 'clock', 'dash', 'tgxr']) {
    const ranked = rank(items, q, 60), grouped = byGroup(ranked), ids = new Set(grouped.map(r => r.item.id))
    const runs = grouped.map(r => r.section).filter((g, i, a) => i === 0 || a[i - 1] !== g)
    const same = grouped.length === ranked.length && ranked.every(r => ids.has(r.item.id))
    const weakLast = grouped.every((r, i) => r.section !== WEAK || grouped.slice(i).every(x => x.section === WEAK))
    if (!same || grouped[0].item !== ranked[0].item || new Set(runs).size !== runs.length || !weakLast) bad.push(`"${q}"`)
  }
  assert('palette rows: grouping keeps every result and the top hit first, one run per section, weak matches last', !bad.length, bad.join(', '))

  // strong matches stay on top (#682 review): a board whose card names merely hold the letters in order ("dash" spread
  // over WORLD's card names) sits under More matches, below every card that really matches
  const first = (q: string, n: number) => byGroup(rank(items, q, 60)).slice(0, n)
  const ids = (q: string, n: number) => first(q, n).map(r => r.item.id)
  // the DASHBOARDS category (#724) matches too: it sits under its own heading, after the boards
  const dash = first('dash', 11).filter(r => r.item.group !== 'Category').slice(0, 10)
  assert('palette rows: "dash" opens on DASHBOARD and CAR, then the CAR cards', ids('dash', 2).join() === 'b:deerflow12,b:dash' && dash.slice(2).every(r => r.item.group === 'Card') && dash.slice(2, 8).every(r => r.item.meta === boardLabel('dash')),
    dash.map(r => `${r.item.text} (${r.item.meta ?? r.section})`).join(', '))
  assert('palette rows: "mosaic" opens on the MOSAIC board', ids('mosaic', 1)[0] === 'b:mosaic', ids('mosaic', 3).join(', '))
  assert('palette rows: "deerflow" opens on DASHBOARD and MOSAIC', new Set(ids('deerflow', 2)).size === 2 && ids('deerflow', 2).every(id => id === 'b:deerflow12' || id === 'b:mosaic'), ids('deerflow', 3).join(', '))
  const clock = first('clock', 6).filter(r => r.item.group === 'Card' && /clock/.test(r.item.keywords ?? ''))
  assert('palette rows: "clock" lists clock cards in its first six rows', clock.length >= 3, first('clock', 6).map(r => r.item.text).join(', '))
  const weakRows = byGroup(rank(items, 'dash', 60)).filter(r => r.section === WEAK).map(r => r.item.id)
  assert('palette rows: "dash" puts the boards matched by scattered letters under More matches', ['b:world', 'b:audio', 'b:henry3', 'b:charts'].every(id => weakRows.includes(id)), weakRows.slice(0, 8).join(', '))
  // #724: every category is a row of its own under Categories, by its label, opening its page
  const cats = rows.filter(r => r.group === 'Category'), labRows = byGroup(rank(items, 'lab', 60))
  assert('palette rows: each category is one row under Categories, named by its label, with its line', categories.every(c => cats.some(r => r.id === `k:${c.id}` && r.text === c.label && r.blurb === c.blurb)) && PALETTE_GROUP_HEAD.Category === 'Categories',
    cats.map(r => r.text).join(', '))
  assert('palette rows: "lab" finds the LAB category first', labRows[0]?.item.id === 'k:experiments', labRows.slice(0, 3).map(r => r.item.id).join(', '))
  const found = rank(items, 'deerflow', 60)[0]?.item
  assert('palette rows: a board is still found by its internal title (search unchanged)', found?.id === 'b:deerflow12', found?.id ?? 'nothing')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('palette rows')
  paletteRowChecks(assert)
  done('palette rows: all checks passed')
}
