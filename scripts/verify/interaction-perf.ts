/**
 * The palette, the shell and a card open without loading every board chunk (#683, #693), for `pnpm verify`.
 * On its own: `node_modules/.bin/tsx scripts/verify/interaction-perf.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boardOfCard, cardBoardOf, PALETTE_GROUP_ORDER, paletteItems, resetPaletteCache, sortedPaletteItems, warmPaletteItems } from '../../src/components/palette/api'
import { navStart, navStep } from '../../src/components/palette/nav'
import { warmComponent } from '../../src/hooks/warmComponent'
import { flag, setFlag } from '../../src/site/flags'
import { lockScroll } from '../../src/site/scroll-lock'
import { catalog } from '../../src/widgets/catalog'
import { boardIds, cachedBoard, findPreset, loadBoard } from '../../src/widgets/manifest'
import { checker, type Assert } from '../lib/check'

/** An arrow pressed before the palette's full list mounts still moves the row (#726). */
function checkPaletteNavReplay(assert: Assert) {
  assert('interaction: a palette opened with no key starts on the first row', navStart([], 60) === 0)
  assert('interaction: an early ArrowDown starts the palette on the second row', navStart(['ArrowDown'], 60) === 1, String(navStart(['ArrowDown'], 60)))
  assert('interaction: an early ArrowUp wraps to the last row', navStart(['ArrowUp'], 60) === 59, String(navStart(['ArrowUp'], 60)))
  assert('interaction: two early ArrowDowns start on the third row', navStart(['ArrowDown', 'ArrowDown'], 60) === 2)
  assert('interaction: the palette step leaves other keys alone and never goes below 0', navStep('Enter', false, 3, 60) === null && navStep('PageDown', false, 0, 0) === 0 && navStep('End', true, 0, 0) === 0)
}

async function checkWarmComponent(assert: Assert) {
  let loads = 0
  const Dummy = () => null
  const ok = warmComponent(async () => { loads++; return Dummy })
  assert('interaction: warmComponent starts null before warming', ok.get() === null)
  const [a, b] = await Promise.all([ok.warm(), ok.warm()])
  assert('interaction: warmComponent deduplicates concurrent loads and caches synchronously', a === Dummy && b === Dummy && ok.get() === Dummy && loads === 1, `loads=${loads}`)

  let tries = 0
  const flaky = warmComponent(async () => {
    tries++
    if (tries === 1) throw new Error('offline')
    return Dummy
  })
  let threw = false
  try { await flaky.warm() } catch { threw = true }
  const recovered = await flaky.warm()
  assert('interaction: warmComponent clears failed load so next open retries', threw && recovered === Dummy && flaky.get() === Dummy && tries === 2, `tries=${tries}`)
}

async function checkWarmPaletteSliced(assert: Assert) {
  resetPaletteCache()
  let yields = 0
  let ranSync = true
  const p = warmPaletteItems(async () => {
    yields++
    await Promise.resolve()
    ranSync = false
  })
  assert('interaction: warmPaletteItems returns a Promise and yields before doing work', p instanceof Promise && yields === 1 && ranSync, `yields=${yields} ranSync=${ranSync}`)
  await p
  const minYields = Math.ceil(catalog.length / 50) + 1
  assert('interaction: warmPaletteItems builds the index across yielded slices instead of one synchronous pass', !ranSync && yields >= minYields, `yields=${yields} min=${minYields}`)
  const a = sortedPaletteItems(undefined, false)
  const b = sortedPaletteItems(undefined, false)
  assert('interaction: warmPaletteItems populates the sorted palette cache for O(1) opens', a === b && a.length >= catalog.length, `len=${a.length}`)
}

