/**
 * Serves a built `dist/` the way Vercel would (`./vercel-routes.ts`): redirects with their status (the query kept),
 * files, rewrites, `dist/404.html` with a 404, the `vercel.json` headers, and brotli or gzip for text, as Vercel
 * compresses. `vite preview` answers every unknown path with index.html and a 200, which hides broken links and soft
 * 404s. Lighthouse (`scripts/ci/lighthouse.ts`, in the probes and seo-audit workflows) and lychee run against this.
 * No dependencies. The functions in `api/` don't run here. Two reads every visit may make have a stand-in (`READS`): the
 * card pages' likes answer with no counts, so a card page holds its like row as the live site does (a 404 drops the row
 * and moves what is under it, #777), and TRENDING with no cards, as a 404 there is a console error, which costs every page
 * 4 points of Lighthouse's best practices that the live site doesn't lose (#804).
 *
 * Compression runs off the request path (#641): Vercel serves its static files already compressed, and brotli at its
 * best level takes about a second on a 200 kB chunk. Done in the request, the first visit to a route waited on it, one
 * file at a time (Lighthouse's first run of a card page: 0.9 s TTFB on the shared chunks, LCP 3.4 to 3.6 s against
 * 0.91 s on the runs after). So `warm` compresses every text file in dist/assets, and the pages it names, before the
 * server answers, and a file it missed compresses on the thread pool without holding up the others.
 *
 *   npx tsx scripts/site/serve.ts [port=4321]
 */
import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, gzip } from 'node:zlib'
import { headersFor, readVercel, route } from './vercel-routes'

const DIST = 'dist'
/** The API reads answered here, as the live site answers them with nothing liked. */
export const READS: Readonly<Record<string, string>> = { '/api/likes/widgets': '{"w":{}}', '/api/likes/trending': '{"t":[]}' }
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.md': 'text/markdown; charset=utf-8',
}
const TEXT = /^(text\/|application\/(json|manifest\+json|xml|wasm)|image\/svg)/
const isText = (file: string) => TEXT.test(TYPES[extname(file)] ?? '')
const br = promisify(brotliCompress), gz = promisify(gzip)

/**
 * Start the server on `port`; `stop` closes it. `warm`: with it the server first brotli-compresses every text file in
 * dist/assets and the files these paths route to (the pages an audit will load), as a browser asks for them.
 */
export async function serveVercel(port: number, warm?: readonly string[]): Promise<{ url: string; stop: () => void }> {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('no dist/: run `npx vite build` first')
  const vercel = readVercel(), packed = new Map<string, Promise<Buffer>>()
  const pack = (enc: 'br' | 'gzip', file: string, body: Buffer) => {
    const key = `${enc}:${file}`
    return packed.get(key) ?? packed.set(key, enc === 'br' ? br(body) : gz(body)).get(key)!
  }
  if (warm) {
    const assets = readdirSync(join(DIST, 'assets'), { recursive: true, encoding: 'utf8' }).map(f => join('assets', f).replace(/\\/g, '/'))
    const pages = warm.map(p => route(vercel, DIST, p)).flatMap(o => ('file' in o ? [o.file] : []))
    const files = [...new Set([...assets, ...pages])].filter(isText)
    const t0 = performance.now()
    await Promise.all(files.map(f => pack('br', f, readFileSync(join(DIST, f)))))
    console.log(`serve: ${files.length} files compressed ahead in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost'), path = decodeURIComponent(url.pathname)
    if (Object.hasOwn(READS, path)) { res.writeHead(200, { 'Content-Type': TYPES['.json'] }); res.end(READS[path]); return }
    const o = route(vercel, DIST, path + url.search), headers = headersFor(vercel, path)
    // Vercel keeps the request's query on a redirect, merged into the destination's
    if ('redirect' in o) { res.writeHead(o.permanent ? 308 : 307, { ...headers, Location: o.redirect + (url.search ? (o.redirect.includes('?') ? '&' : '?') + url.search.slice(1) : '') }); res.end(); return }
    // a Content-Type set in vercel.json wins, as on Vercel (the rules file must be application/speculationrules+json, #707)
    const set = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1]
    const file = 'file' in o ? o.file : '404.html', status = 'file' in o ? 200 : 404, type = set ?? TYPES[extname(file)] ?? 'application/octet-stream'
    let body: Buffer
    try { body = readFileSync(join(DIST, file)) } catch { res.writeHead(404); res.end(); return }
    const accept = String(req.headers['accept-encoding'] ?? ''), enc = !TEXT.test(type) ? '' : /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : ''
    if (enc) body = await pack(enc, file, body)
    const rest = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'content-type'))
    res.writeHead(status, { ...rest, 'Content-Type': type, ...(enc ? { 'Content-Encoding': enc, Vary: 'Accept-Encoding' } : {}) })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  return new Promise(ok => server.listen(port, () => ok({ url: `http://localhost:${port}/`, stop: () => { server.closeAllConnections(); server.close() } })))
}

if (/[\\/]scripts[\\/]site[\\/]serve\.ts$/.test(process.argv[1] ?? '')) {
  const s = await serveVercel(Number(process.argv[2] ?? 4321))
  console.log(`serve: dist/ with vercel.json routing on ${s.url}`)
}
