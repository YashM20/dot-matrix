/**
 * The `requests` slice (#794 CDN budget): how many requests one visit sends to the server, counted at the server, the
 * way the CDN counts them. Each side gets its own counting server here: `vercel.json`'s routes and headers (the side's
 * own copy next to its dist, `<dist>/../vercel.json`, else the harness's), and Vercel's default `Cache-Control`
 * (`public, max-age=0, must-revalidate`) with an ETag and a 304 where `vercel.json` sets none, so a warm visit
 * revalidates what Vercel would make it revalidate. Every request counts, a 304 too: the CDN counts it.
 *
 * Each scenario is a fresh Chrome as a visitor's (no probe hooks, the flags' own defaults), desktop with a mouse:
 *   home.cold     `/` from an empty cache, until the server has had no request for 2 s (at least 4 s after load)
 *   home.spec     then the pointer rests 2 s on the HOW IT WORKS link: what the speculation rules fetch
 *   home.hover    then the pointer rests 400 ms on each of 3 cards: the card prefetch on intent (#752)
 *   home.warm     then about:blank and `/` again: a return visit with the HTTP cache
 *   board.cold, board.warm   the same for `/mosaic/`
 *   card.cold     `/widget/timer/`, then card.back: its back control, to its board in the app; card.warm
 *   phone.cold    `/` at Lighthouse's phone size with touch
 * Each count is split by `Sec-Fetch-Dest` (document, script, style, font, manifest, image, worker, fetch, other) and
 * the speculative ones (`Sec-Purpose`). One run a side per rate step 1 only: the counts don't depend on the CPU rate.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join } from 'node:path'
import { launch, sleep, type Page } from '../../lib/cdp'
import { headersFor, readVercel, route } from '../vercel-routes'
import type { Report } from './report'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}
export interface Hit { at: number; path: string; status: number; dest: string; purpose: string }
export interface Counter { url: string; log: Hit[]; stop: () => void }

/** A counting server for one built site, routed and headed by its `vercel.json`. */
export async function countingServer(port: number, dist: string): Promise<Counter> {
  const own = join(dirname(dist.replace(/[\\/]+$/, '')), 'vercel.json')
  const vercel = readVercel(existsSync(own) ? own : 'vercel.json'), log: Hit[] = []
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost'), path = decodeURIComponent(url.pathname)
    const hit = (status: number) => log.push({ at: performance.now(), path, status, dest: String(req.headers['sec-fetch-dest'] ?? ''), purpose: String(req.headers['sec-purpose'] ?? req.headers.purpose ?? '') })
    const o = route(vercel, dist, path + url.search), headers: Record<string, string> = headersFor(vercel, path)
    if ('redirect' in o) { hit(308); res.writeHead(o.permanent ? 308 : 307, { ...headers, Location: o.redirect }); res.end(); return }
    const file = 'file' in o ? o.file : '404.html', status = 'file' in o ? 200 : 404
    let body: Buffer
    try { body = readFileSync(join(dist, file)) } catch { hit(404); res.writeHead(404); res.end(); return }
    if (!Object.keys(headers).some(k => k.toLowerCase() === 'cache-control')) headers['Cache-Control'] = 'public, max-age=0, must-revalidate'
    const etag = `"${createHash('sha1').update(body).digest('base64url').slice(0, 16)}"`
    if (status === 200 && req.headers['if-none-match'] === etag) { hit(304); res.writeHead(304, { ...headers, ETag: etag }); res.end(); return }
    hit(status)
    res.writeHead(status, { ...headers, ETag: etag, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  return new Promise(ok => server.listen(port, () => ok({ url: `http://localhost:${port}/`, log, stop: () => { server.closeAllConnections(); server.close() } })))
}

const KINDS = ['document', 'script', 'style', 'font', 'manifest', 'image', 'worker', 'fetch', 'other'] as const
const kind = (h: Hit) => {
  const d = h.dest === 'empty' ? 'fetch' : h.dest === 'sharedworker' || h.dest === 'serviceworker' ? 'worker' : h.dest
  if ((KINDS as readonly string[]).includes(d)) return d
  return /\.js$/.test(h.path) ? 'script' : /\.css$/.test(h.path) ? 'style' : 'other'
}

export interface RequestsCtx { counter: () => Counter; report: () => Report; errorsOf: (p: Page) => void; notes: () => string[] }

/** Adds one scenario's counts: total, per kind, speculative, and the paths in a note on the first run. */
function count(ctx: RequestsCtx, scenario: string, hits: Hit[], first: boolean) {
  const r = ctx.report()
  r.add(scenario, 'requests', 1, hits.length, 'count')
  for (const k of KINDS) r.add(scenario, `req_${k}`, 1, hits.filter(h => kind(h) === k).length, 'count')
  r.add(scenario, 'req_speculative', 1, hits.filter(h => h.purpose).length, 'count')
  r.add(scenario, 'req_304', 1, hits.filter(h => h.status === 304).length, 'count')
  if (first) ctx.notes().push(`${scenario}: ${hits.length} requests: ${hits.map(h => `${h.path}${h.status === 304 ? ' (304)' : ''}${h.purpose ? ` [${h.purpose}]` : ''}`).join(', ')}`)
}

/** Waits until the server has had no request for `quietMs` (at least `minMs`, at most 20 s). */
async function idle(c: Counter, minMs = 4000, quietMs = 2000) {
  const t0 = performance.now()
  await sleep(minMs)
  while (performance.now() - t0 < 20_000) {
    const last = c.log.length ? c.log[c.log.length - 1].at : 0
    if (performance.now() - last >= quietMs) return
    await sleep(250)
  }
}

/** The requests since `from` (a log index), then the log's new end. */
const since = (c: Counter, from: number) => c.log.slice(from)

async function visitor(mobile: boolean): Promise<Page> {
  const p = await launch(mobile ? 412 : 1280, mobile ? 823 : 800, { testHooks: false, flags: { make: null, lab: null }, mouse: !mobile })
  if (mobile) {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true })
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  }
  return p
}

