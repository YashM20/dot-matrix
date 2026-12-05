/**
 * Live-bug probe in headless Chrome over CDP (scripts/lib/cdp.ts), on a visitor-like page (no test hooks):
 *  - a missing board chunk (the motion board's, answered 404 as after a new deploy) costs a handful of requests at
 *    most on ALL, the board and a card page: the page reloads once (src/site/stale-deploy.ts), the loader tries
 *    each chunk three times, then the card or board shows its error state (src/components/LoadBoundary.tsx);
 *  - a card page fetches one board chunk, its own (#214), and its SVG download still works (the export code loads then);
 *  - the SURFACES and LOCK boards draw dots on every card and keep the main thread free (no long frame gaps).
 * `--shots <dir>` saves the PR screenshots there.
 *
 * Needs a build: `npx vite build`, then `npx tsx scripts/site/chunks-browser.ts [--shots <dir>]` (it serves dist/).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, serveDist, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { catalog } from '../../src/widgets/catalog'

const { assert, done } = checker('chunks')
const args = process.argv.slice(2), shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : undefined
if (shots) mkdirSync(shots, { recursive: true })
const shot = async (p: Page, name: string) => { if (shots) await p.shot(join(shots, `${name}.png`)) }
/** More fetches than this for one missing chunk is a retry loop (3 tries before the reload, 3 after, some slack). */
const MAX_TRIES = 8

