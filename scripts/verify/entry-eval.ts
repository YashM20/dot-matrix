/**
 * Entry module evaluation guards for `pnpm verify` (#794): keeps cold-load evaluation of `src/main.tsx` free of forced
 * style recalculations, eager table/store builds, synchronous chunk preloads, and non-card-page chrome.
 * On its own: `tsx scripts/verify/entry-eval.ts`.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript6'
import { checker, type Assert } from '../lib/check'

const ROOT = process.cwd()

function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return null
  if (spec.endsWith('.css')) return null
  const base = spec.startsWith('@/') ? join(ROOT, 'src', spec.slice(2)) : resolve(dirname(from), spec)
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand
  }
  return null
}

/** Static value-import closure from `entry` (skips type-only imports and dynamic `import()`). */
function entryGraph(entry: string): string[] {
  const seen = new Set<string>(), out: string[] = []
  const walk = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const ic = stmt.importClause
        const hasValue = !ic || !!ic.name || (!!ic.namedBindings && (ts.isNamespaceImport(ic.namedBindings) || ic.namedBindings.elements.some(e => !e.isTypeOnly)))
        if (hasValue) { const next = resolveLocal(file, stmt.moduleSpecifier.text); if (next) walk(next) }
      } else if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const next = resolveLocal(file, stmt.moduleSpecifier.text)
        if (next) walk(next)
      }
    }
    out.push(file)
  }
  walk(resolve(ROOT, entry))
  return out
}

/** Calls made synchronously at module top level (never descends into function/arrow/method/class bodies). */
function topLevelCalls(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const calls: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isCallExpression(node)) calls.push(node.expression.getText(sf))
    else if (ts.isNewExpression(node)) calls.push(`new ${node.expression.getText(sf)}`)
    ts.forEachChild(node, visit)
  }
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isModuleDeclaration(stmt)) continue
    visit(stmt)
  }
  return calls
}

const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/')

