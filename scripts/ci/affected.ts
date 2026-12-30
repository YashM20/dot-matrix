/**
 * Which browser probes a PR push runs (.github/workflows/probes.yml, docs/HARNESS.md › Probes in CI): the files the
 * PR changed against its base, through the table below, plus the SMOKE set every time.
 *
 *   npx tsx scripts/ci/affected.ts --base <ref>       probes for `git diff --name-only <ref>...HEAD`
 *   npx tsx scripts/ci/affected.ts --files a.ts,b.ts  probes for these paths (to try a table change)
 *   npx tsx scripts/ci/affected.ts --base <ref> --boards      the boards those files reach instead (card-tap's CARD_BOARDS)
 *   npx tsx scripts/ci/affected.ts --base <ref> --lighthouse  `true` if changed files can move Lighthouse scores, else `false`
 *   npx tsx scripts/ci/affected.ts --check                    every board file reaches a board and picks card-tap (CI, #522)
 *
 * Prints `all` or a comma list on stdout, and each file's reason on stderr (and in $GITHUB_STEP_SUMMARY when set).
 * A file runs every probe when a row says `all` for it or when no row and no probe's own script matches it: an
 * unmapped path is the safe default. A probe's own script (its first argument in probe-list.ts) picks that probe.
 * Rows add up: a file gets the probes of every row it matches. `*` stays within a folder, `**` crosses folders.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { boardIds } from '../../src/widgets/manifest'
import { boardModules, BROWSE_MODULE, CHUNK_GRAPH, closure, entryOf, INPUT_MODULE, leadBoards, pageHints, readGraph } from '../site/preload'
import { SIZE_MODULES, type ModuleReport } from '../site/size-modules'
import { boardEntries, boardFiles, boardsOf } from './board-files'
import { readyChecks } from './card-tap-plan'
import { PROBE_TARGETS, PROBES } from './probe-list'

/** Fast probes that run on every PR push, whatever it changed: lazy chunks, axe, the no-flash theme boot. */
const SMOKE = ['chunks', 'a11y', 'theme-boot']