/** Every board chunk: the ones the manifest chunk loads with `import()`. */
const manifestChunk = readdirSync('dist/assets').find(f => /^manifest-[\w-]+\.js$/.test(f))
if (!manifestChunk) throw new Error('no manifest chunk in dist/assets: run `npx vite build` first')
const boardChunks = new Set([...readFileSync(join('dist/assets', manifestChunk), 'utf8').matchAll(/import\([`"']\.\/([^`"']+\.js)[`"']\)/g)].map(m => m[1]))
// the motion board's chunk is the `motion-` one the manifest loads: other chunks can share the prefix
// (src/site/motion.ts, the reduced-motion helper, #351)
const chunk = [...boardChunks].find(f => /^motion-[\w-]+\.js$/.test(f))
if (!chunk) throw new Error(`no motion board chunk among the manifest's board chunks (motion-*: ${readdirSync('dist/assets').filter(f => f.startsWith('motion-')).join(', ') || 'none'})`)
const motionCard = catalog.find(r => r[2] === 'motion')![0]

/** Count of requests for the motion chunk, each answered 404. */
async function breakChunk(p: Page): Promise<{ n: number }> {
  const hits = { n: 0 }
  p.on('Fetch.requestPaused', e => {
    hits.n++
    void p.cdp('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 404, body: Buffer.from('gone').toString('base64') }).catch(() => {})
  })
  await p.cdp('Fetch.enable', { patterns: [{ urlPattern: `*/assets/${chunk}*` }] })
  return hits
}
const quiet = async (p: Page, base: string) => {
  await p.cdp('Page.navigate', { url: `${base}robots.txt` }); await sleep(300)
  await p.js(`(localStorage.setItem('dot480:intro', 'off'), sessionStorage.clear(), 1)`)
}

const { url: base, stop } = await serveDist(4331)
/** Run up to `limit` async tasks concurrently. */
async function pool(tasks: (() => Promise<void>)[], limit: number) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, async () => { while (i < tasks.length) await tasks[i++]() }))
}
try {
  const browseChunk = readdirSync('dist/assets').find(f => /^Browse-[\w-]+\.js$/.test(f))
  assert('missing view chunk: ALL (was BROWSE) has its own chunk', !!browseChunk)
  const tasks: (() => Promise<void>)[] = [
    // ── a chunk gone with an old deploy ──
    ...([
      // ALL (#315): searched down to the motion board's cards, so their slots need the broken chunk
      ['browse', `?q=${encodeURIComponent(motionCard.replace(/-/g, ' '))}`, `document.querySelectorAll('.browse-item > .load-failed').length > 0`],
      ['board', 'motion/', `!!document.querySelector('.board-view .load-failed')`],
      // the card page loads only its own board (#214), so its own error state shows, never the RootBoundary
      ['card page', `widget/${motionCard}/`, `!!document.querySelector('.wp .load-failed')`],
    ] as const).map(([where, path, failed]) => async () => {
      const p = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false })
      try {
        await quiet(p, base)
        const hits = await breakChunk(p)
        await p.cdp('Page.navigate', { url: base + path })
        const shown = await p.waitFor(failed, 20000)
        await sleep(6000) // a loop would keep fetching here
        const reloaded = await p.js<boolean>(`!!sessionStorage.getItem('dot480:stale-reload')`)
        assert(`missing chunk, ${where}: the error state shows`, shown)
        assert(`missing chunk, ${where}: at most ${MAX_TRIES} requests for it`, hits.n > 0 && hits.n <= MAX_TRIES, `${hits.n} requests`)
        assert(`missing chunk, ${where}: the page reloaded once for the new deploy`, reloaded)
        if (where === 'browse') {
          await p.js(`document.querySelector('.browse-item')?.scrollIntoView({ block: 'center' }), 1`); await sleep(400)
          await shot(p, 'browse-missing-chunk')
        }
      } finally { await p.close() }
    }),
    // ── a view's own chunk fails where the page can't reload (docs/STATE-MACHINES.md A2): the reload gap is used up, or
    // the browser is offline. The view shows its error state; the page around it (header, footer) stays, no crash screen ──
    ...(browseChunk ? (['gap used', 'offline'] as const).map(how => async () => {
      const p = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false })
      try {
        await quiet(p, base)
        const viewFailed = `!!document.querySelector('main .load-failed') && !document.querySelector('.root-crash') && !!document.querySelector('.topbar')`
        if (how === 'gap used') {
          await p.js(`(sessionStorage.setItem('dot480:stale-reload', String(Date.now())), 1)`)
          const hits = { n: 0 }
          p.on('Fetch.requestPaused', e => { hits.n++; void p.cdp('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 404, body: Buffer.from('gone').toString('base64') }).catch(() => {}) })
          await p.cdp('Fetch.enable', { patterns: [{ urlPattern: `*/assets/${browseChunk}*` }] })
          await p.cdp('Page.navigate', { url: base })
        } else {
          // a board first (ALL's chunk is not fetched there), then ALL while offline
          await p.cdp('Page.navigate', { url: `${base}motion/` })
          await p.waitFor(`!!document.querySelector('.board-grid canvas')`, 20000)
          await sleep(2500) // the idle parts (hero, live band, command layer) load while online
          await p.cdp('Network.enable')
          await p.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
          await p.js(`(document.querySelector('.board-tabs [data-board="all"]').click(), 1)`)
        }
        const shown = await p.waitFor(viewFailed, 20000)
        assert(`missing view chunk, ${how}: ALL shows its error state inside the page (header kept, no crash screen)`, shown)
        if (how === 'offline') assert('missing view chunk, offline: the page did not reload, and the reload stamp is unused', await p.js<boolean>(`!sessionStorage.getItem('dot480:stale-reload')`))
        if (how === 'gap used') await shot(p, 'browse-view-chunk-failed')
      } finally { await p.close() }
    }) : []),
    // ── a card page fetches its own board chunk and no other (#214) ──
    async () => {
      const p = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false })
      const out = mkdtempSync(join(tmpdir(), 'chunks-'))
      try {
        await quiet(p, base)
        await p.allowDownloads(out)
        await p.cdp('Page.navigate', { url: `${base}widget/${motionCard}/` })
        assert('card page: the card mounts', await p.waitFor(`!!document.querySelector('.wp-stage canvas')`, 20000))
        await sleep(1500)
        const fetched = () => p.js<string[]>(`performance.getEntriesByType('resource').map(e => e.name.split('/').pop())`)
        const boards = (await fetched()).filter(f => boardChunks.has(f))
        assert('card page: one board chunk, its own', boards.length === 1 && boards[0] === chunk, boards.join(' '))
        // Download SVG (MORE menu): the export code loads on use and the file arrives
        await p.js(`document.querySelector('.wp-more-btn').click(), 1`)
        await p.waitFor(`!!document.querySelector('.wp-more [role="menuitem"]')`, 5000)
        await p.js(`[...document.querySelectorAll('.wp-more [role="menuitem"]')].find(b => b.textContent.startsWith('Download SVG')).click(), 1`)
        const t0 = Date.now()
        while (!p.downloads.length && Date.now() - t0 < 10000) await sleep(200)
        assert('card page: Download SVG saves the card', p.downloads.some(d => d.name.endsWith('.svg') && d.bytes > 500), JSON.stringify(p.downloads))
        assert('card page: still one board chunk after the export', (await fetched()).filter(f => boardChunks.has(f)).length === 1)
        assert('card page: no page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
      } finally { await p.close(); rmSync(out, { recursive: true, force: true }) }
    },
  ]
  await pool(tasks, 3)

  // ── SURFACES and LOCK draw dots and keep the page responsive (sequential so CPU load doesn't skew frame gaps) ──
  for (const board of ['surfaces', 'lock']) {
    const p = await launch(1280, 900, { flags: { make: false, lab: false }, testHooks: false })
    try {
      await quiet(p, base)
      await p.cdp('Page.navigate', { url: `${base}${board}/` })
      assert(`${board}: the cards mount`, await p.waitFor(`document.querySelectorAll('.board-grid canvas').length > 0`, 20000))
      await sleep(3000)
      // the longest gap between animation frames over 4 s: a blocked main thread shows as one long gap
      const gap = await p.js<number>(`new Promise(r => { let last = performance.now(), max = 0; const end = last + 4000
        const f = now => { max = Math.max(max, now - last); last = now; now < end ? requestAnimationFrame(f) : r(Math.round(max)) }; requestAnimationFrame(f) })`, 30000)
      assert(`${board}: the main thread stays free (longest frame gap under 500 ms)`, gap < 500, `${gap} ms`)
      // lit pixels per card canvas, read through a 2D copy (cards draw with 2D, a worker bitmap or WebGL)
      const lit = await p.js<number[]>(`[...document.querySelectorAll('.board-grid .dot-card')].map(card => {
        const c = card.querySelector('canvas'); if (!c || !c.width) return 0
        const o = document.createElement('canvas'); o.width = c.width; o.height = c.height
        const g = o.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, o.width, o.height).data
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++; return n })`)
      assert(`${board}: every card draws dots`, lit.length > 0 && lit.every(n => n > 200), lit.join(' '))
      assert(`${board}: no page errors`, !p.logs.length, p.logs.slice(0, 3).join(' | '))
      await shot(p, `${board}-1280`)
    } finally { await p.close() }
  }
} finally { stop() }
done()