function checkSortedPaletteCache(assert: Assert) {
  for (const [hovered, pro] of [[undefined, false], [undefined, true], ['timer', false], ['timer', true]] as const) {
    const expected = paletteItems(hovered, pro)
      .filter(item => pro || !item.pro)
      .map((item, i) => ({ item, i }))
      .sort((a, b) => PALETTE_GROUP_ORDER[a.item.group] - PALETTE_GROUP_ORDER[b.item.group] || a.i - b.i)
      .map(x => x.item)
    const got = sortedPaletteItems(hovered, pro)
    const same = got.length === expected.length && got.every((it, i) => it.id === expected[i].id && it.text === expected[i].text && it.group === expected[i].group)
    assert(`interaction: sortedPaletteItems(${hovered ?? 'none'}, pro=${pro}) matches unsorted reference`, same, `${got.length} vs ${expected.length}`)
  }
  const first = sortedPaletteItems(undefined, false)
  const second = sortedPaletteItems(undefined, false)
  assert('interaction: sortedPaletteItems caches the default sorted list across opens', first === second)

  const wasSplit = flag('split')
  setFlag('split', !wasSplit)
  try {
    const flipped = sortedPaletteItems(undefined, false)
    assert('interaction: sortedPaletteItems invalidates when a release flag changes', flipped !== first)
  } finally {
    setFlag('split', wasSplit)
  }
}

function checkScrollLockNoReflow(assert: Assert) {
  const g = globalThis as unknown as Record<string, unknown>
  const prevDoc = g.document, prevInner = g.innerWidth, prevCss = g.CSS, prevGcs = g.getComputedStyle
  let rects = 0, appends = 0
  const attrs = new Map<string, string>()
  const rootStyle: Record<string, string> = {}
  let bodyWidth = 1280
  const root = {
    dataset: { scheme: 'dark', contrast: '' },
    style: rootStyle,
    setAttribute(k: string, v: string) { attrs.set(k, v) },
    removeAttribute(k: string) { attrs.delete(k) },
  }
  g.document = {
    documentElement: root,
    body: {
      getBoundingClientRect() { rects++; return { width: bodyWidth } },
      append() { appends++ },
    },
    createElement() { return { style: {}, remove() {} } },
  }
  g.CSS = { supports: () => true }
  g.getComputedStyle = (el: unknown) => el === root
    ? { getPropertyValue: (p: string) => (p === '--scrim' ? 'rgba(0, 0, 0, 0.55)' : '') }
    : { backgroundColor: 'rgb(7, 8, 9)' }
  try {
    // 1) overlay scrollbar / headless (gutter = 0): one width read, zero post-attribute reflow, zero body append
    g.innerWidth = 1280; bodyWidth = 1280; rects = 0; appends = 0
    const u1 = lockScroll({ scrim: true })
    assert('interaction: scroll-lock with no scrollbar skips post-lock reflow and body probe', rects === 1 && appends === 0 && attrs.has('data-scroll-lock') && !rootStyle.backgroundColor, `rects=${rects} appends=${appends}`)
    u1()

    // 2) classic desktop scrollbar where scrollbar-gutter: stable holds: caches dropsGutter=false so warm open does 1 read and tints root without appending a probe node
    g.innerWidth = 1280; bodyWidth = 1265; rects = 0; appends = 0
    const u2 = lockScroll({ scrim: true })
    const coldRects = rects, coldTint = rootStyle.backgroundColor
    u2()
    rects = 0; appends = 0
    const u3 = lockScroll({ scrim: true })
    assert('interaction: scroll-lock with stable gutter skips post-lock reflow on warm opens and blends --scrim without body DOM mutation',
      coldRects === 2 && rects === 1 && appends === 0 && coldTint === 'rgb(3, 4, 4)' && rootStyle.backgroundColor === 'rgb(3, 4, 4)',
      `coldRects=${coldRects} warmRects=${rects} appends=${appends} tint=${rootStyle.backgroundColor}`)
    u3()
    assert('interaction: scroll-lock restores root styles on release', !attrs.has('data-scroll-lock') && rootStyle.backgroundColor === '')
  } finally {
    if (prevDoc === undefined) delete g.document; else g.document = prevDoc
    if (prevInner === undefined) delete g.innerWidth; else g.innerWidth = prevInner
    if (prevCss === undefined) delete g.CSS; else g.CSS = prevCss
    if (prevGcs === undefined) delete g.getComputedStyle; else g.getComputedStyle = prevGcs
  }
}