const ALL = 'all' as const
/** Path globs to probes. `all` for shared code; `[]` for paths no probe looks at. */
const AREAS: [glob: string, probes: string[] | typeof ALL][] = [
  // shared code and the CI itself: every probe
  ['src/engine/**', ALL], ['src/hooks/**', ALL], ['src/lib/*.ts', ALL], ['src/workers/**', ALL],
  ['src/widgets/types*', ALL], ['src/widgets/chrome*', ALL], ['src/widgets/manifest*', ALL], ['src/widgets/categories.ts', ALL],
  ['src/components/DotCanvas*', ALL], ['src/components/InteractiveCanvas*', ALL], ['src/components/interactive.ts', ALL], ['src/components/inputLayer.ts', ALL], ['src/components/DotWidget*', ALL], ['src/components/firstDraw*', ALL],
  ['src/components/CardRow*', ALL], ['src/components/cardActs.ts', ALL], ['src/components/copyLink.ts', ALL],
  ['scripts/lib/**', ALL], ['scripts/ci/**', ALL], ['.github/workflows/probes.yml', ALL], ['.github/actions/**', ALL],
  ['vite.config.ts', ALL], ['index.html', ALL], ['package.json', ALL], ['pnpm-lock.yaml', ALL], ['tsconfig*.json', ALL],
  // the build's own steps (vite.config.ts runs them) write every page
  ['scripts/site/postbuild.ts', ALL], ['scripts/site/seo*.ts', ALL], ['scripts/og.ts', ALL],
  // the cold-load hints (#348) change what `/` and every board page fetch first
  ['scripts/site/preload.ts', ALL], ['scripts/site/chunk-graph.ts', ALL],

  // site areas
  ['src/components/editor/**', ['editor', 'editor-phone', 'break-ui', 'layout']],
  ['src/components/studio/**', ['editor', 'editor-phone']],
  ['src/components/dwitter/**', ['editor', 'ir-worker']],
  ['src/spec/**', ['editor', 'editor-phone', 'ir-worker']],
  ['src/export/**', ['editor', 'chunks', 'wallpaper']],
  ['src/components/wallpaper/**', ['wallpaper', 'chunks', 'header-steady']],
  ['src/components/xray/**', ['c10']], ['src/components/palette/**', ['c10', 'analytics', 'break-ui', 'a11y-keys', 'wallpaper', 'header-steady', 'open-speed']],
  ['src/site/app/palette.css', ['c10', 'break-ui', 'open-speed']],
  // the layer's styles (#794): the time machine, the palette, the sheets and the tools, with their phone rules
  ['src/components/layer/**', ['c10', 'break-ui', 'open-speed', 'mobile', 'mobile-boards', 'a11y-keys', 'header-steady', 'menu-flash']],
  // the loading sign (#919): a late card shows it and a quick one never does (first-dots --sign); ALL's ghosts carry it
  ['src/components/waitSign*', ['first-dots', 'browse']],
  ['src/components/browse/**', ['browse', 'open-speed', 'nav', 'card-open']], ['src/site/browse.ts', ['browse']], ['src/widgets/fresh*.ts', ['browse']],
  ['src/components/skins/**', ['skins', 'a11y-keys', 'theme-speed', 'header-steady', 'menu-flash']], ['src/site/app/skins.css', ['skins', 'a11y-keys', 'theme-speed', 'header-steady', 'menu-flash']],
  ['src/components/theme/**', ['theme-picker', 'theme-speed', 'layout', 'layout-narrow', 'break-ui', 'a11y-keys', 'a11y-contrast', 'header-steady', 'open-speed']],
  ['src/site/theme/**', ['theme-picker', 'theme-speed', 'csp', 'layout', 'layout-narrow', 'a11y-contrast', 'a11y-accents', 'header-steady']],
  ['src/components/likes/**', ['likes', 'break-ui']], ['src/site/trending*', ['likes', 'browse']], ['src/components/useCardTag.ts', ['likes', 'browse']], ['src/lib/likes/**', ['likes']], ['api/**', ['likes']],
  ['src/components/game/**', ['game']], ['src/game/**', ['game']],
  ['src/audio/**', ['audio']],
  ['src/media/**', ['c6', 'camera-worker']], ['src/vision/**', ['c6', 'camera-worker']],
  ['src/components/ControlOverlay*', ['input']],
  ['src/essay/**', ['essay', 'csp', 'a11y-phone', 'header-steady']], ['src/blog/**', ['essay', 'csp', 'a11y-phone', 'header-steady']], ['docs/blog/**', ['essay', 'csp']],
  ['src/site/analytics*', ['analytics', 'csp', 'prerender']], ['src/site/analytics/**', ['analytics', 'csp']],
  // prerender on hover (#707): the rules, the gate a prerender waits behind, and the stores that read storage again
  ['public/speculation-rules.json', ['prerender']], ['src/site/activation.ts', ['prerender', 'analytics', 'theme-picker', 'skins']],
  ['src/site/light.ts', ['light']],
  ['src/site/motion.ts', ['theme-picker', 'a11y-zoom', 'light', 'essay']],
  ['src/site/stale-deploy.ts', ['chunks']], ['src/components/LoadBoundary.tsx', ['chunks']], ['src/site/prefetch.ts', ['chunks', 'nav', 'mobile', 'card-open']],
  ['src/site/meta.ts', ['nav', 'mobile']], ['src/site/widget-meta.ts', ['nav', 'mobile', 'layout', 'layout-narrow']], ['src/site/history.ts', ['open-speed', 'nav']],
  // board ⇄ card page as a view transition, and Back to ALL with none (#707): nav's back-all, top and back-time
  ['src/site/viewTransition.ts', ['open-speed', 'nav']],
  ['src/site/mobile/**', ['mobile', 'mobile-boards', 'layout-narrow', 'break-ui', 'a11y-keys', 'header-steady', 'menu-flash']],
  // the card page holds the like row's place in its rail (#758): the likes probe checks the credit line stays put
  ['src/components/widget/**', ['layout', 'layout-narrow', 'nav', 'mobile', 'csp', 'c10', 'break-ui', 'a11y-keys', 'a11y-zoom', 'wallpaper', 'menu-flash', 'open-speed', 'card-open', 'likes', 'header-steady']],
  // the hero's place on `/` and its Tab neighbours (nav's hero-order, #43)
  ['src/components/hero/**', ['layout', 'layout-narrow', 'nav', 'mobile']], ['src/site/app/hero.css', ['layout', 'layout-narrow', 'nav', 'mobile', 'open-speed', 'header-steady']],
  // board and view navigation as real links (#540): the chips, the view tabs, the phone tab bar and what drives them
  ['src/components/BoardPicker*', ['browse', 'mobile', 'nav', 'layout', 'layout-narrow', 'a11y-keys', 'c10', 'chunks']],
  ['src/site/app/bars.tsx', ['browse', 'mobile', 'nav', 'layout', 'layout-narrow', 'a11y-keys', 'editor-phone', 'analytics', 'break-ui', 'header-steady', 'open-speed']],
  ['src/site/inPlace.ts', ['browse', 'mobile', 'nav', 'a11y-keys']],
  // the built pages' static heads (#780): the copy and the pages whose boxes it mirrors
  ...['scripts/site/board-head-html.ts', 'scripts/site/static-name.ts', 'scripts/site/dot-name-html.ts', 'scripts/site/seo.ts', 'src/site/static-head.ts', 'src/components/headHold.ts', 'src/components/aboutText.ts', 'src/components/browse/**', 'src/components/About.tsx', 'src/components/Board*.tsx',
    'src/components/BoardPicker*', 'src/site/mobile/**', 'src/site/app/explore.css', 'src/site/app/views.css'].map((g): [string, string[]] => [g, ['static-head']]),
  // ABOUT: its anchors open the fold they point into (a11y-keys about-anchor, #405)
  ['src/components/About.tsx', ['layout', 'layout-narrow', 'mobile', 'a11y-keys', 'ambient']], ['src/components/aboutAnchors.ts', ['a11y-keys']],
  ['src/components/Changelog.tsx', ['layout', 'mobile', 'a11y-keys']], ['src/site/app/views.css', ['layout', 'layout-narrow', 'mobile', 'a11y-keys', 'editor']],
  ['src/components/Changelog.css', ['layout', 'mobile', 'a11y-keys']], ['src/components/About.css', ['layout', 'layout-narrow', 'mobile', 'a11y-keys']],
  ['src/components/KeyTables.css', ['layout', 'mobile', 'a11y-keys']],
  // ambient mode (#667): the gate, the address, the view, the daily pick and its list
  ['src/site/ambient*', ['ambient']], ['src/components/ambient/**', ['ambient']], ['src/site/daily.ts', ['ambient']], ['src/widgets/ambient.ts', ['ambient']],
  ['src/lab/**', ['csp']], ['src/legal/**', ['essay', 'layout', 'csp', 'a11y-phone']],
  ['privacy.html', ['essay', 'layout', 'csp', 'a11y-phone', 'header-steady']], ['terms.html', ['essay', 'layout', 'csp', 'a11y-phone', 'header-steady']],
  ['src/site/bar/**', ['essay', 'layout', 'layout-narrow', 'csp', 'a11y', 'a11y-phone', 'header-steady']], ['scripts/site/site-bar.ts', ['essay', 'layout', 'a11y-phone', 'header-steady']],
  ['src/site/SkipLink.tsx', ['nav', 'a11y-phone', 'a11y-keys']], ['src/site/skip-link.css', ['nav', 'a11y-phone', 'a11y-keys']], ['src/data/**', ['csp', 'mobile-boards']], ['src/widgets/boards/live*', ['csp', 'mobile-boards']],

  // boards: every board's card at 375 px and under the CSP, the boards it reaches opened, a card tapped and its draw
  // timed (card-tap, #522; `--boards` names them), plus the board's own probe
  ['src/widgets/boards/**', ['mobile-boards', 'csp', 'card-tap', 'first-dots']],
  ['src/widgets/boards/materials-shared.ts', ['workshop']], ['src/widgets/boards/workshop*', ['workshop']],
  ['src/widgets/boards/pond/**', ['life']], ['src/widgets/boards/physics*', ['light']],
  ['src/widgets/boards/squares*', ['squares', 'viewport-frames', 'card-time']], ['src/widgets/boards/scenes*', ['viewport-frames', 'card-time']], ['src/widgets/boards/gpu.ts', ['webgl']], ['src/widgets/boards/gpu-*', ['webgl']],
  ['src/widgets/boards/departures-lift*', ['lift']], ['src/widgets/boards/arcade*', ['arcade']], ['src/game/mini/**', ['arcade', 'card-tap']], ['src/game/pinball/**', ['arcade', 'card-tap']],
  ['src/widgets/boards/levels.ts', ['game', 'c10']],
  // the HIVE worlds split out of levels.ts (#76): the game reads the sky, runner, queen and cursor through it
  ['src/widgets/boards/levels-corridor.ts', ['game', 'c10']], ['src/widgets/boards/levels-vault.ts', ['game', 'c10']], ['src/widgets/boards/levels-surface.ts', ['game', 'c10']], ['src/widgets/boards/levels-warren.ts', ['game', 'c10']], ['src/widgets/boards/levels-space.ts', ['game', 'c10']], ['src/widgets/boards/levels-screens.ts', ['game', 'c10']], ['src/widgets/boards/levels-shared.ts', ['game', 'c10']],
  ['src/widgets/boards/levels-hud*', ['game']], ['src/widgets/boards/instrument.ts', ['audio']],
  ['src/widgets/boards/audio.ts', ['audio']], ['src/widgets/boards/scope.ts', ['audio']], ['src/widgets/boards/mirror.ts', ['c6', 'camera-worker']], ['src/widgets/boards/mirror-pond*', ['c6', 'life']],
  ['src/widgets/boards/mosaic.ts', ['skins']], ['src/widgets/boards/mosaic-kit.ts', ['skins']], ['src/widgets/boards/mosaic-photo.ts', ['skins']], ['src/widgets/boards/mosaic-charts.ts', ['skins']], ['src/widgets/boards/mosaic-apps.ts', ['skins']],
  ['src/widgets/boards/components*', ['skins', 'layout', 'layout-narrow']],
  ['src/widgets/boards/dash*', ['input']],
  ['src/widgets/boards/deerflow12.ts', ['layout', 'layout-narrow']],
  ['src/widgets/boards/henry*', ['c10']], ['src/widgets/boards/ir.ts', ['c10', 'webgl']], ['src/widgets/boards/metro.ts', ['c10']],

  // scripts a probe imports (beside its own script, which picks it already)
  ['scripts/life*.ts', ['life']], ['scripts/ir.ts', ['webgl']], ['scripts/noise.ts', ['webgl', 'gates']],
  // noise.ts loads these (not noise-iq.ts, which neither probe imports)
  ['scripts/noise-kit.ts', ['webgl', 'gates']], ['scripts/noise-math.ts', ['webgl', 'gates']], ['scripts/noise-fields.ts', ['webgl', 'gates']],
  ['scripts/noise-ir.ts', ['webgl', 'gates']], ['scripts/noise-det.ts', ['webgl', 'gates']], ['scripts/noise-budget.ts', ['webgl', 'gates']],
  ['scripts/editor-browser/**', ['editor', 'editor-phone']],
  ['scripts/c10-browser/**', ['c10']],
  ['scripts/site/theme-picker-*.ts', ['theme-picker']],
  ['scripts/site/browse-skip.ts', ['browse']],
  ['scripts/site/first-dots-report.ts', ['first-dots']],

  // nothing a probe loads
  ['docs/**', []], ['changes/**', []], ['scripts/verify/wallpaper.ts', []], ['scripts/verify/label-row.ts', []], ['scripts/verify/doubled-titles.ts', []], ['*.md', []], ['goldens/**', []], ['mcp/**', []], ['.github/**', []], ['public/images/**', []],
  ['scripts/*.ts', []], ['scripts/*/**', []],
]

