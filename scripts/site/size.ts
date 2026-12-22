/**
 * First-load JS budget (docs/WEB-PLAN.md §1: ≤ 150 kB gz). Follows the entry chunk's static imports in
 * `dist/` (what the browser must fetch before the default board can paint; `import()` chunks excluded)
 * and sums their gzip sizes. `--board <id>` adds that board's lazy chunk closure (a deep link's first load).
 *
 *   npx tsx scripts/site/size.ts                 → entry + static imports
 *   npx tsx scripts/site/size.ts --board mosaic  → plus the mosaic chunk
 *   npx tsx scripts/site/size.ts --worker        → also the sample worker: its initial load (`sampleWorker-*.js` and
 *                                                  its static imports) and, per board, the chunks a card's first
 *                                                  request adds (the worker loads one board chunk at a time)
 *   npx tsx scripts/site/size.ts --check         → exit 1 over budget (the 150 kB backstop), a warning past 146 kB
 *   npx tsx scripts/site/size.ts --page widget/timer  → the hints of that built page (`dist/<page>/index.html`), e.g. a
 *                                                  widget page's card-page and board chunks (#540)
 *   npx tsx scripts/site/size.ts --modules 40    → also the 40 biggest first-load source modules (default 30), from the
 *                                                  build's module report (size-modules.ts); CI prints them every build
 *
 * The page's cold-load hints (#348, scripts/site/preload.ts: `<link rel="modulepreload">` for lazy chunks the page is
 * sure to need) print on their own line and stay out of the budget: those chunks were fetched on every cold load before
 * the hints too, one round trip later, so the hints move bytes earlier without adding any. `--board` already counts
 * its board's chunk, so a board page's hints add nothing there.
 *
 * Delta gates (docs/LIVING-MATTER-PLAN.md §6, the first-load ledger): a change is gated on its growth against
 * the build before it, not on the absolute number. Give the base as another build (`--against <dist dir>`) or as
 * the ledger's running totals (`--base <kB>`, `--worker-base <kB>`); `--delta <kB>` / `--worker-delta <kB>` is the
 * change's ledger row (negative for a cut). With `--check`, a Δ above its row fails. `--dist <dir>` measures
 * another build than `dist/`.
 *
 *   npx tsx scripts/site/size.ts --worker --against ../base/dist --delta 0.02 --worker-delta 0.05 --check
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { SIZE_MODULES, type ModuleReport } from './size-modules'
import { INPUT_LAYER_CHUNKS, INPUT_LAYER_MODULES } from './input-layer'
import { releases } from '../../src/changelog'
import { compareVersions, tagSince } from '../../src/widgets/fresh'
import { ADDED, UPDATED } from '../../src/widgets/freshReleases'

const BUDGET_KB = 150
/** Past this the check warns without failing (#785): the room under the budget is there to be used, and this line says when it is going. */
const WARN_KB = 146
/** The render-blocking stylesheet's budget, kB gz (#794: 19.8 before the CSS diet, 15.7 after it, 14.2 after round 2's
 * Tailwind preflight only, so about half a kB of room). */
const CSS_BUDGET_KB = 14.8
/** Rules that load with the lazy part that draws them (#794), by a selector only they have: the layer
 * (src/components/layer/), ABOUT and its changelog, the DOTS code box and the board grid (src/components/Board.css).
 * One of them in the first-load sheet means its CSS import moved back into first load. */