export async function entryEvalChecks(assert: Assert) {
  const files = entryGraph('src/main.tsx')
  const rels = new Set(files.map(rel))

  // 1) Code a cold card page does not run stays out of the entry static import graph
  const unwanted = ['src/components/CardRow.tsx', 'src/hooks/useMinuteTick.ts', 'src/components/DotWidget.tsx', 'src/widgets/fresh.ts', 'src/components/copyLink.ts', 'src/site/theme/share.ts']
  const present = unwanted.filter(f => rels.has(f))
  assert('entry-eval: card-row, minute-tick, DotWidget, fresh tags and share-link helpers stay out of the main entry graph', !present.length, present.join(', '))

  // 2) No synchronous heavy or style-forcing calls at top level across the entry graph
  const BANNED = new Set(['getComputedStyle', 'bayerTable', 'releaseOf', 'new RegExp', 'metas', 'createRoot', 'prefetchBoard', 'startBrowse', 'startBoard', 'urlView'])
  const hits: string[] = []
  for (const f of files) {
    for (const c of topLevelCalls(f)) {
      if (BANNED.has(c) || c.endsWith('.getComputedStyle')) hits.push(`${rel(f)}: ${c}`)
    }
  }
  assert('entry-eval: no module in the main entry graph runs getComputedStyle, bayerTable, releaseOf, RegExp, createRoot or route prefetches at top level', !hits.length, hits.join('; '))

  // 3) theme.ts guards meta.content writes so unchanged boot values never schedule a second style recalc
  const themeSrc = readFileSync('src/site/theme/theme.ts', 'utf8')
  assert('entry-eval: theme.ts only writes meta[name=color-scheme] and meta[name=theme-color] when their content changed',
    /cs\.content !== s\.resolved/.test(themeSrc) && /tc\.content !== bg/.test(themeSrc))

  // 4) Dynamic check: flags, trending and skins read no localStorage at import time, and still work on first read
  const g = globalThis as Record<string, unknown>
  const keep = { window: g.window, document: g.document, location: g.location, localStorage: g.localStorage, getComputedStyle: g.getComputedStyle, matchMedia: g.matchMedia, setTimeout: g.setTimeout }
  let reads = 0, gcsCalls = 0
  const store = new Map<string, string>([['dot480:flags', JSON.stringify({ make: true })], ['dot480:trending', JSON.stringify({ at: Date.now(), t: ['timer'] })], ['dot480:skin', 'crt']])
  const dataset: Record<string, string> = { scheme: 'dark', accent: 'signal' }
  const timers: (() => void)[] = []
  const metaEls: Record<string, { content: string }> = { 'color-scheme': { content: 'dark' }, 'theme-color': { content: '#070809' } }
  g.window = { localStorage: { getItem: (k: string) => { reads++; return store.get(k) ?? null }, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: '?flags=xray', pathname: '/', href: 'https://example.test/?flags=xray' } }
  g.localStorage = (g.window as { localStorage: Storage }).localStorage
  g.location = (g.window as { location: Location }).location
  g.matchMedia = (g.window as { matchMedia: Window['matchMedia'] }).matchMedia
  g.getComputedStyle = () => { gcsCalls++; return { getPropertyValue: () => '#070809', color: '' } }
  g.document = {
    documentElement: { dataset, classList: { add() {}, remove() {}, toggle() {} } },
    querySelector: (sel: string) => { const m = /meta\[name=([^\]]+)\]/.exec(sel); return m ? metaEls[m[1]] ?? null : null },
    getElementById: () => null,
    prerendering: false,
  }
  g.setTimeout = ((fn: () => void) => { timers.push(fn); return timers.length }) as unknown as typeof setTimeout
  const bust = Date.now()
  try {
    reads = 0
    const flagsMod = await import(`../../src/site/flags.ts?ee=${bust}`) as typeof import('../../src/site/flags')
    const flagsReadsAtLoad = reads
    const makeVal = flagsMod.flag('make'), xrayVal = flagsMod.flag('xray')
    assert('entry-eval: flags reads no localStorage at import, resolves lazily on first read, and ignores URL flags',
      flagsReadsAtLoad === 0 && reads > 0 && makeVal === true && xrayVal === false, `atLoad=${flagsReadsAtLoad}, reads=${reads}, make=${makeVal}, xray=${xrayVal}`)

    reads = 0
    const trendMod = await import(`../../src/site/trending.ts?ee=${bust}`) as typeof import('../../src/site/trending')
    const trendReadsAtLoad = reads
    const trendList = trendMod.trendingCards()
    assert('entry-eval: trending reads no localStorage at import and resolves lazily on first read',
      trendReadsAtLoad === 0 && reads > 0 && trendList[0] === 'timer', `atLoad=${trendReadsAtLoad}, list=${trendList.join(',')}`)

    reads = 0
    const skinMod = await import(`../../src/components/skins/store.ts?ee=${bust}`) as typeof import('../../src/components/skins/store')
    const skinReadsAtLoad = reads
    const skinVal = skinMod.getSkin()
    assert('entry-eval: skins store reads no localStorage at import and resolves lazily on first read',
      skinReadsAtLoad === 0 && reads > 0 && skinVal === 'crt', `atLoad=${skinReadsAtLoad}, skin=${skinVal}`)

    // motion.ts: no override stored -> zero synchronous dataset.motion mutation at import; the timer's check writes
    // nothing either with no reduce asked (the CSS's media fallback already shows full motion, root-restyle.ts)
    delete dataset.motion
    timers.length = 0
    await import(`../../src/site/motion.ts?ee=${bust}`)
    const motionAtLoad = dataset.motion
    for (const fn of timers.splice(0)) fn()
    const motionAfterTimer = dataset.motion
    assert('entry-eval: motion skips synchronous data-motion write when no override is stored and checks on the next task',
      motionAtLoad === undefined && motionAfterTimer === undefined, `atLoad=${String(motionAtLoad)}, after=${String(motionAfterTimer)}`)

    // motion.ts with a saved override -> writes data-motion synchronously before first paint
    delete dataset.motion
    store.set('dot480:motion', 'on')
    await import(`../../src/site/motion.ts?ee=${bust + 1}`)
    assert('entry-eval: motion writes data-motion synchronously when a saved override exists', dataset.motion === 'reduce', String(dataset.motion))
    store.delete('dot480:motion')

    // theme.ts: no synchronous getComputedStyle during import when boot attributes already match
    gcsCalls = 0
    timers.length = 0
    await import(`../../src/site/theme/theme.ts?ee=${bust}`)
    const gcsAtLoad = gcsCalls
    for (const fn of timers.splice(0)) fn()
    assert('entry-eval: theme.ts calls no getComputedStyle at module evaluation and refreshes metas on the next task',
      gcsAtLoad === 0 && gcsCalls > 0, `atLoad=${gcsAtLoad}, after=${gcsCalls}`)
  } finally {
    for (const [k, v] of Object.entries(keep)) if (v === undefined) delete g[k]; else g[k] = v
  }

  // 5) Lazy engine tables still return exact data and keep bitmapFont's prototype contract
  const { bitmapFont } = await import(`../../src/engine/fields/bitmapFont.ts?ee=${bust}`) as typeof import('../../src/engine/fields/bitmapFont')
  const { heroCovers, heroRows, heroWidth } = await import(`../../src/engine/fields/heroFaces.ts?ee=${bust}`) as typeof import('../../src/engine/fields/heroFaces')
  const { masks } = await import(`../../src/engine/motion/masks.ts?ee=${bust}`) as typeof import('../../src/engine/motion/masks')
  assert('entry-eval: lazy bitmapFont keeps Object.prototype, Object.hasOwn and 5x7 decoding',
    Object.getPrototypeOf(bitmapFont) === Object.prototype && Object.hasOwn(bitmapFont, 'A') && !Object.hasOwn(bitmapFont, '~') && '+' in bitmapFont && bitmapFont.A.length === 7 && bitmapFont.A[0].length === 5)
  assert('entry-eval: lazy heroFaces covers numerals and decodes 14-row glyphs',
    heroCovers('twin', '12:48') && !heroCovers('twin', 'AB') && heroRows('twin', '12').length === 14 && heroWidth('fine', '9') === 8)
  assert('entry-eval: lazy Bayer mask matches bayerTable(3)', Math.abs(masks.bayer(0, 0, 8, 8) - 0.5 / 64) < 1e-6)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('entry-eval')
  await entryEvalChecks(assert)
  done('entry-eval: all checks passed')
}