const rx = (glob: string) => new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*/g, m => (m === '*' ? '[^/]*' : m === '**' ? '.*' : '(?:.*/)?')) + '$')
const ROWS = AREAS.map(([glob, probes]) => ({ glob, re: rx(glob), probes }))
const OWN = PROBES.map(p => ({ name: p.group ?? p.name, script: p.args[0] }))
const ORDER = [...new Set(PROBES.map(p => p.group ?? p.name))]
for (const n of [...SMOKE, ...AREAS.flatMap(([, ps]) => (ps === ALL ? [] : ps))]) if (!PROBE_TARGETS.has(n)) throw new Error(`affected.ts: unknown probe ${n}`)

/**
 * Files that can move first-load performance, Core Web Vitals, SEO or Lighthouse scores on the 3 PR routes
 * (`/`, `/henry/`, `/mosaic/`). Includes all shared UI (`src/components/**`), hooks, CSS, fonts and every first-load
 * import while keeping lazy per-card files under `src/widgets/boards/*` excluded unless loaded on a measured route.
 * `--check` verifies every module in the first-load graph (and in `chunks.json` / `modules.json` when built) matches.
 */
const LIGHTHOUSE_GLOBS = [
  'index.html', 'blog.html', 'lab.html', 'privacy.html', 'terms.html', 'vercel.json', 'vite.config.ts',
  'package.json', 'pnpm-lock.yaml', 'public/fonts/**', 'public/manifest.webmanifest',
  'src/main.tsx', 'src/App.tsx', 'src/**/*.css',
  'src/site/**', 'src/blog/**', 'src/essay/**', 'src/legal/**', 'src/engine/**', 'src/hooks/**', 'src/workers/**',
  'src/components/**', 'src/lib/*.ts', 'src/data/useLiveData.ts', 'src/media/useCamera.ts', 'src/media/useHand.ts',
  'src/vision/pointerId.ts',
  'src/widgets/*',
  'src/widgets/boards/henry*', 'src/widgets/boards/mosaic*', 'src/widgets/boards/components-kit.ts',
  'scripts/site/postbuild.ts', 'scripts/site/preload.ts', 'scripts/site/seo*.ts', 'scripts/site/rail-html.ts', 'scripts/site/static-name.ts', 'scripts/site/dot-name-html.ts', 'scripts/site/chunk-graph.ts',
  'scripts/ci/lighthouse*.ts',
]
const LIGHTHOUSE_RE = LIGHTHOUSE_GLOBS.map(rx)
const hitsLighthouse = (f: string) => LIGHTHOUSE_RE.some(re => re.test(f))