async function at(p: Page, sel: string, nth = 0) {
  return p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelectorAll(${JSON.stringify(sel)})[${nth}]; if (!el) return null
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) }
  })()`)
}

/** Cold load of `path`, then `then` on the same page, then a warm return visit. */
async function visit(ctx: RequestsCtx, name: string, path: string, first: boolean, then?: (p: Page) => Promise<void>, mobile = false) {
  const c = ctx.counter(), p = await visitor(mobile)
  try {
    let from = c.log.length
    await p.cdp('Page.navigate', { url: c.url + path.replace(/^\//, '') })
    await p.waitFor(`document.readyState === 'complete'`, 30_000)
    await idle(c)
    count(ctx, `${name}.cold`, since(c, from), first)
    if (mobile) return
    if (then) await then(p)
    from = c.log.length
    await p.cdp('Page.navigate', { url: 'about:blank' })
    await sleep(500)
    await p.cdp('Page.navigate', { url: c.url + path.replace(/^\//, '') })
    await p.waitFor(`document.readyState === 'complete'`, 30_000)
    await idle(c)
    count(ctx, `${name}.warm`, since(c, from).filter(h => h.path !== '/about:blank'), first)
    ctx.errorsOf(p)
  } finally { await p.close() }
}

export async function requests(ctx: RequestsCtx, rate: number, first: boolean) {
  if (rate !== 1) return
  await visit(ctx, 'home', '/', first, async p => {
    const c = ctx.counter()
    // speculation: rest on HOW IT WORKS (moderate eagerness starts on a 200 ms hover)
    let from = c.log.length
    const link = await at(p, 'a[href="/blog/dot-matrix-essay/"]')
    if (link) { await p.mouse('mouseMoved', link.x, link.y, 0); await sleep(2000); await idle(c, 500, 1500) } else ctx.notes().push('home.spec: no HOW IT WORKS link')
    count(ctx, 'home.spec', since(c, from), first)
    // the card prefetch on intent: 400 ms on each of three cards
    await p.mouse('mouseMoved', 4, 4, 0)
    await p.js(`window.scrollTo({ top: 0, behavior: 'instant' }), 1`)
    from = c.log.length
    for (let i = 0; i < 3; i++) {
      const card = await at(p, '.browse-item', i)
      if (!card) { ctx.notes().push(`home.hover: no card ${i}`); break }
      await p.mouse('mouseMoved', card.x, card.y, 0)
      await sleep(400)
    }
    await p.mouse('mouseMoved', 4, 4, 0)
    await idle(c, 500, 1500)
    count(ctx, 'home.hover', since(c, from), first)
  })
  await visit(ctx, 'board', '/mosaic/', first)
  await visit(ctx, 'card', '/widget/timer/', first, async p => {
    const c = ctx.counter(), from = c.log.length
    const back = await at(p, '.wp-top a.pill-btn')
    if (!back) { ctx.notes().push('card.back: no back control'); return }
    await p.mouse('mouseMoved', back.x, back.y, 0)
    await sleep(100)
    await p.mouse('mousePressed', back.x, back.y, 1)
    await p.mouse('mouseReleased', back.x, back.y, 0)
    await p.waitFor(`!document.querySelector('.wp-stage') && !!document.querySelector('.board-grid .dot-card')`, 15_000)
    await idle(c, 1500, 1500)
    count(ctx, 'card.back', since(c, from), first)
    if (first) ctx.notes().push(`card.back: landed on ${await p.js('location.pathname')}`)
  })
  await visit(ctx, 'phone', '/', first, undefined, true)
}