const LAZY_CSS = ['.pal-shell-log', '.sheet-rest', '.tools-grid', '.xr-time-label', '.log-release', '.about-keys', '.dw-mirror', '.board-grid[data-density']
const args = process.argv.slice(2)
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const num = (name: string) => { const v = opt(name); if (v === undefined) return undefined; const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${name} wants a number in kB, got "${v}"`); return n }

/** First-load closure (and the worker's initial load) of one build. */
function measure(dist: string, board?: string, page?: string) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8'), assets = join(dist, 'assets')
  const entry = /<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1]
  if (!entry) throw new Error(`no entry script in ${dist}/index.html (run pnpm build first)`)
  const gz = (file: string) => gzipSync(readFileSync(join(assets, file)), { level: 9 }).length
  /** Static imports only: `from"./x.js"` and bare `import"./x.js"`, never `import("./x.js")`. */
  const staticImports = (file: string) => [...readFileSync(join(assets, file), 'utf8').matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map(m => m[1])
  /** `roots` and everything they import statically, minus `skip`. */
  const closure = (roots: string[], skip: ReadonlySet<string> = new Set()) => {
    const seen = new Set<string>(), stack = [...roots]
    while (stack.length) { const f = stack.pop()!; if (!seen.has(f) && !skip.has(f)) { seen.add(f); stack.push(...staticImports(f)) } }
    return seen
  }
  const kbOf = (set: Iterable<string>) => [...set].reduce((s, f) => s + gz(f), 0) / 1024
  const all = readdirSync(assets)
  const roots = [entry]
  if (board) {
    const chunk = all.find(f => f.startsWith(`${board}-`) && f.endsWith('.js'))
    if (chunk) roots.push(chunk); else console.log(`(no separate chunk for ${board}: it ships in the entry)`)
  }
  const files = [...closure(roots)].sort().map(f => ({ f, kb: gz(f) / 1024 }))
  // the page's cold-load hints beyond that closure (the board page's own HTML for --board, any built page for --page)
  const pageFile = page ? join(dist, page, 'index.html') : board ? join(dist, board, 'index.html') : ''
  if (page && !existsSync(pageFile)) throw new Error(`--page ${page}: no ${pageFile}`)
  const pageHtml = pageFile && existsSync(pageFile) ? readFileSync(pageFile, 'utf8') : html
  const inClosure = new Set(files.map(x => x.f))
  const hints = [...pageHtml.slice(0, pageHtml.indexOf('</head>')).matchAll(/<link rel="modulepreload"[^>]*href="\/assets\/([^"]+\.js)"/g)].map(m => m[1]).filter(f => !inClosure.has(f))
  // the sample worker: what loads before it answers, then per board what one card's first request adds
  const worker = all.find(f => /^sampleWorker-.*\.js$/.test(f))
  const workerInit = worker ? closure([worker]) : new Set<string>()
  const workerChunks = all.filter(f => /^(sampleWorker|wk)-.*\.js$/.test(f))
  // a board chunk is one the worker's own code `import()`s (the manifest's loaders); names alone can clash (board
  // `sim` and `engine/sim`)
  const lazy = new Set([...workerInit].flatMap(f => [...readFileSync(join(assets, f), 'utf8').matchAll(/import\(\s*[`"']\.\/([^`"']+\.js)[`"']\s*\)/g)].map(m => m[1])))
  const workerBoards = boardModules().map(({ id, name }) => {
    const chunk = all.find(f => lazy.has(f) && new RegExp(`^wk-${name}-[\\w-]{8}\\.js$`).test(f))
    return { id, chunk, kb: chunk ? kbOf(closure([chunk], workerInit)) : NaN }
  })
  const css = [...html.matchAll(/href="\/assets\/([^"]+\.css)"/g)].map(m => m[1])
  // the render-blocking stylesheet: what the first style pass parses before any script runs (#794)
  const sheets = [...html.slice(0, html.indexOf('</head>')).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*href="\/assets\/([^"]+\.css)"/g)].map(m => m[1])
  const sheetText = sheets.map(f => readFileSync(join(assets, f), 'utf8')).join('\n')
  return {
    sheets, sheetText, sheetKb: sheets.reduce((s, f) => s + gz(f), 0) / 1024, sheetRawKb: sheetText.length / 1024,
    files, total: files.reduce((s, x) => s + x.kb, 0), hints, hintsKb: kbOf(hints), cssKb: css.reduce((s, f) => s + gz(f), 0) / 1024,
    worker, workerKb: worker ? kbOf(workerInit) : NaN, workerInit: [...workerInit], workerBoards,
    workerAllKb: kbOf(workerChunks), workerChunks, read: (f: string) => readFileSync(join(assets, f), 'utf8'),
  }
}
/** Each board's module basename (`manifest.ts` `load`), or its worker stub's (`vite.config.ts` `mainThreadOnly`). */
function boardModules() {
  const stubs = new Map([...readFileSync('vite.config.ts', 'utf8').matchAll(/'(\/boards\/[\w/-]+)':\s*'[^']*\/([\w-]+)\.ts'/g)].map(m => [m[1], m[2]]))
  return [...readFileSync('src/widgets/manifest.ts', 'utf8').matchAll(/\{ id: '([\w-]+)'.*?import\('\.(\/boards\/[\w/-]+)'\)/g)]
    .map(m => ({ id: m[1], name: stubs.get(m[2]) ?? m[2].split('/').pop()! }))
}

const dist = opt('--dist') ?? 'dist', board = opt('--board'), page = opt('--page'), showWorker = args.includes('--worker'), check = args.includes('--check')
const m = measure(dist, board, page)
for (const { f, kb } of m.files) console.log(`  ${f.padEnd(40)} ${kb.toFixed(2)} kB gz`)
console.log(`first-load JS${board ? ` (${board})` : ''}: ${m.total.toFixed(2)} kB gz in ${m.files.length} file(s), budget ${BUDGET_KB}; CSS ${m.cssKb.toFixed(2)} kB gz`)
if (m.hints.length) {
  for (const f of m.hints) console.log(`  + ${f.padEnd(38)} ${(gzipSync(m.read(f), { level: 9 }).length / 1024).toFixed(2)} kB gz`)
  console.log(`cold-load hints (#348)${page ? ` on /${page}/` : ''}: +${m.hintsKb.toFixed(2)} kB gz in ${m.hints.length} file(s), fetched beside first load (${(m.total + m.hintsKb).toFixed(2)} kB gz together); not in the budget, they loaded one round trip later before`)
}
// which source modules make up first load: each module's own gzip size, scaled so a chunk's modules add up to its real
// gzip size. Needs this build's module report (absent for a `--dist` build made elsewhere: then nothing prints).
const report = existsSync(SIZE_MODULES) ? JSON.parse(readFileSync(SIZE_MODULES, 'utf8')) as ModuleReport : undefined
if (args.includes('--modules') && report) {
  const rows = m.files.flatMap(({ f, kb }) => {
    const mods = Object.entries(report[f] ?? {}), sum = mods.reduce((s, [, x]) => s + x.gz, 0)
    return mods.map(([name, x]) => ({ name, f, kb: sum ? kb * x.gz / sum : 0 }))
  }).sort((a, b) => b.kb - a.kb)
  const n = Number(opt('--modules')) || 30
  if (rows.length) console.log(`biggest first-load modules (${Math.min(n, rows.length)} of ${rows.length}):`)
  for (const r of rows.slice(0, n)) console.log(`  ${r.kb.toFixed(2).padStart(6)} kB gz  ${r.name}  (${r.f})`)
}
if (showWorker && !m.worker) console.log('sample worker: no sampleWorker-*.js in this build')
else if (showWorker) {
  console.log(`sample worker: initial ${m.workerKb.toFixed(2)} kB gz (${m.workerInit.join(', ')}); all ${m.workerChunks.length} worker chunks ${m.workerAllKb.toFixed(2)} kB gz`)
  const found = m.workerBoards.filter(b => b.chunk)
  if (found.length) {
    console.log('  per board, added by the first request of a card (its board chunk and the shared chunks it imports):')
    for (const b of [...found].sort((x, y) => y.kb - x.kb)) console.log(`    ${b.id.padEnd(12)} ${b.kb.toFixed(2).padStart(6)} kB gz  ${b.chunk}`)
  }
  const missing = m.workerBoards.filter(b => !b.chunk).map(b => b.id)
  if (missing.length) console.log(`  no separate worker chunk for: ${missing.join(', ')}${found.length ? '' : ' (every board ships in the worker entry)'}`)
}

let failed = false
if (check && !board && m.total > WARN_KB && m.total <= BUDGET_KB) console.log(`${process.env.CI ? '::warning::' : 'warning: '}first load is ${m.total.toFixed(2)} kB gz, ${(BUDGET_KB - m.total).toFixed(2)} under the ${BUDGET_KB} kB budget: look for something a cold page doesn't need (--modules)`)
if (check && m.total > BUDGET_KB) { console.error('over budget'); failed = true }
if (!board && !page) {
  console.log(`first-load CSS: ${m.sheetRawKb.toFixed(2)} kB raw, ${m.sheetKb.toFixed(2)} kB gz in ${m.sheets.join(', ') || 'no sheet'}, budget ${CSS_BUDGET_KB} kB gz`)
  if (check && m.sheetKb > CSS_BUDGET_KB) { console.error(`first-load CSS is over its ${CSS_BUDGET_KB} kB gz budget`); failed = true }
  const back = LAZY_CSS.filter(sel => m.sheetText.includes(sel))
  if (back.length) { console.error(`first-load CSS holds rules that load with their own chunk (${back.join(', ')}): import their CSS from the lazy module that draws them`); if (check) failed = true }
  // Tailwind's preflight only (#794, CSS round 2): its utilities, theme layer and @property rules all carry `--tw-` or
  // sit in `@layer theme`, and the preflight is the only rule for ::file-selector-button (scripts/verify/first-load-css.ts)
  const tw = ['--tw-', '@layer theme'].filter(s => m.sheetText.includes(s))
  if (tw.length) { console.error(`first-load CSS holds Tailwind's utilities or theme (${tw.join(', ')}): src/index.css imports tailwindcss/preflight.css only`); if (check) failed = true }
  if (m.sheets.length && !m.sheetText.includes('::file-selector-button')) { console.error('first-load CSS lost Tailwind\'s preflight (no ::file-selector-button rule)'); if (check) failed = true }
}
// the Field IR core (parser, GLSL emitter) is lazy since F0.11; its strings in first load mean a static import crept back
// (usually a value import from the `src/engine` barrel, or `passes.ts` importing `../../ir`)
const irIn = board ? [] : m.files.filter(({ f }) => /is a function; call it as|ir_sdBox/.test(readFileSync(join(dist, 'assets', f), 'utf8'))).map(x => x.f)
if (irIn.length) { console.error(`Field IR core is in first load (${irIn.join(', ')})`); if (check) failed = true }
// code that loads when a card asks for it, never in first load (#333): a static import of it crept back
if (!board) for (const [mark, what] of [[/uniform vec4 uPalette/, 'the WebGL dot renderer (src/components/glLoader.ts)'], [/facingMode/, 'the camera capture (src/media/cameraCore.ts)'], [/PLAY HIVE/, "HIVE's start button (src/components/Board.tsx)"]] as const) {
  const hits = m.files.filter(({ f }) => mark.test(readFileSync(join(dist, 'assets', f), 'utf8'))).map(x => x.f)
  if (hits.length) { console.error(`${what} is in first load (${hits.join(', ')})`); if (check) failed = true }
}
// modules that load with the card or tool that needs them (#539), named from the module report (it lists only modules
// with code left after tree-shaking): one of them in first load means a value import crept back
const LAZY_ONLY = ['src/site/pondMemory.ts', 'src/site/card-kind.ts', 'src/site/widget-meta.ts', 'src/engine/renderer/webgl/passes.ts', 'src/media/MediaBridge.tsx', 'src/media/useCamera.ts', 'src/media/useHand.ts', 'src/components/xray/useXRay.ts', 'src/components/xray/actions.ts', 'src/hooks/menuWiring.ts',
  // #785: the board view, the words of the page meta, the retired cards
  'src/components/Board.tsx', 'src/components/NextBoard.tsx', 'src/data/useLiveData.ts', 'src/site/meta.ts', 'src/site/place-meta.ts', 'src/widgets/categoryText.ts', 'src/widgets/removed.ts',
  // the card input layer, loaded beside every board (scripts/site/input-layer.ts)
  ...INPUT_LAYER_MODULES]
if (!board && report) for (const mod of LAZY_ONLY) {
  const hits = m.files.filter(({ f }) => report[f]?.[mod]).map(x => x.f)
  if (hits.length) { console.error(`${mod} is in first load (${hits.join(', ')})`); if (check) failed = true }
}
// and that layer ships in at most two chunks: split by its importers, a cold card page fetched five
const inputChunks = report ? Object.keys(report).filter(f => INPUT_LAYER_MODULES.some(mod => report[f][mod])) : []
if (!board && report) console.log(`card input layer: ${inputChunks.join(', ') || 'none'}`)
if (!board && report && (!inputChunks.length || inputChunks.length > INPUT_LAYER_CHUNKS)) { console.error(`the card input layer is in ${inputChunks.length} chunks, not 1 to ${INPUT_LAYER_CHUNKS}`); if (check) failed = true }
// the editor's list of files to preload (#785): it imports every board, so a chunk that `import()`s it names some 90 hashed
// files, which barely compress. Only its own door may (src/components/editor/open.ts)
const editorIn = board ? [] : m.files.filter(({ f }) => /[/"`]Editor-[\w-]{8}\.(js|css)/.test(m.read(f))).map(x => x.f)
if (editorIn.length) { console.error(`first load names the editor's chunk and the files it preloads (${editorIn.join(', ')}): import src/components/editor/open.ts instead`); if (check) failed = true }
// the card tags' expired releases (#785): the build leaves them out (vite.config.ts `freshData`), wherever the tags ship
const since = tagSince(releases.map(r => r.version)), old = [...new Set([...Object.keys(ADDED), ...Object.keys(UPDATED)])].filter(v => compareVersions(v, since) < 0)
const stale = old.length ? readdirSync(join(dist, 'assets')).filter(f => f.endsWith('.js') && new RegExp(`["'\`](${old.join('|').replaceAll('.', '\\.')})["'\`]:\\[`).test(m.read(f))) : []
if (stale.length) { console.error(`card tags of releases before ${since} are in the build (${stale.join(', ')}): they can't show any more`); if (check) failed = true }
// dev-only code (#524): the input latency probe (src/hooks/latencyProbe.ts) by its window global or by `resolveMarks` as
// minified (`m.length=0,m.push(...k.slice(-64))`). Read in the shipped chunks: the module report above lists modules by
// their code before minification, so it still names this one after the minifier dropped all of it
const devIn = board ? [] : m.files.filter(({ f }) => /__dotLatency|\.length=0,[\w$]+\.push\(\.\.\.[\w$]+\.slice\(-64\)\)/.test(readFileSync(join(dist, 'assets', f), 'utf8'))).map(x => x.f)
if (devIn.length) { console.error(`the dev-only input latency probe (src/hooks/latencyProbe.ts) is in first load (${devIn.join(', ')})`); if (check) failed = true }
// code that never ships in any worker chunk: the squares GL join program (Q1.7: the worker rasterizes on Canvas only)
// and the pond's glyph alphabet (L1: pond cards are main-thread only, the worker build stubs the board)
if (showWorker && m.worker) for (const [mark, what] of [['uJointO', 'the squares GL join program'], ['EDGE3', 'the pond glyph alphabet']]) {
  const hits = m.workerChunks.filter(f => m.read(f).includes(mark))
  if (hits.length) { console.error(`${what} is in the sample worker (${hits.join(', ')})`); if (check) failed = true }
  else console.log(`${mark} in worker chunks: 0 of ${m.workerChunks.length}`)
}
const against = opt('--against')
if (against && !existsSync(join(against, 'index.html'))) throw new Error(`--against ${against}: no index.html there`)
const base = against ? measure(against, board) : undefined
const gate = (what: string, now: number, was: number | undefined, row: number | undefined) => {
  if (was === undefined || !Number.isFinite(was) || !Number.isFinite(now)) { if (row !== undefined) console.log(`${what}: no base to gate Δ ≤ ${row} kB against (give --against or the base flag)`); return }
  const d = now - was
  console.log(`${what}: ${was.toFixed(2)} → ${now.toFixed(2)} kB gz, Δ ${d >= 0 ? '+' : ''}${d.toFixed(2)}${row !== undefined ? ` (ledger row ${row >= 0 ? '+' : ''}${row})` : ''}`)
  if (check && row !== undefined && d > row + 1e-9) { console.error(`${what} grew past its ledger row`); failed = true }
}
gate('first-load Δ', m.total, num('--base') ?? base?.total, num('--delta'))
if (showWorker || num('--worker-delta') !== undefined) gate('worker Δ', m.workerKb, num('--worker-base') ?? base?.workerKb, num('--worker-delta'))
if (failed) process.exit(1)
