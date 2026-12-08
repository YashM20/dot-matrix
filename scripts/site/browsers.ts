/**
 * SVG cards in WebKit, Firefox and Chromium (#590). Since #584 a site SVG card is a `<marker>` per paint and outline on
 * one `<path>` of `m` steps; only headless Chrome had drawn that. For each browser, board and colour scheme this opens
 * the built site, shoots every card the SVG renderer drew, forces every card onto the canvas renderer (the palette's
 * "Renderer: canvas", Pro on) and shoots the same cards again, then compares each pair with a tolerance for
 * anti-aliasing (./browsers-diff.ts). Chromium is the control: a card that differs there too is an engine
 * difference (svgRenderer against canvasRenderer), one that differs only in WebKit or Firefox is that browser.
 *
 *   ./node_modules/.bin/vite build && ./node_modules/.bin/tsx scripts/site/postbuild.ts --no-og
 *   ./node_modules/.bin/tsx scripts/site/browsers.ts --playwright <dir> [--browsers chromium,webkit,firefox]
 *     [--boards components,light] [--schemes light,dark] [--dpr 2] [--out .snapshots/browsers] [--chromium chrome|bundled]
 *     [--rel 0.5] [--pixel 12] [--pct 0.5] [--tile-share 0.5] [--content 0.2]   (Tolerance in ./browsers-diff.ts)
 *   ./node_modules/.bin/tsx scripts/site/browsers.ts --self-test      the PNG decoder and the tolerance, no browser
 *
 * Playwright is not a project dependency (it stays out of package.json). Install a pinned copy in a folder of its own,
 * as .github/workflows/browsers.yml does:
 *   dir=~/.cache/dot480-playwright; mkdir -p $dir; printf '{"private":true}\n' > $dir/package.json
 *   pnpm add --dir $dir --ignore-workspace --save-exact playwright@<version>
 *   $dir/node_modules/.bin/playwright install --with-deps webkit firefox
 * `--playwright <dir>` (or $PLAYWRIGHT_DIR) names that folder. ESM resolves a bare `import('playwright')` from this
 * file's folder and ignores NODE_PATH, so the script resolves `playwright/package.json` from <dir> with createRequire
 * and imports the package's ESM entry by file URL. Chromium is the runner's installed Chrome (`--chromium chrome`, the
 * same browser the probes drive), so only WebKit and Firefox are downloaded; `bundled` uses Playwright's own.
 *
 * The page steps are in ./browsers-page.ts. Serves dist/ in process like the probes (serveDist, scripts/lib/cdp.ts).
 * Reduced motion (no entrances), Playwright's fixed `Date` (minute-tick cards) and the palette's time machine (the master
 * clock paused before the first shot), so nothing a card shows changes between its two shots. A card fails on a real
 * difference or when either shot is blank. Writes report.json, and the SVG, canvas and diff PNGs of every failing card, to --out; a table to $GITHUB_STEP_SUMMARY when set. Exits 1 on any failing card, or a board with no
 * SVG card at all (the check would prove nothing), 2 when a browser can't start.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { serveDist } from '../lib/cdp'
import { compareShots, decodePng, encodePng, selfTest, toleranceFor, type Diff } from './browsers-diff'
import { CARD, forceCanvas, freezeClock, settle, shoot, svgCards, type PwModule, type PwPage } from './browsers-page'

const argv = process.argv.slice(2)
const opt = (f: string, d?: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d }
const list = (f: string, d: string) => opt(f, d)!.split(',').map(s => s.trim()).filter(Boolean)

if (argv.includes('--self-test')) {
  const rows = selfTest(Number(opt('--dpr', '2')))
  for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? `: ${r.detail}` : ''}`)
  process.exit(rows.every(r => r.ok) ? 0 : 1)
}

const BROWSERS = list('--browsers', 'chromium,webkit,firefox'), BOARDS = list('--boards', 'components,light'), SCHEMES = list('--schemes', 'light,dark')
const DPR = Number(opt('--dpr', '2')), OUT = resolve(opt('--out', join('.snapshots', 'browsers'))!), CHROMIUM = opt('--chromium', 'chrome')!
const base = toleranceFor(DPR), num = (f: string, d: number) => Number(opt(f, String(d)))
const TOL = { ...base, rel: num('--rel', base.rel), pixel: num('--pixel', base.pixel), pct: num('--pct', base.pct), tileShare: num('--tile-share', base.tileShare), content: num('--content', base.content) }
const PW_DIR = opt('--playwright', process.env.PLAYWRIGHT_DIR)
const bad = [...BROWSERS.filter(b => !['chromium', 'webkit', 'firefox'].includes(b)), ...SCHEMES.filter(s => !['light', 'dark'].includes(s))]
if (bad.length) { console.error(`unknown browser or scheme: ${bad.join(', ')}`); process.exit(2) }
if (!PW_DIR) { console.error('no Playwright: pass --playwright <dir> or set PLAYWRIGHT_DIR (see the header)'); process.exit(2) }
// a still frame for clock cards: the two shots of a card must show the same minute
const FIXED_TIME = new Date('2026-06-15T10:10:00Z')

async function loadPlaywright(dir: string): Promise<PwModule> {
  const pkg = createRequire(join(resolve(dir), 'package.json')).resolve('playwright/package.json')
  const mod = await import(pathToFileURL(join(dirname(pkg), 'index.mjs')).href) as PwModule & { default?: PwModule }
  return mod.chromium ? mod : mod.default!
}

interface CardRow { browser: string; scheme: string; board: string; index: number; id: string; result: Omit<Diff, 'diff'> | null; error?: string }
interface BoardRow { browser: string; scheme: string; board: string; cards: number; svg: number; errors: string[]; problem?: string }
const cards: CardRow[] = [], boards: BoardRow[] = [], launchErrors: string[] = []
const slug = (s: string) => s.replace(/[^a-z0-9-]+/gi, '_')

async function checkBoard(page: PwPage, url: string, browser: string, scheme: string, board: string) {
  const row: BoardRow = { browser, scheme, board, cards: 0, svg: 0, errors: [] }
  boards.push(row)
  page.on('pageerror', e => row.errors.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error') row.errors.push(`console.error: ${m.text()}`) })
  try { await shootBoard(page, url, row) } catch (e) { row.problem = (e as Error).message.split('\n')[0] }
  if (row.problem) console.log(`  FAIL ${board}: ${row.problem}`)
}

async function shootBoard(page: PwPage, url: string, row: BoardRow) {
  const { browser, scheme, board } = row
  await page.goto(`${url}${board}/`, { waitUntil: 'load', timeout: 60_000 })
  const ready = await settle(page)
  row.cards = ready.cards
  if (ready.scheme !== scheme) { row.problem = `the page drew the ${ready.scheme} scheme, not ${scheme}`; return }
  if (!ready.still) { row.problem = 'the cards never held still (18 s)'; return }
  const picked = await svgCards(page)
  row.svg = picked.length
  if (!picked.length) { row.problem = 'no card on this board used the SVG renderer'; return }
  const frozen = await freezeClock(page)
  if (frozen) { row.problem = frozen; return }
  const svg = new Map<number, Buffer>()
  for (const c of picked) svg.set(c.index, await shoot(page, c.index, 'svg'))
  const forced = await forceCanvas(page, picked.map(c => c.index))
  if (forced) { row.problem = forced; return }
  // the same cards in the same places: a card list that moved would compare one card with another
  const ids = await page.evaluate(sel => [...document.querySelectorAll(sel)].map(c => c.getAttribute('data-card-id') ?? '?'), CARD)
  const moved = picked.find(c => ids[c.index] !== c.id)
  if (moved) { row.problem = `card #${moved.index} was ${moved.id}, now ${ids[moved.index]}`; return }
  for (const c of picked) {
    const r: CardRow = { browser, scheme, board, index: c.index, id: c.id, result: null }
    cards.push(r)
    try {
      const a = svg.get(c.index)!, b = await shoot(page, c.index, 'canvas'), d = compareShots(decodePng(a), decodePng(b), TOL)
      const { diff, ...rest } = d
      r.result = rest
      if (d.fail) {
        const base = join(OUT, slug(`${browser}-${scheme}-${board}-${c.index}-${c.id}`))
        writeFileSync(`${base}-svg.png`, a); writeFileSync(`${base}-canvas.png`, b); writeFileSync(`${base}-diff.png`, encodePng(diff))
      }
    } catch (e) { r.error = (e as Error).message }
    const s = r.result
    console.log(`  ${r.error || s?.fail ? 'FAIL' : 'ok  '} ${board} #${c.index} ${c.id}: ${r.error ?? `mean ${s!.mean}, ${s!.badPct}% differ, worst tile ${s!.worstTile}, ink ${s!.content.join('/')}%${s!.why ? ` (${s!.why})` : ''}`}`)
  }
}

async function run() {
  mkdirSync(OUT, { recursive: true })
  const pw = await loadPlaywright(PW_DIR!)
  const server = await serveDist(0)
  try {
    for (const name of BROWSERS) {
      const type = pw[name as keyof PwModule]
      let browser
      try { browser = await type.launch(name === 'chromium' && CHROMIUM !== 'bundled' ? { channel: CHROMIUM } : {}) }
      catch (e) { launchErrors.push(`${name}: ${(e as Error).message.split('\n')[0]}`); console.error(`${name} did not start: ${(e as Error).message}`); continue }
      console.log(`${name} ${browser.version()}`)
      try {
        for (const scheme of SCHEMES) {
          const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: DPR, colorScheme: scheme as 'light' | 'dark', reducedMotion: 'reduce' })
          // Pro lists the palette's renderer rows; Playwright's clock fixes Date only (board time stops with freezeClock)
          await context.addInitScript(`try { localStorage.setItem('dot480:pro', 'on') } catch (e) {}`)
          await context.clock.setFixedTime(FIXED_TIME)
          for (const board of BOARDS) {
            console.log(` ${name} ${scheme} /${board}/`)
            const page = await context.newPage()
            try { await checkBoard(page, server.url, name, scheme, board) } finally { await page.close() }
          }
          await context.close()
        }
      } finally { await browser.close() }
    }
  } finally { server.stop() }
}

function report(): number {
  const failing = cards.filter(c => c.error || c.result?.fail), broken = boards.filter(b => b.problem)
  // the same card, scheme and board across browsers: which ones failed it
  const byCard = new Map<string, string[]>()
  for (const c of failing) { const k = `${c.board} ${c.scheme} #${c.index} ${c.id}`; byCard.set(k, [...byCard.get(k) ?? [], c.browser]) }
  const blame = (who: string[]) => who.includes('chromium') ? 'Chromium too: an engine difference (svgRenderer vs canvasRenderer), or the check' : `${who.join(' and ')} only: that browser draws the markers differently`
  const lines = [`## SVG cards vs canvas, per browser (#590)`, '', `Tolerance: blur ${TOL.blur} px; a pixel differs past ${TOL.rel} × its local contrast and past ${TOL.pixel}; a card fails past ${TOL.pct}% or a ${TOL.tile} px tile ${Math.round(TOL.tileShare * 100)}% different, or when a shot has under ${TOL.content}% of its pixels off the surface; DPR ${DPR}.`, '']
  lines.push('| browser | scheme | board | cards | SVG cards | failing | page errors | problem |', '|---|---|---|---|---|---|---|---|')
  for (const b of boards) lines.push(`| ${b.browser} | ${b.scheme} | ${b.board} | ${b.cards} | ${b.svg} | ${failing.filter(c => c.browser === b.browser && c.scheme === b.scheme && c.board === b.board).length} | ${b.errors.length} | ${b.problem ?? ''} |`)
  if (byCard.size) {
    lines.push('', '| card | failed in | reading |', '|---|---|---|')
    for (const [k, who] of byCard) lines.push(`| ${k} | ${who.join(', ')} | ${blame(who)} |`)
  }
  if (launchErrors.length) lines.push('', ...launchErrors.map(e => `- did not start: ${e}`))
  const text = lines.join('\n')
  console.log(`\n${text}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
  writeFileSync(join(OUT, 'report.json'), JSON.stringify({ tolerance: TOL, dpr: DPR, boards, cards, launchErrors }, null, 1))
  if (launchErrors.length) return 2
  return failing.length || broken.length ? 1 : 0
}

run().then(() => process.exit(report()), e => { console.error(e); report(); process.exit(2) })
