/**
 * The palette, the shell and a card open without loading every board chunk (#683, #693), for `pnpm verify`.
 * On its own: `node_modules/.bin/tsx scripts/verify/interaction-perf.ts`.
 */
import { pathToFileURL } from 'node:url'
import { boardOfCard, cardBoardOf, paletteItems } from '../../src/components/palette/api'
import { catalog } from '../../src/widgets/catalog'
import { boardIds, cachedBoard, findPreset, loadBoard } from '../../src/widgets/manifest'
import { checker, type Assert } from '../lib/check'

export async function interactionPerfChecks(assert: Assert) {
  // the palette's cards come from the static catalog: every card, and no board chunk loaded to list them
  const cards = new Set(paletteItems().filter(it => it.group === 'Card').map(it => it.id.slice(2)))
  const slugs = new Set(catalog.map(r => r[0]))
  assert('interaction: palette lists every catalog card', cards.size === slugs.size && [...slugs].every(s => cards.has(s)), `${cards.size} of ${slugs.size}`)
  const early = boardIds.filter(id => cachedBoard(id))
  assert('interaction: building the palette loads no board', early.length === 0, early.join(', '))

  assert('interaction: cardBoardOf names a card\'s first board from the catalog',
    cardBoardOf('timer') === 'henry' && cardBoardOf('lv-queen') === 'levels' && cardBoardOf('does-not-exist') === undefined)
  assert('interaction: boardOfCard resolves from the catalog', (await boardOfCard('lv-queen'))?.id === 'levels')
  const still = boardIds.filter(id => cachedBoard(id))
  assert('interaction: boardOfCard loads no board', still.length === 0, still.join(', '))

  // a card page opened in the app draws on its first frame from the board already loaded
  const loaded = await loadBoard('components')
  assert('interaction: cachedBoard returns a board once loadBoard has landed', cachedBoard('components') === loaded)

  // findPreset loads only the card's own board
  const found = await findPreset('timer')
  const now = boardIds.filter(id => cachedBoard(id)).sort()
  assert('interaction: findPreset loads the one board its card is on', found?.id === 'timer' && now.join() === ['components', 'henry'].sort().join(), now.join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('interaction-perf')
  await interactionPerfChecks(assert)
  done('interaction-perf: all checks passed')
}
