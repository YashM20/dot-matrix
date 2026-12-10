/**
 * Interaction & perceived-speed regression checks (#683, #693, #650, #651) for `pnpm verify`.
 * Verifies the pure-Node invariants behind sub-10 ms menu opens, synchronous in-app card opens,
 * deferred card-facts sampling, back-to-ALL history state, zero forced reflows on mount, and
 * keeping widget-page metadata out of the first-load bundle.
 * On its own: `node_modules/.bin/tsx scripts/verify/interaction-perf.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boardOfCard, cardBoardOf, sortedPaletteItems, warmPaletteIndex } from '../../src/components/palette/api'
import { rank } from '../../src/components/palette/fuzzy'
import { catalog } from '../../src/widgets/catalog'
import { cachedBoard, findPreset, loadBoard } from '../../src/widgets/manifest'
import { checker, type Assert } from '../lib/check'

export async function interactionPerfChecks(assert: Assert) {
  // ── #683: Palette & shell use the static catalog (zero board-chunk storm) ───────────────
  const t0 = performance.now()
  warmPaletteIndex()
  const items = sortedPaletteItems()
  const coldMs = performance.now() - t0
  const cardItems = items.filter(it => it.group === 'Card')
  assert('perf: sortedPaletteItems() builds all catalog cards synchronously without loading boards',
    cardItems.length === catalog.length && catalog.length > 200,
    `${cardItems.length} of ${catalog.length} in ${coldMs.toFixed(2)} ms`)
  assert('perf: sortedPaletteItems() caches its sorted array across calls', sortedPaletteItems() === items)
  assert('perf: palette items carry pre-lowercased textLow and keyLow fields',
    items.every(it => it.textLow === it.text.toLowerCase() && (it.keyLow ?? '') === (it.keywords ?? '').toLowerCase()))
  const ranked = rank(items, 'clock')
  assert('perf: fuzzy rank() matches case-insensitively via pre-lowercased fast path',
    ranked.length > 0 && ranked.every(h => h.item.text.length > 0), `${ranked.length} hits for "clock"`)
  assert('perf: cardBoardOf() resolves card boards in O(1) from catalog',
    cardBoardOf('timer') === 'henry' && cardBoardOf('lv-queen') === 'levels' && cardBoardOf('does-not-exist') === undefined)
  assert('perf: boardOfCard() resolves via catalog without loading boards',
    (await boardOfCard('lv-queen'))?.id === 'levels')

  const palSrc = readFileSync('src/components/palette/Palette.tsx', 'utf8')
  const apiSrc = readFileSync('src/components/palette/api.ts', 'utf8')
  const shellSrc = readFileSync('src/components/palette/shellRun.ts', 'utf8')
  const cmdSrc = readFileSync('src/components/palette/CommandLayer.tsx', 'utf8')
  const boardOfCardLine = /export const boardOfCard[^\n]+/.exec(apiSrc)?.[0] ?? ''
  assert('perf: Palette, boardOfCard and shellRun never call allBoards()',
    !/\ballBoards\b/.test(palSrc) && !/\ballBoards\b/.test(boardOfCardLine) && !/\ballBoards\b/.test(shellSrc))
  assert('perf: CommandLayer preloads HelpSheet and warms menuWiring + palette index on idle',
    /loadHelp\(\)/.test(cmdSrc) && /warmMenuWiring\(\)/.test(cmdSrc) && /warmPaletteIndex\(/.test(cmdSrc))
  assert('perf: CommandLayer keeps hovered card in a ref (zero re-renders on card hover)',
    /hoveredRef\s*=\s*useRef/.test(cmdSrc) && !/useState<HoveredCard/.test(cmdSrc))

  // ── Synchronous in-app card opens, deferred facts, and back-to-ALL (#693) ───────────────
  const manifestSrc = readFileSync('src/widgets/manifest.ts', 'utf8')
  const findBody = /export async function findPreset[\s\S]*?\n\}/.exec(manifestSrc)?.[0] ?? ''
  assert('perf: findPreset() looks up the single card board via catalog instead of loading all boards',
    !/\ballBoards\b/.test(findBody) && /import\(['"]\.\/catalog['"]\)/.test(findBody))

  const beforeLoad = cachedBoard('components')
  const loaded = await loadBoard('components')
  const afterLoad = cachedBoard('components')
  assert('perf: cachedBoard() exposes resolved boards synchronously once loaded',
    (beforeLoad === undefined || beforeLoad === loaded) && afterLoad === loaded)
  const found = await findPreset('timer')
  assert('perf: findPreset() resolves a card preset cleanly', found?.id === 'timer')

  const wpSrc = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8')
  assert('perf: WidgetPage initializes synchronously from cachedBoard() and defers sampleWidget() via fastFacts()',
    /cachedBoard\(w\.board\)/.test(wpSrc) && /fastFacts\(/.test(wpSrc) && /useFollowedFacts\(/.test(wpSrc))
  assert('perf: WidgetPage back pill returns to ALL when entryFrom() === "all" (#693)',
    /entryFrom\(\)/.test(wpSrc) && /origin === 'all'/.test(wpSrc) && /onBack/.test(wpSrc))

  const vtSrc = readFileSync('src/site/viewTransition.ts', 'utf8')
  assert('perf: viewTransition resolves synchronously when target is already in DOM (no 16 ms polling)',
    /const hit = find\(\)/.test(vtSrc) && /MutationObserver/.test(vtSrc))

  const histSrc = readFileSync('src/site/history.ts', 'utf8')
  assert('perf: history tracks navigation origin (from) without clobbering scroll y',
    /export const entryFrom/.test(histSrc) && /from\?: NavOrigin/.test(histSrc))

  // ── Forced reflow, scroll lock, ALL rows, blog deferral, and bundle hygiene ─────────────
  const lockSrc = readFileSync('src/site/scroll-lock.ts', 'utf8')
  assert('perf: scroll-lock skips body layout read when scrollbar gutter is 0 and caches dimmed()',
    /gutter > 0/.test(lockSrc) && /dimmedCache/.test(lockSrc))

  const dotNameSrc = readFileSync('src/components/DotName.tsx', 'utf8')
  assert('perf: DotName avoids synchronous clientWidth reads inside useLayoutEffect',
    !/\buseLayoutEffect\s*\(/.test(dotNameSrc) && /contentRect\.width/.test(dotNameSrc))

  const pickerSrc = readFileSync('src/components/BoardPicker.tsx', 'utf8')
  assert('perf: BoardPicker defers strip width check off desktop mount',
    /matchMedia\('\(max-width: 760px\)/.test(pickerSrc) && /requestAnimationFrame/.test(pickerSrc))

  const canvasSrc = readFileSync('src/components/DotCanvas.tsx', 'utf8')
  const backingFn = /function useBackingScale[\s\S]*?\n\}/.exec(canvasSrc)?.[0] ?? ''
  assert('perf: DotCanvas backing scale initializes from DPR and reads ResizeObserver contentRect',
    /devicePixelRatio/.test(backingFn) && /contentRect\.width/.test(backingFn) && !/useLayoutEffect/.test(backingFn))

  const rowSrc = readFileSync('src/components/CardRow.tsx', 'utf8')
  assert('perf: CardRow mounts menu wiring only while open and has no mount useLayoutEffect',
    !/\buseLayoutEffect\s*\(/.test(rowSrc) && /function CardRowMenu/.test(rowSrc) && /useMenuPanel/.test(rowSrc))

  const dotTitleSrc = readFileSync('src/essay/ui/DotTitle.tsx', 'utf8')
  const docSrc = readFileSync('src/blog/Doc.tsx', 'utf8')
  assert('perf: blog defers offscreen DotTitle sampling and Code syntax highlighting via IntersectionObserver',
    /IntersectionObserver/.test(dotTitleSrc) && /aspectRatio/.test(dotTitleSrc) && /IntersectionObserver/.test(docSrc))

  const metaSrc = readFileSync('src/site/meta.ts', 'utf8')
  const sizeSrc = readFileSync('scripts/site/size.ts', 'utf8')
  assert('perf: widget-meta and card-kind stay split out of first-load src/site/meta.ts',
    !/card-kind/.test(metaSrc) && /'src\/site\/card-kind\.ts'/.test(sizeSrc) && /'src\/site\/widget-meta\.ts'/.test(sizeSrc))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('interaction-perf')
  await interactionPerfChecks(assert)
  done('interaction-perf: all checks passed')
}
