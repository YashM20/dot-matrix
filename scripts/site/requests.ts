/**
 * Files a cold page view fetches before it runs anything lazy (#794, the CDN budget: every file is one request to the
 * CDN, and the free plan has a monthly cap). Read from a built `dist/` with no browser: the document, the speculation
 * rules its header names, what its `<head>` links (stylesheet, font, icons, manifest, entry script, module and style
 * preloads), and every chunk those scripts import statically. What the page loads later (the worker, idle chunks, a
 * card's data) comes on top; the perf-ab `requests` slice counts a whole visit in a browser.
 *
 * `--check` fails when a page passes its limit (`LIMITS`, the count when the limit was set plus a little room), so
 * a change that splits the code into more files has to say why and raise it. The limits cover `/`, every board page,
 * every card page and the blog index; a page kind's count is its largest page's.
 *
 *   pnpm exec tsx scripts/site/requests.ts [--dist <dir>] [--check]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { boardIds } from '../../src/widgets/manifest'

/** The most files a cold view of each kind fetches before anything lazy. Before the chunk groups (#794): 45 on `/`, 57 on the
 * largest board page (/mirror/), 68 on the largest card page and 14 on the blog; after: 22, 37, 45 and 14 (one each for the
 * part of `cards` the blog and the lab share, #897). */
export const LIMITS = { home: 22, board: 37, card: 45, blog: 14 } as const
type Kind = keyof typeof LIMITS

const argv = process.argv.slice(2)
const DIST = argv.includes('--dist') ? argv[argv.indexOf('--dist') + 1] : 'dist'

const head = (html: string) => html.slice(0, Math.max(0, html.indexOf('</head>')))
/** What Chromium fetches from a page's `<head>`: not the apple-touch-icon (Safari's) or the canonical link. */
const FETCHED = /<(?:link|script)\b[^>]*>/g
function headFiles(html: string): string[] {
  return [...head(html).matchAll(FETCHED)].map(m => m[0]).filter(t => /\brel="(stylesheet|preload|modulepreload|icon|manifest)"|<script\b[^>]*\bsrc=/.test(t))
    .map(t => /\b(?:href|src)="([^"]+)"/.exec(t)?.[1]).filter((u): u is string => !!u && u.startsWith('/'))
}

/** Static imports of a built chunk (`from"./x.js"`, `import"./x.js"`), never `import("./x.js")`. */
const staticImports = (dist: string, file: string) => {
  const p = join(dist, 'assets', file)
  return existsSync(p) ? [...readFileSync(p, 'utf8').matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map(m => `/assets/${m[1]}`) : []
}

/** The files a cold view of `page` (an HTML file in `dist`) fetches before anything lazy, in a stable order. */
export function coldFiles(dist: string, page: string): string[] {
  const html = readFileSync(join(dist, page), 'utf8'), seen = new Set<string>(['document', '/speculation-rules.json'])
  const stack = headFiles(html)
  for (let f = stack.shift(); f !== undefined; f = stack.shift()) {
    if (seen.has(f)) continue
    seen.add(f)
    if (/^\/assets\/[^/]+\.js$/.test(f)) stack.push(...staticImports(dist, f.slice('/assets/'.length)))
  }
  return [...seen]
}

/** Every built page of each kind. */
function pagesOf(dist: string): Record<Kind, string[]> {
  const has = (p: string) => existsSync(join(dist, p))
  const widget = join(dist, 'widget')
  const cards = existsSync(widget) ? readdirSync(widget).filter(d => statSync(join(widget, d)).isDirectory()).map(d => `widget/${d}/index.html`).filter(has) : []
  const boards = boardIds.map(id => `${id}/index.html`).filter(has)
  return { home: ['index.html'], board: boards, card: cards, blog: ['blog/index.html'].filter(has) }
}

export function requestCounts(dist = DIST) {
  const pages = pagesOf(dist)
  return (Object.keys(LIMITS) as Kind[]).map(kind => {
    const rows = pages[kind].map(p => ({ page: p, files: coldFiles(dist, p) })).sort((a, b) => b.files.length - a.files.length)
    return { kind, pages: rows.length, worst: rows[0], limit: LIMITS[kind] }
  })
}

if (/[\\/]scripts[\\/]site[\\/]requests\.ts$/.test(process.argv[1] ?? '')) {
  if (!existsSync(join(DIST, 'index.html'))) { console.error(`requests: no ${DIST}/index.html (build first)`); process.exit(1) }
  let bad = 0
  for (const r of requestCounts()) {
    if (!r.worst) { console.log(`✗ requests: no ${r.kind} page in ${DIST}`); bad++; continue }
    const n = r.worst.files.length, ok = n <= r.limit
    if (!ok) bad++
    console.log(`${ok ? '✓' : '✗'} requests: a cold ${r.kind} view fetches at most ${r.limit} files before anything lazy: ${n} on /${relative('.', r.worst.page).replace(/\\/g, '/').replace(/index\.html$/, '')} (largest of ${r.pages})`)
    if (!ok || argv.includes('--list')) console.log(`    ${r.worst.files.join(' ')}`)
  }
  if (bad && argv.includes('--check')) { console.error(`requests: ${bad} page kind(s) over the limit: merge the new files into a chunk the view already loads (scripts/site/chunking.ts), or raise LIMITS with the reason`); process.exit(1) }
}