const isFile = (p: string) => { try { return statSync(p).isFile() } catch { return false } }
const resolveSrc = (p: string) => [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`, `${p}/index.tsx`, `${p}.css`, `${p}.json`].find(isFile)

/** Every `src/` file loaded on the 3 PR Lighthouse routes (`/`, `/henry/`, `/mosaic/`): static import closure of the
 *  entry, Browse, measured boards and sample worker, plus the built `chunks.json` / `modules.json` graph when present. */
function firstLoadFiles(): { files: string[]; built: boolean } {
  const modMap = boardModules()
  const measuredMods = [...new Set([...leadBoards(), 'henry', 'mosaic'])].map(id => modMap.get(id)).filter((m): m is string => Boolean(m))
  const roots = ['src/main.tsx', BROWSE_MODULE, ...measuredMods, INPUT_MODULE, 'src/workers/sampleWorker.ts']
    .map(resolveSrc).filter((f): f is string => Boolean(f))
  const seen = new Set<string>(), q = [...roots]
  while (q.length) {
    const f = q.pop()!
    if (seen.has(f)) continue
    seen.add(f)
    if (!/\.(tsx?|css)$/.test(f)) continue
    const src = readFileSync(f, 'utf8')
    const re = /\.css$/.test(f)
      ? /@import\s+['"]([^'"]+)['"]/g
      // no quote before `from`: a lazy match across quotes ran from one statement into the next, so a bare import
      // followed by an `import type` counted the type import's module as loaded (#752)
      : /(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g
    for (const m of src.matchAll(re)) {
      const target = resolveSrc(posix.normalize(posix.join(dirname(f).replace(/\\/g, '/'), m[1])))
      if (target) q.push(target)
    }
  }
  let built = false
  if (existsSync(CHUNK_GRAPH) && existsSync('dist/index.html')) {
    const g = readGraph(CHUNK_GRAPH), entry = entryOf(readFileSync('dist/index.html', 'utf8'))
    if (entry) {
      built = true
      const imports = (f: string) => g.chunks[f]?.imports ?? []
      const chunks = new Set([
        ...closure(imports, [entry]),
        ...pageHints(g, entry, [BROWSE_MODULE, ...measuredMods, INPUT_MODULE]).js,
      ])
      for (const [mod, chunk] of Object.entries(g.modules)) {
        if (chunks.has(chunk)) { const f = resolveSrc(mod); if (f) seen.add(f) }
      }
      if (existsSync(SIZE_MODULES)) {
        const rep = JSON.parse(readFileSync(SIZE_MODULES, 'utf8')) as ModuleReport
        for (const chunk of chunks) for (const mod of Object.keys(rep[chunk] ?? {})) {
          if (mod.startsWith('src/')) { const f = resolveSrc(mod); if (f) seen.add(f) }
        }
      }
    }
  }
  return { files: [...seen].sort(), built }
}

/** The probes for a list of changed paths, with one reason line per path that adds probes. */
function affected(files: string[]): { probes: string[] | typeof ALL; why: string[] } {
  const picked = new Set(SMOKE), why = [`smoke: ${SMOKE.join(', ')}`]
  let all = false
  for (const f of files) {
    const rows = ROWS.filter(r => r.re.test(f))
    const own = OWN.filter(o => o.script === f).map(o => o.name)
    if (!rows.length && !own.length) { all = true; why.push(`${f}: no row in scripts/ci/affected.ts, so all`); continue }
    const hit = rows.find(r => r.probes === ALL)
    if (hit) { all = true; why.push(`${f}: ${hit.glob} is shared, so all`); continue }
    const add = [...new Set([...own, ...rows.flatMap(r => r.probes as string[])])]
    for (const n of add) picked.add(n)
    if (add.length) why.push(`${f}: ${add.join(', ')}`)
  }
  if (all || picked.size === ORDER.length) return { probes: ALL, why }
  return { probes: ORDER.filter(n => picked.has(n)), why }
}

const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const base = opt('--base'), list = opt('--files')
/**
 * `--check`: every board in the manifest has an entry file read from it (so a reformat can't drop a board from the map),
 * every file under src/widgets/boards/ reaches a board and picks card-tap, KINETIC's CROWD opens KINETIC, and card-tap's
 * page waits can't pass on the page being left (#527 review).
 */
if (argv.includes('--check')) {
  const bad: string[] = [], files = boardFiles(), mapped = new Set([...boardEntries().values()].flat())
  const lost = boardIds.filter(id => !mapped.has(id))
  if (lost.length) bad.push(`src/widgets/manifest.ts: no \`import('./boards/…')\` read for ${lost.join(', ')} (scripts/ci/board-files.ts reads the id and its import on one line)`)
  for (const f of files) {
    const { probes } = affected([f])
    if (!boardsOf([f]).length) bad.push(`${f}: reaches no board in src/widgets/manifest.ts`)
    if (probes !== ALL && !probes.includes('card-tap')) bad.push(`${f}: doesn't pick card-tap`)
  }
  const crowd = 'src/widgets/boards/kinetic-crowd.ts', { probes } = affected([crowd]), b = boardsOf([crowd]).join(',')
  if (probes === ALL || !probes.includes('card-tap') || b !== 'kinetic') bad.push(`${crowd}: picks ${probes === ALL ? ALL : probes.join(',')} on ${b || 'no board'}, wants card-tap on kinetic only`)
  for (const m of readyChecks()) bad.push(`scripts/ci/card-tap-plan.ts: ${m}`)
  const fl = firstLoadFiles()
  for (const f of fl.files) if (!hitsLighthouse(f)) bad.push(`${f}: in first-load graph for /, /henry/, /mosaic/ but does not match LIGHTHOUSE_GLOBS`)
  for (const f of ['src/components/CardRow.tsx', 'src/hooks/useDotField.ts', 'src/site/app/views.css', 'public/fonts/oxanium.woff2']) {
    if (!hitsLighthouse(f)) bad.push(`${f}: shared UI/CSS/font must match LIGHTHOUSE_GLOBS`)
  }
  for (const f of ['src/widgets/boards/kinetic-crowd.ts', 'src/widgets/boards/departures.ts']) {
    if (hitsLighthouse(f)) bad.push(`${f}: lazy non-measured board must stay out of LIGHTHOUSE_GLOBS`)
  }
  for (const m of bad) console.error(`✗ ${m}`)
  console.log(`${bad.length ? '✗' : '✓'} probe map: ${mapped.size} of ${boardIds.length} manifest boards have an entry file; ${files.length} board files each reach a board and pick card-tap; ${crowd} → card-tap on ${b}; card-tap's page waits gate on the new path; ${fl.files.length} first-load files${fl.built ? ' (+ chunks.json)' : ''} match LIGHTHOUSE_GLOBS`)
  process.exit(bad.length ? 1 : 0)
}

if (!base && list === undefined) { console.error('usage: affected.ts --base <ref> | --files a,b [--boards | --lighthouse] | --check'); process.exit(2) }
const files = base
  ? execFileSync('git', ['diff', '--name-only', '--no-renames', `${base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean)
  : list!.split(',').map(s => s.trim()).filter(Boolean)
// `--boards`: the boards the changed files reach, for card-tap (none: card-tap opens every board)
if (argv.includes('--boards')) { const b = boardsOf(files).join(','); console.error(`boards reached: ${b || 'none'}`); console.log(b); process.exit(0) }
if (argv.includes('--lighthouse')) {
  const hits = files.filter(hitsLighthouse)
  console.error(hits.length ? `lighthouse: true (${hits.slice(0, 6).join(', ')}${hits.length > 6 ? ', …' : ''})` : 'lighthouse: false (no measured route or first-load files changed)')
  console.log(hits.length ? 'true' : 'false')
  process.exit(0)
}
const { probes, why } = affected(files)
const out = probes === ALL ? ALL : probes.join(',')
const report = [`${files.length} changed file(s); probes: ${out}`, ...why]
console.error(report.join('\n'))
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Affected probes\n\n${report.map(l => `- ${l}`).join('\n')}\n\n`)
console.log(out)