function checkMenuSourceInvariants(assert: Assert) {
  const app = readFileSync('src/App.tsx', 'utf8')
  const cmd = readFileSync('src/components/palette/CommandLayer.tsx', 'utf8')
  const themeBtn = readFileSync('src/components/theme/ThemeButton.tsx', 'utf8')
  const toolsCss = readFileSync('src/components/layer/tools.css', 'utf8')
  const browseCss = readFileSync('src/components/browse/Browse.css', 'utf8')
  assert('interaction: CommandLayer avoids React.lazy/Suspense fallback throttle on its panels', !/\blazy\s*\(/.test(cmd) && !/<Suspense\b/.test(cmd))
  assert('interaction: CommandLayer does not call warmPaletteItems synchronously inside the Palette chunk loader', !/import\(['"]\.\/Palette['"]\)\.then\([^)]*warmPaletteItems/.test(cmd))
  assert('interaction: CommandLayer staggers idle panel warming across scheduleIdle callbacks', /scheduleIdle\(/.test(cmd) && !/useEffect\(\(\)\s*=>\s*\{\s*void palettePanel\.warm\(\)/.test(cmd))
  assert('interaction: CommandLayer warms HelpSheet on idle through prefetching', /prefetching\(helpPanel\.warm\)/.test(cmd))
  assert('interaction: CommandLayer opens top-bar command menu and help sheet on mouse pointerdown', /onPointerDown=\{e => openOnDown\(e, /.test(cmd))
  const pal = readFileSync('src/components/palette/Palette.tsx', 'utf8')
  const help = readFileSync('src/components/palette/HelpSheet.tsx', 'utf8')
  assert('interaction: Palette and HelpSheet open without showModal full-document inert restyles', /useModal\(onClose,\s*\{\s*modal:\s*false\b/.test(pal) && /modal=\{false\}/.test(help))
  assert('interaction: App staggers idle CommandLayer and BoardSheet warming across scheduleIdle callbacks', /scheduleIdle\(/.test(app) && !/void boardSheet\.warm\(\)[^;\n]*\n\s*if\s*\(!loaded\)\s*void commandLayer\.warm/.test(app))
  assert('interaction: dock-help warms immediately on pointer/focus without 60 ms intent dwell', !/intent\s*\(\s*loadHelp/.test(cmd))
  // a hover warms the palette again after a Pro switch: warmPaletteItems() keeps its own cache key, no once-only flag skips it (#726)
  assert('interaction: the palette hover warm has no once-only flag', /const warmPalette = \(\) => \{\s*palettePanel\.prefetch\(\)\s*void warmPaletteItems\(\)/.test(cmd) && !/paletteWarmed/.test(cmd))
  assert('interaction: ThemeButton avoids React.lazy/Suspense fallback throttle', !/\blazy\s*\(/.test(themeBtn) && !/<Suspense\b/.test(themeBtn))
  assert('interaction: tools.css has no global html:has() modal watcher', !/html:has\(/.test(toolsCss))
  // ALL's one display lock is the whole slot's, sized exactly (#707, scripts/verify/all-rows.ts): a guessed slot size
  // moved the layout (layout probe, #705) and a lock on the row alone doubled the frames dropped while scrolling ALL at
  // 4x CPU (perf-ab scroll, 769 to 1649), so neither returns
  const locks = [...browseCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*content-visibility:\s*auto/g)].map(m => m[1].trim())
  // a category page (#794) locks its whole slots the same way, one level down
  assert('interaction: ALL and a category page lock only whole slots, never a row, and with no guessed size', locks.length === 2
    && /^\.browse > \.browse-grid > \.browse-item:nth-child\(n \+ \d+\)$/.test(locks[0]) && locks[1] === '.category-sub > .browse-grid > .browse-item'
    && !/dot-card-row\s*\{[^}]*content-visibility/.test(browseCss) && !/browse-item--far/.test(browseCss), locks.join(' | '))
  // a warm ahead of an open (idle, hover, focus, a bare modifier) is quiet: on a stale deploy its missing chunk must not
  // reload the page under a hover (src/site/stale-deploy.ts); only a panel that really opens calls warm() for real
  const warmCalls = ['src/App.tsx', 'src/components/palette/CommandLayer.tsx', 'src/components/theme/ThemeButton.tsx', 'src/site/bar/BarTheme.tsx']
    .flatMap(f => [...readFileSync(f, 'utf8').matchAll(/(prefetching\()?\w+\.warm\(\)/g)].filter(m => !m[1] && !/woken \? \w+\.warm\(\)/.test(readFileSync(f, 'utf8').slice(Math.max(0, m.index! - 9), m.index! + m[0].length))).map(() => f))
  assert('interaction: speculative panel warms go through prefetching', warmCalls.length === 0, warmCalls.join(', '))
  const warmSrc = readFileSync('src/hooks/warmComponent.ts', 'utf8')
  assert('interaction: a waiting panel hears a later successful load', /waiting\.forEach\(/.test(warmSrc) && /waiting\.add\(/.test(warmSrc) && /waiting\.delete\(/.test(warmSrc))
  const apiSrc = readFileSync('src/components/palette/api.ts', 'utf8')
  assert('interaction: warmPaletteItems clears the promise it holds', /const held[^\n]*=\s*run\.finally\(\(\) => \{ if \(warming === held\)/.test(apiSrc))
  const lockSrc = readFileSync('src/site/scroll-lock.ts', 'utf8')
  assert('interaction: the sheet tint cache keys on the accent and a custom hue', /dataset\.accent/.test(lockSrc) && /theme-custom/.test(lockSrc))
}

/** The palette's idle style warm-up reads no layout (#794): a forced layout there laid out a category page mid-build. */
function checkWarmNoLayout(assert: Assert) {
  const src = readFileSync('src/components/palette/viewCache.ts', 'utf8')
  const body = /export function warmDialogStyles\(\)[^{]*\{([\s\S]*?)\n\}/.exec(src)?.[1] ?? ''
  const reads = body.match(/\b(offset(Height|Width|Top|Left|Parent)|client(Height|Width)|scroll(Height|Width)|getBoundingClientRect|getClientRects|getComputedStyle|innerText|scroll(Top|Left)|client(Top|Left))\b/g) ?? []
  assert('interaction: the palette\'s idle style warm-up forces no layout', body.length > 0 && !reads.length, reads.join(', ') || (body ? '' : 'warmDialogStyles not found'))
}

/** The warm-up host holds a `.pal-backdrop` and a `.help-sheet` for two frames; a key in them must not count as an
 *  open overlay, or `?`, `T`, card and game keys are dropped while it is up (#839 review). */
function checkWarmNotOverlay(assert: Assert) {
  const files = ['src/components/editor/Editor.tsx', 'src/components/widget/heldKeys.ts', 'src/components/widget/WidgetPage.tsx', 'src/components/palette/CommandLayer.tsx']
  const bad: string[] = []
  for (const f of files)
    for (const m of readFileSync(f, 'utf8').matchAll(/document\.querySelector\('([^']*\.pal-(?:backdrop|shell)[^']*)'\)/g))
      if (!m[1].includes(':not(.warm-probe *)') && !m[1].includes(':modal')) bad.push(`${f}: ${m[1]}`)
  assert('interaction: overlay checks skip the palette\'s style warm-up host', !bad.length, bad.join('; '))
}

export async function interactionPerfChecks(assert: Assert) {
  checkWarmNoLayout(assert)
  checkWarmNotOverlay(assert)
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

  // #683 menu open latency invariants: no Suspense fallback throttle, sliced idle warm-up, cached palette index, zero-reflow scroll lock, no html:has()
  checkPaletteNavReplay(assert)
  await checkWarmComponent(assert)
  await checkWarmPaletteSliced(assert)
  checkSortedPaletteCache(assert)
  checkScrollLockNoReflow(assert)
  checkMenuSourceInvariants(assert)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('interaction-perf')
  await interactionPerfChecks(assert)
  done('interaction-perf: all checks passed')
}
