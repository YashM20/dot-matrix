/**
 * Checks the SEO step's output in a built `dist/` (issue #146; `scripts/site/seo.ts`). Run after the build, in CI too:
 *  - routing: `vercel.json` played against `dist/` (redirects, then files, then rewrites, else 404.html), under both
 *    readings of a `source` (exact, and case-insensitive with an optional trailing slash). Every route shape the app
 *    supports (`src/site/routes.ts`, `src/site/views.ts`) still serves a page, and the app's own resolver opens the
 *    right view on the ones that fall back to index.html; board aliases redirect; unknown paths and short links get the
 *    404 page (`scripts/site/short-links.ts` checks every id without a build);
 *  - posts behind a release flag that is off: no page, not in the sitemap or the index, and blog.html is noindex;
 *  - the sitemap: one URL per canonical page, each served by a built file whose canonical is that URL (absolute when
 *    `SITE_URL` / `VERCEL_PROJECT_PRODUCTION_URL` is set), and robots.txt names it;
 *  - the crawlable roots: a board page has its h1, blurb and a link to every card; widget pages link their board; the
 *    home page links every board; markdown posts carry their headings; nothing is hidden with `display:none`;
 *  - JSON-LD: every block in every built page parses, no page repeats a type, home has `WebSite`, a board `CollectionPage`;
 *  - heads: every sitemap page has its own title (30 to 65 characters) and description (no shouted words on boards and
 *    cards), one h1, and OG / Twitter images that are built 1200×630 PNGs; redirects take one hop; no HTML comment holds
 *    `--` (the W3C checker flags it);
 *  - first paint (#780): every sitemap page carries a static copy of its largest text;
 *  - floors (#540 Phase B): card pages carry enough words and internal links, and the essay its whole text with a
 *    board link in every section; no dead ends (#540 part 2): every card page reads a post, boards name the next one,
 *    posts link their cards by name and their boards, and the blog index and ABOUT link boards.
 *
 *   npx tsx scripts/site/seo-check.ts   → exit 1 on a failure
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checker } from '../lib/check'
import { boardAliases, boardIds, boardManifest, cardAliases, nextBoard } from '../../src/widgets/manifest'
import { removedCards } from '../../src/widgets/removed'
import { categories, categoryAliases, categoryIds, categoryOf } from '../../src/widgets/categories'
import { deShout, titleCase } from '../../src/site/meta'
import { ABOUT_PATH } from '../../src/site/paths'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { viewFromUrl } from '../../src/site/views'
import { ESSAY_SLUG, FLAGGED_POSTS, groupedPosts, POSTS, postPath } from '../../src/blog/posts'
import { ESSAY_SECTIONS } from '../../src/essay/text'
import { boardIntros, introPost } from '../../src/widgets/intros'
import { parse } from '../../src/blog/markdown'
import { cardsOf, origin, readWidgets } from './seo'
import { esc, STATIC_CLASS } from './seo-html'
import { staticHeads } from './board-head-html'
import { RAIL } from './rail-html'
import { NAME_TABLE_ID } from '../../src/components/dotNameTable'
import { blogBoards } from '../../src/blog/post-cards'
import { flag } from '../../src/site/flags'
import { readVercel, route as routeIn, show } from './vercel-routes'

const DIST = 'dist'
const { assert, done } = checker('seo')
if (!existsSync(join(DIST, 'sitemap.xml'))) { assert('seo: dist/sitemap.xml exists (run the build first)', false); done() }

// ── routing: vercel.json against dist/ (./vercel-routes.ts) ──
const vercel = readVercel()
const route = (path: string, exact: boolean) => routeIn(vercel, DIST, path, exact)

const widgets = readWidgets(), sample = widgets[0], lock = widgets.find(w => w.slug.startsWith('lock-'))
/** [path, what it must serve: a file, `→ <to>` for a redirect, or 404]; `view` checks the app opens it. */
const CASES: [path: string, want: string, view?: (v: ReturnType<typeof viewFromUrl>) => boolean][] = [
  ['/', 'index.html', v => v.view === 'EXPLORE' && v.all], ['/index.html', 'index.html'], ['/browse', '→ /'], ['/browse/', '→ /'], ['/about', 'about/index.html', v => v.view === 'ABOUT'], ['/about/', 'about/index.html', v => v.view === 'ABOUT'], ['/About/', 'about/index.html', v => v.view === 'ABOUT'], ['/ABOUT', 'about/index.html', v => v.view === 'ABOUT'], ['/?about', '→ /about/'], ['/index.html?about', '→ /about/'], ['/?skin=crt', 'index.html'],
  ...boardIds.flatMap(id => [[`/${id}/`, `${id}/index.html`], [`/${id}`, `${id}/index.html`]] as [string, string][]),
  // the category pages (#724): their own built page, and the app opens the category; an old category id (an alias) too
  ...categoryIds.flatMap(id => [`/${id}/`, `/${id}`].map(p => [p, `${id}/index.html`, v => v.view === 'EXPLORE' && v.category === id && !v.all]) as typeof CASES),
  ...Object.entries(categoryAliases).flatMap(([a, to]) => [`/${a}/`, `/${a}`].map(p => [p, `→ /${to}/`]) as typeof CASES),
  ...Object.entries(boardAliases).flatMap(([a, to]) => [[`/${a}`, `→ /${to}/`], [`/${a}/`, `→ /${to}/`]] as [string, string][]),
  // every card's page, by slug and uid, with and without the trailing slash, and its short link: each serves its own
  // built page (#540, #597)
  ...widgets.flatMap(w => [w.slug, w.uid].flatMap(k => [[`/widget/${k}/`, `widget/${k}/index.html`], [`/widget/${k}`, `widget/${k}/index.html`]]).concat([[`/${w.uid}/`, `${w.uid}/index.html`], [`/${w.uid}`, `${w.uid}/index.html`]]) as [string, string][]),
  [`/widget/${sample.slug}`, `widget/${sample.slug}/index.html`, v => v.widget?.key === sample.slug], [`/${sample.uid}`, `${sample.uid}/index.html`, v => v.widget?.key === sample.uid],
  // the glyph board became lock: its old card links redirect in one hop to the card's canonical page
  ...(lock ? [`/widget/glyph-${lock.slug.slice(5)}/`, `/widget/glyph-${lock.slug.slice(5)}`].map(p => [p, `→ /widget/${lock.slug}/`]) as typeof CASES : []),
  // a renamed card (cardAliases, e.g. sq-tetris → sq-stack, #188): its old link redirects in one hop to the new page
  ...Object.entries(cardAliases).flatMap(([old, to]) => [[`/widget/${old}/`, `→ /widget/${to}/`], [`/widget/${old}`, `→ /widget/${to}/`]] as typeof CASES),
  // retired cards (#364): their slug and uid links redirect in one hop to the board they lived on
  ...Object.entries(removedCards).flatMap(([slug, [uid, board]]) => [`/widget/${slug}/`, `/widget/${uid}`, `/${uid}`].map(p => [p, `→ /${board}/`]) as typeof CASES),
  // a short link typed with capitals reaches the app, which lowercases it (an unknown one gets its noindex missing page)
  [`/${sample.uid.toUpperCase()}`, 'index.html', v => v.widget?.key === sample.uid], ['/AB12CD34/', 'index.html', v => v.widget?.key === 'ab12cd34'],
  ['/blog', 'blog/index.html'], ['/blog/', 'blog/index.html'], ...POSTS.flatMap(p => [[postPath(p.slug), `blog/${p.slug}/index.html`], [`/blog/${p.slug}`, `blog/${p.slug}/index.html`]] as [string, string][]),
  // no soft 404s (#540): a card or post that does not exist gets the 404 page, not the app's shell with a 200
  // and a short link no card has (#597): uid-shaped, so only the missing built page tells it apart
  ...['/widget/nope/', '/widget/nope', '/widget/ab12cd34/', '/ab12cd34', '/ab12cd34/', '/12345678', '/@acme/widget/timer/', '/blog/nope/', '/blog/nope', '/blog/nope/x'].map(p => [p, '404'] as [string, string]),
  // a card link typed with capitals reaches the app, which lowercases the key (no built page has capitals); an unknown
  // one there gets the app's missing page, marked noindex
  [`/widget/${sample.slug.toUpperCase()}/`, 'index.html', v => v.widget?.key === sample.slug], [`/widget/${sample.uid.toUpperCase()}`, 'index.html', v => v.widget?.key === sample.uid],
  ['/widget/NOPE/', 'index.html', v => v.widget?.key === 'nope'],
  // a post behind a release flag the build left out: blog.html, so the flag turned on in the browser still opens it
  ...FLAGGED_POSTS.filter(s => !POSTS.some(p => p.slug === s)).flatMap(s => [[postPath(s), 'blog.html'], [`/blog/${s}`, 'blog.html']] as [string, string][]),
  ['/essay', '→ /blog/dot-matrix-essay/'], ['/essay/', '→ /blog/dot-matrix-essay/'], ['/essay.html', '→ /blog/dot-matrix-essay/'],
  ['/lab', 'lab/index.html'], ['/lab/', 'lab/index.html'], ['/lab/motion-lab.html', 'lab/motion-lab.html'],
  ['/privacy', 'privacy.html'], ['/privacy/', 'privacy.html'], ['/terms', 'terms.html'], ['/terms/', 'terms.html'],
  ['/sitemap.xml', 'sitemap.xml'], ['/robots.txt', 'robots.txt'], ['/404.html', '404.html'], ['/widgets.json', 'widgets.json'], ['/og/default.png', 'og/default.png'], ['/favicon.svg', 'favicon.svg'], ['/favicon.ico', 'favicon.ico'],
  // the shadcn registry, when the build wrote it (`pnpm registry:build`): static JSON, no SPA fallback
  ...(existsSync(join(DIST, 'r/matrix-core.json')) ? [['/r/registry.json', 'r/registry.json'], ['/r/matrix-core.json', 'r/matrix-core.json'], ['/r/matrix-nope.json', '404']] as [string, string][] : []),
  ...['/nope', '/nope/', '/no/such/page', '/light/extra', '/widget/', '/widget/a/b', '/assets/missing.js', '/og/missing.png', '/sketches', '/lab/motion-lab/x', '/embed/x'].map(p => [p, '404'] as [string, string]),
]
for (const exact of [true, false]) {
  const bad = CASES.flatMap(([path, want, view]) => {
    const o = route(path, exact), got = show(o)
    if (got !== want) return [`${path}: ${got}, want ${want}`]
    if (view && 'file' in o && !view(viewFromUrl(path.includes('?') ? path.slice(path.indexOf('?')) : '', path.split('?')[0]))) return [`${path}: the app does not open the expected view`]
    // one hop: a redirect lands on a page, never on another redirect
    if ('redirect' in o && !('file' in route(o.redirect, true))) return [`${path}: redirect chain via ${o.redirect} (${show(route(o.redirect, true))})`]
    return []
  })
  assert(`seo: vercel.json routes all ${CASES.length} cases as expected, reading sources ${exact ? 'exactly (as Vercel does)' : 'loosely (any case, optional trailing slash)'}`, !bad.length, bad.slice(0, 6).join('; '))
}
const boardRule = vercel.rewrites.find(r => r.source.startsWith('/:board('))?.source ?? ''
assert('seo: the board rewrite in vercel.json lists every board id (add a new board there)', boardRule === `/:board(${boardIds.join('|')})`, boardRule)
const categoryRule = vercel.rewrites.find(r => r.source.startsWith('/:category('))?.source ?? ''
assert('seo: the category rewrite in vercel.json lists every category id (#724: add a new or renamed category there)', categoryRule === `/:category(${categoryIds.join('|')})`, categoryRule)
const uidRule = vercel.rewrites.find(r => r.source.startsWith('/:uid('))
assert('seo: the lowercase short-link rewrite goes to the card page the build wrote, so an unknown id gets the 404 page (#597)', uidRule?.destination === '/:uid/index.html', JSON.stringify(uidRule))
const flagged = vercel.rewrites.filter(r => r.destination === '/blog.html').map(r => r.source)
assert('seo: vercel.json sends exactly the flagged posts (FLAGGED_POSTS) to blog.html, both slash forms', flagged.join(' ') === [`/blog/:slug(${FLAGGED_POSTS.join('|')})`, `/blog/:slug(${FLAGGED_POSTS.join('|')})/`].join(' '), flagged.join(' '))

// ── sitemap + robots ──
const xml = readFileSync(join(DIST, 'sitemap.xml'), 'utf8'), locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'))
const expected = 1 + categoryIds.length + boardIds.length + 1 + widgets.length + 1 + POSTS.length + (flag('lab') ? 3 : 2)
assert(`seo: sitemap.xml lists ${expected} URLs (home, categories, boards, about, widgets, blog, posts, lab, privacy, terms), none twice`, locs.length === expected && new Set(locs).size === locs.length, `${locs.length} URLs`)
const noCategory = categoryIds.filter(id => !locs.includes(`${origin}/${id}/`))
assert(`seo: the sitemap lists all ${categoryIds.length} category pages (#724)`, !noCategory.length, noCategory.join(', '))
const strayWidget = locs.filter(l => l.includes('/widget/') && !widgets.some(w => l === origin + w.url))
assert('seo: the sitemap lists widgets by their canonical slug URL only (no uid or alias forms)', !strayWidget.length, strayWidget.slice(0, 3).join(', '))
if (origin) assert(`seo: every sitemap URL is absolute on ${origin}`, locs.every(l => l.startsWith(`${origin}/`)))
const canonicalOf = (f: string) => /<link rel="canonical" href="([^"]+)"/.exec(readFileSync(join(DIST, f), 'utf8'))?.[1]?.replace(/&amp;/g, '&')
const badLoc = locs.flatMap(l => { const o = route(l.slice(origin.length), true); return !('file' in o) ? [`${l}: ${show(o)}`] : canonicalOf(o.file) !== l ? [`${l}: canonical ${canonicalOf(o.file)}`] : [] })
assert('seo: every sitemap URL is served by a built page whose canonical is that URL', !badLoc.length, badLoc.slice(0, 6).join('; '))
// internal links (#540 part 1): every <a href> on a sitemap page that stays on the site reaches a built file in one
// request, never a 404 or a redirect, and a page it reaches is named by its canonical URL (`/privacy`, not `/privacy/`),
// so a crawler spends no hop and no duplicate URL on it. Query and hash are left off. The registry's JSON (/r/) counts
// only when the build wrote it (`pnpm registry:build`, as CI and Vercel do).
// the site's own origin for resolving hrefs (a stand-in without one); a link to it, by any form, is internal
const SITE = origin || 'https://site.invalid'
const registryBuilt = existsSync(join(DIST, 'r')), linkOutcome = new Map<string, string>()
const linkBad = new Set<string>()
for (const l of locs) {
  const o = route(l.slice(origin.length), true)
  if (!('file' in o)) continue
  for (const [, raw] of readFileSync(join(DIST, o.file), 'utf8').matchAll(/<a\b[^>]*?\shref="([^"]+)"/g)) {
    // resolved against the page, so a relative link (`../../privacy/`) is checked like the absolute one it means
    const base = new URL(l.slice(origin.length) || '/', SITE), at = new URL(raw.replace(/&amp;/g, '&'), base)
    if (at.origin !== SITE) continue
    const path = at.pathname
    if (!registryBuilt && path.startsWith('/r/')) continue
    let why = linkOutcome.get(path)
    if (why === undefined) {
      const to = route(path, true), canon = 'file' in to && to.file.endsWith('.html') ? canonicalOf(to.file) : undefined
      why = !('file' in to) ? show(to) : canon && canon !== origin + path ? `not canonical (${canon})` : ''
      linkOutcome.set(path, why)
    }
    if (why) linkBad.add(`${l.slice(origin.length) || '/'} links ${path}: ${why}`)
  }
}
assert(`seo: every internal link on the ${locs.length} sitemap pages (${linkOutcome.size} paths) reaches a built page by its canonical URL, with no 404 or redirect`,
  !linkBad.size, [...linkBad].slice(0, 6).join('; '))
const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8')
assert('seo: robots.txt allows crawling' + (origin ? ' and names the absolute sitemap URL' : ''), /^User-agent: \*$/m.test(robots) && !/^Disallow: \/$/m.test(robots) && (!origin || robots.includes(`Sitemap: ${origin}/sitemap.xml`)), robots.replace(/\n/g, ' | '))

// ── every sitemap page's head: a title and description no other page has, one h1, OG and Twitter image tags
// naming a built 1200×630 PNG ──
const titles = new Map<string, string[]>(), descs = new Map<string, string[]>(), headBad: string[] = [], caps: string[] = [], pngs = new Map<string, string>()
const pngSize = (f: string) => { const b = readFileSync(f); return b.toString('latin1', 1, 4) === 'PNG' ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : 'not a PNG' }
for (const l of locs) {
  const o = route(l.slice(origin.length), true)
  if (!('file' in o)) continue
  const html = readFileSync(join(DIST, o.file), 'utf8'), attr = (re: RegExp) => re.exec(html)?.[1]?.replace(/&amp;/g, '&')
  const title = attr(/<title>([^<]*)<\/title>/) ?? '', desc = attr(/<meta name="description" content="([^"]*)"/) ?? ''
  // search titles: title case through `searchTitle` (src/site/meta.ts), the same in <title>, og:title and twitter:title
  const og = attr(/<meta property="og:title" content="([^"]*)"/), twt = attr(/<meta name="twitter:title" content="([^"]*)"/)
  if (titleCase(title) !== title || og !== title || twt !== title) caps.push(`${l}: "${title}" (og "${og}", twitter "${twt}")`)
  titles.set(title, [...(titles.get(title) ?? []), l]); descs.set(desc, [...(descs.get(desc) ?? []), l])
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length
  if (!title || !desc || h1 !== 1) headBad.push(`${l}: ${!title ? 'no title ' : ''}${!desc ? 'no description ' : ''}${h1} h1`)
  const img = attr(/<meta property="og:image" content="([^"]+)"/), tw = attr(/<meta name="twitter:image" content="([^"]+)"/)
  if (!img || img !== tw || !/<meta name="twitter:card" content="summary_large_image"/.test(html)) { headBad.push(`${l}: og:image ${img}, twitter:image ${tw}`); continue }
  const file = join(DIST, img.slice(origin.length)), size = pngs.get(file) ?? (existsSync(file) ? pngSize(file) : 'missing')
  pngs.set(file, size)
  if (!img.startsWith(`${origin}/`) || size !== '1200x630') headBad.push(`${l}: og:image ${img} is ${size}`)
}
const twice = (m: Map<string, string[]>) => [...m].filter(([, v]) => v.length > 1).map(([k, v]) => `"${k.slice(0, 60)}" on ${v.slice(0, 3).join(', ')}`)
assert(`seo: all ${locs.length} sitemap pages have a title, a description and one h1, and OG and Twitter images that are built 1200×630 PNGs`, !headBad.length, headBad.slice(0, 6).join('; '))
assert('seo: no two sitemap pages share a title', !twice(titles).length, twice(titles).slice(0, 4).join('; '))
assert('seo: every sitemap page title is in title case (no all-caps words but acronyms) and og:title and twitter:title match it', !caps.length, caps.slice(0, 4).join('; '))
assert('seo: no two sitemap pages share a description', !twice(descs).length, twice(descs).slice(0, 4).join('; '))
// #540 Phase B: a search result shows about 60 characters, and a two-word title says too little
const TITLE_MIN = 30, TITLE_MAX = 65, badLen = [...titles.keys()].filter(t => t.length < TITLE_MIN || t.length > TITLE_MAX)
assert(`seo: every sitemap page title is ${TITLE_MIN} to ${TITLE_MAX} characters`, !badLen.length, badLen.slice(0, 4).map(t => `"${t}" (${t.length})`).join('; '))
// board and card descriptions keep no shouted label (`HIVE`, `MICRO UI`): acronyms only (`deShout`, src/site/meta.ts)
const shouted = [...descs].filter(([d, ls]) => ls.some(l => /\/(widget\/[^/]+|[a-z0-9]+)\/$/.test(l) && !l.includes('/blog/') && !l.endsWith(ABOUT_PATH)) && deShout(d) !== d).map(([d]) => d)
assert('seo: board and card descriptions carry no all-caps words but acronyms', !shouted.length, shouted.slice(0, 3).join('; '))

// ── first paint on a phone (#780): every sitemap page's largest text is in its HTML, as a copy the app takes over ──
// `/`, the boards, the categories and ABOUT carry their static head, a card page its rail; the legal pages are plain
// HTML; a blog page and the lab paint their own top (scripts/verify/blog-posts.ts). A new kind of page fails here
// until it has a copy or a reason
const staticHead = new Map(staticHeads()), OWN_TOP = /^\/(blog\/|lab\/|privacy$|terms$)/
const noCopy = locs.flatMap(l => {
  const path = l.slice(origin.length), o = route(path, true)
  if (!('file' in o) || OWN_TOP.test(path)) return []
  const html = readFileSync(join(DIST, o.file), 'utf8'), head = staticHead.get(path)
  const ok = head ? html.includes(head.body) && html.includes(head.head) && /<link rel="preload"[^>]*as="font"/.test(html) : path.startsWith('/widget/') && html.includes(`<div class="${RAIL}" `)
  return ok ? [] : [path]
})
assert(`seo: every sitemap page's largest text is in its HTML for a phone's first paint (${staticHead.size} static heads, the card pages' rails, #780)`, !noCopy.length, noCopy.slice(0, 6).join(', '))
// the page's own dot name, drawn at build time (#794, scripts/site/dot-name-html.ts): every page with a static head
// and every card page carries it, so DotName's first commit samples nothing; scripts/verify/dot-name.ts checks its pixels
const NAME_JSON = new RegExp(`<script type="application/json" id="${NAME_TABLE_ID}">([^<]*)</script>`)
const noName = locs.flatMap(l => {
  const path = l.slice(origin.length), o = route(path, true)
  if (!('file' in o) || !(staticHead.has(path) || path.startsWith('/widget/'))) return []
  const json = NAME_JSON.exec(readFileSync(join(DIST, o.file), 'utf8'))?.[1]
  try { return json && Object.keys(JSON.parse(json)).length ? [] : [path] } catch { return [path] }
})
assert('seo: every page with a dot title carries its name drawn at build time (#794)', !noName.length, noName.slice(0, 6).join(', '))
// and its phone copy paints that name from the HTML, in the name's box (./static-name.ts; a board head's whole body is matched above)
const emptyName = locs.flatMap(l => {
  const path = l.slice(origin.length), o = route(path, true)
  if (!('file' in o) || !path.startsWith('/widget/')) return []
  const html = readFileSync(join(DIST, o.file), 'utf8')
  return html.includes(`<div class="${RAIL}" `) && !html.includes(`<div class="${RAIL}-name"><svg class="${RAIL}-w0" `) ? [path] : []
})
assert('seo: every card page\'s phone copy paints its dot name from the HTML (#794)', !emptyName.length, emptyName.slice(0, 6).join(', '))

// ── crawlable roots ──
const read = (f: string) => readFileSync(join(DIST, f), 'utf8')
const rootBlock = (html: string, id: string) => new RegExp(`<div id="${id}"><!-- seo -->([\\s\\S]*?)<!-- /seo --></div>`).exec(html)?.[1] ?? ''
const boardGaps = boardIds.flatMap(id => {
  const b = rootBlock(read(`${id}/index.html`), 'root'), title = boardManifest.find(x => x.id === id)!.title
  const miss = cardsOf(id, widgets).filter(w => !b.includes(`href="${w.url}"`)).map(w => w.slug)
  return !b.includes(`<h1>${esc(title)}</h1>`) || !b.includes(esc(boardBlurbs[id as keyof typeof boardBlurbs])) || miss.length ? [`${id}${miss.length ? ` (no link to ${miss.slice(0, 3).join(', ')})` : ''}`] : []
})
assert(`seo: all ${boardIds.length} board pages carry their h1, blurb and a link to every card in the root`, !boardGaps.length, boardGaps.slice(0, 6).join('; '))
// #724: a category page's static block has its h1, its line, a heading link to each of its boards and a link to every
// card on them; a board page's breadcrumb names its category, and so does a card page's
const categoryGaps = categories.flatMap(c => {
  const b = rootBlock(read(`${c.id}/index.html`), 'root')
  const miss = [!b.includes(`<h1>${esc(c.label)}</h1>`) && 'h1', !b.includes(esc(c.blurb)) && 'blurb',
    ...c.boards.filter(id => !b.includes(`<h2><a href="/${id}/">`)).map(id => `no heading for ${id}`),
    ...c.boards.flatMap(id => cardsOf(id, widgets)).filter(w => !b.includes(`href="${w.url}"`)).slice(0, 2).map(w => `no link to ${w.slug}`)].filter(Boolean)
  return miss.length ? [`${c.id}: ${miss.join(', ')}`] : []
})
assert(`seo: all ${categories.length} category pages carry their h1, line, a heading per board and a link to every card`, !categoryGaps.length, categoryGaps.slice(0, 6).join('; '))
const crumbOf = (html: string) => /<nav aria-label="Breadcrumb">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? ''
const crumbGaps = [
  ...boardIds.filter(id => !crumbOf(rootBlock(read(`${id}/index.html`), 'root')).includes(`<a href="/${categoryOf(id).id}/">`)).map(id => `/${id}/`),
  ...widgets.filter(w => !crumbOf(rootBlock(read(`widget/${w.slug}/index.html`), 'root')).includes(`<a href="/${categoryOf(w.board).id}/">`)).slice(0, 3).map(w => w.url),
]
assert('seo: every board and card page\'s breadcrumb names its category (#724)', !crumbGaps.length, crumbGaps.slice(0, 6).join(', '))
const widgetGaps = widgets.filter(w => [`widget/${w.slug}`, `widget/${w.uid}`, w.uid].some(d => { const b = rootBlock(read(`${d}/index.html`), 'root'); return !b.includes('<h1>') || !b.includes(`href="/${w.board}/"`) })).map(w => w.slug)
assert(`seo: all ${widgets.length * 3} widget pages carry the card's h1 and a link to its board`, !widgetGaps.length, widgetGaps.slice(0, 6).join(', '))
// #540 Phase B item 14: a card page's static block mirrors what the page shows (blurb, facts, sideways links, the Try
// line of a card you can play with, src/widgets/try.ts, and the How it’s made line, src/widgets/made.ts), so it is
// never a thin page. The plan's target is 80 words, and with the How it’s made lines every card page reaches it.
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[#\w]+;/g, ' ').match(/[A-Za-z0-9][\w'’.-]*/g)?.length ?? 0
const internal = (html: string) => [...html.matchAll(/href="\/(?!\/)[^"]*"/g)].length
const CARD_WORDS = 80, CARD_LINKS = 6
const cardStats = widgets.map(w => { const b = rootBlock(read(`widget/${w.slug}/index.html`), 'root'); return { slug: w.slug, words: words(b), links: internal(b) } })
const thin = cardStats.filter(c => c.words < CARD_WORDS || c.links < CARD_LINKS)
assert(`seo: all ${cardStats.length} card pages' static blocks have at least ${CARD_WORDS} words and ${CARD_LINKS} internal links (fewest words: ${Math.min(...cardStats.map(c => c.words))})`,
  !thin.length, thin.slice(0, 6).map(c => `${c.slug}: ${c.words} words, ${c.links} links`).join('; '))
// #540 Phase B item 9: every board page's static block carries its intro (src/widgets/intros.ts): at least 60 words,
// a link to the related board and to the post that explains the board
const INTRO_WORDS = 60
const introGaps = boardIds.flatMap(id => {
  const intro = boardIntros[id as keyof typeof boardIntros], post = introPost(id), b = rootBlock(read(`${id}/index.html`), 'root')
  if (!intro) return [`${id}: no intro`]
  const miss = [words(esc(intro.text)) < INTRO_WORDS && `${words(esc(intro.text))} words`, !b.includes(esc(intro.text)) && 'text not in the block',
    !b.includes(`href="/${intro.related}/"`) && `no link to /${intro.related}/`, (!post || !b.includes(`href="${postPath(post.slug)}"`)) && 'no post link'].filter(Boolean)
  return miss.length ? [`${id}: ${miss.join(', ')}`] : []
})
assert(`seo: all ${boardIds.length} board pages carry an intro of at least ${INTRO_WORDS} words with a related board and its post`, !introGaps.length, introGaps.slice(0, 6).join('; '))
// #540 part 2 (dead ends): every card page reads a post (the one that shows it, its board's, or the essay's part for its
// board), a one-card board's page steps to the next board, every board page names its next board, a post names each
// live card it links, and posts with boards, the blog index and ABOUT link boards (scripts/verify/dead-ends.ts: the rules)
const deadEnds = [
  ...widgets.filter(w => !/<li>Read: <a href="\/blog\/[a-z0-9-]+\/(#[a-z0-9-]+)?">/.test(rootBlock(read(`widget/${w.slug}/index.html`), 'root'))).map(w => `${w.slug}: no Read line`),
  ...widgets.filter(w => cardsOf(w.board, widgets).length === 1 && !rootBlock(read(`widget/${w.slug}/index.html`), 'root').includes(`<li>Next board: <a href="/${nextBoard(w.board)}/">`)).map(w => `${w.slug}: no next board`),
  ...boardIds.filter(id => !rootBlock(read(`${id}/index.html`), 'root').includes(`Next board: <a href="/${nextBoard(id)}/">`)).map(id => `/${id}/: no next board`),
  ...POSTS.filter(p => rootBlock(read(`blog/${p.slug}/index.html`), 'blog').includes('>Open the card<')).map(p => `${p.slug}: "Open the card"`),
  ...POSTS.filter(p => p.boards?.length && !rootBlock(read(`blog/${p.slug}/index.html`), 'blog').includes('<h2>Boards in this post</h2>')).map(p => `${p.slug}: no boards list`),
  ...blogBoards().filter(b => !rootBlock(read('blog/index.html'), 'blog').includes(`href="/${b}/"`)).map(b => `/blog/: no link to /${b}/`),
  ...categoryIds.filter(c => !rootBlock(read('about/index.html'), 'root').includes(`href="/${c}/"`)).map(c => `/about/: no link to /${c}/`),
]
assert(`seo: no dead ends: all ${widgets.length} card pages read a post, one-card boards and every board page name the next board, posts name their cards and list their boards, the blog index links boards and ABOUT every category`,
  !deadEnds.length, deadEnds.slice(0, 6).join('; '))
// the home page is ALL (#315): it links every board and every card (BROWSE's page is gone)
const home = rootBlock(read('index.html'), 'root'), homeMiss = [...categoryIds.map(id => `/${id}/`), ...boardIds.map(id => `/${id}/`), ...widgets.map(w => w.url)].filter(u => !home.includes(`href="${esc(u)}"`))
assert(`seo: the home page links every category, every board and all ${widgets.length} cards`, home.includes('<h1>') && !homeMiss.length, homeMiss.slice(0, 3).join(', '))
assert('seo: no browse page is built (/browse/ redirects to /)', !existsSync(join(DIST, 'browse', 'index.html')))
const postGaps = POSTS.filter(p => {
  const b = rootBlock(read(`blog/${p.slug}/index.html`), 'blog'), md = join('docs', 'blog', `${p.slug}.md`)
  const heads = p.kind === 'md' && existsSync(md) ? parse(readFileSync(md, 'utf8')).flatMap(x => (x.t === 'h' && x.level > 1 ? [x.id] : [])) : []
  return !b.includes(`<h1>${esc(p.title)}</h1>`) || heads.some(h => !b.includes(`id="${h}"`))
}).map(p => p.slug)
assert('seo: every blog post page carries its title, and a markdown post its whole text (every heading)', !postGaps.length, postGaps.join(', '))
// the essay's whole text (src/essay/text.ts, the source its page renders): every section under its anchor, each with a
// link to a board, the real board count in the outro, and no fewer words than the essay has
const essay = rootBlock(read(`blog/${ESSAY_SLUG}/index.html`), 'blog'), ESSAY_WORDS = 3000
const essaySections = [...essay.matchAll(/<section><h2 id="([^"]+)">([\s\S]*?)<\/section>/g)]
const noBoard = ESSAY_SECTIONS.filter(sec => !essaySections.some(([body, id]) => id === sec.id && [...body.matchAll(/href="\/([a-z0-9]+)\/"/g)].some(m => boardIds.includes(m[1])))).map(sec => sec.id)
assert(`seo: the essay's page carries its whole text (${words(essay)} words, at least ${ESSAY_WORDS}), every section links a board, and it counts ${boardIds.length} boards`,
  words(essay) >= ESSAY_WORDS && essaySections.length === ESSAY_SECTIONS.length && !noBoard.length && essay.includes(`has ${boardIds.length} <a href="/">boards</a>`),
  noBoard.length ? `no board link in ${noBoard.join(', ')}` : `${essaySections.length} of ${ESSAY_SECTIONS.length} sections`)
assert('seo: the blog and lab indexes carry their static block', ['blog.html', 'blog/index.html'].every(f => rootBlock(read(f), 'blog').includes('<h1>')) && ['lab.html', 'lab/index.html'].every(f => rootBlock(read(f), 'lab').includes('<h1>')))
// #692: the blog index's jump row and its group headings are in the built HTML, so they work with no script
const jumpMiss = ['blog.html', 'blog/index.html'].flatMap(f => groupedPosts().filter(g => { const b = rootBlock(read(f), 'blog'); return !b.includes(`<a href="#${g.id}">${g.label}</a>`) || !b.includes(`<h2 id="${g.id}-h">`) || !b.includes(`<section id="${g.id}"`) }).map(g => `${f}: #${g.id}`))
assert('seo: the built blog index has the jump row and a heading with its id for each group (essay, tutorials, notes, guides)', groupedPosts().length === 4 && !jumpMiss.length, jumpMiss.join(', '))

// ── every built page: JSON-LD parses, no type twice, no display:none on the static block ──
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.html') ? [p] : [] })
const ldBad: string[] = [], hidden: string[] = [], dashes: string[] = []
for (const f of walk(DIST)) {
  const html = readFileSync(f, 'utf8'), types: string[] = []
  for (const [, body] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { types.push(JSON.parse(body)['@type']) } catch { ldBad.push(`${f}: does not parse`) }
  }
  if (new Set(types).size !== types.length) ldBad.push(`${f}: ${types.join(' + ')}`)
  if (new RegExp(`\\.${STATIC_CLASS}\\{[^}]*display:\\s*none`).test(html)) hidden.push(f)
  // `--` inside a comment is valid HTML, but the W3C checker flags it (the page no longer maps to XML)
  if ([...html.matchAll(/<!--([\s\S]*?)-->/g)].some(m => m[1].includes('--'))) dashes.push(f)
}
assert('seo: every JSON-LD block in every built page parses, and no page repeats a type', !ldBad.length, ldBad.slice(0, 6).join('; '))
assert('seo: no page hides its static block with display:none', !hidden.length, hidden.slice(0, 3).join(', '))
assert('seo: no HTML comment in a built page holds a double hyphen', !dashes.length, dashes.slice(0, 3).join(', '))
const lds = (f: string) => [...read(f).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))
assert('seo: the about page has AboutPage JSON-LD and its static block (h1 and the log)', lds('about/index.html').some(o => o['@type'] === 'AboutPage' && o.url === origin + ABOUT_PATH) && /<h1>About<\/h1>[\s\S]*<time datetime=/.test(rootBlock(read('about/index.html'), 'root')))
assert('seo: the home page has WebSite JSON-LD', lds('index.html').some(o => o['@type'] === 'WebSite'))
const ldGaps = boardIds.filter(id => lds(`${id}/index.html`).find(o => o['@type'] === 'CollectionPage')?.hasPart?.length !== cardsOf(id, widgets).length)
assert('seo: every board page has a CollectionPage with its cards as hasPart', !ldGaps.length, ldGaps.join(', '))
// #724: the breadcrumb trail as JSON-LD: Matrix > UI KIT on a category, Matrix > UI KIT > Mosaic on a board, and the card after that on a card page
type Crumbs = { itemListElement?: { name: string; item: string }[] }
const trail = (f: string) => ((lds(f).find(o => o['@type'] === 'BreadcrumbList') ?? {}) as Crumbs).itemListElement?.map(x => x.item.slice(origin.length)).join(' > ') ?? 'none'
const trailBad = [
  ...categoryIds.filter(id => trail(`${id}/index.html`) !== `/ > /${id}/`).map(id => `/${id}/: ${trail(`${id}/index.html`)}`),
  ...boardIds.filter(id => trail(`${id}/index.html`) !== `/ > /${categoryOf(id).id}/ > /${id}/`).map(id => `/${id}/: ${trail(`${id}/index.html`)}`),
  ...widgets.filter(w => trail(`widget/${w.slug}/index.html`) !== `/ > /${categoryOf(w.board).id}/ > /${w.board}/ > ${w.url}`).slice(0, 3).map(w => `${w.url}: ${trail(`widget/${w.slug}/index.html`)}`),
]
assert('seo: category, board and card pages carry a BreadcrumbList through the category (#724)', !trailBad.length, trailBad.slice(0, 4).join('; '))
assert('seo: every category page has a CollectionPage with its boards as hasPart', categories.every(c => lds(`${c.id}/index.html`).find(o => o['@type'] === 'CollectionPage')?.hasPart?.length === c.boards.length))

// ── posts behind a release flag that is off in this build (#597): out of the sitemap and the index, and the page their
// URL falls back to (blog.html) is noindex, while no page a sitemap URL is served from is ──
const hiddenPosts = FLAGGED_POSTS.filter(s => !POSTS.some(p => p.slug === s))
const leaks = hiddenPosts.filter(s => locs.some(l => l.endsWith(postPath(s))) || read('blog/index.html').includes(`href="${postPath(s)}"`) || existsSync(join(DIST, 'blog', s, 'index.html')))
assert(`seo: the ${hiddenPosts.length} posts whose flag is off (${hiddenPosts.join(', ') || 'none'}) have no built page and stay out of the sitemap and the blog index`, !leaks.length, leaks.join(', '))
const robotsMeta = (f: string) => /<meta name="robots" content="noindex"/.test(read(f))
const indexedNoindex = locs.flatMap(l => { const o = route(l.slice(origin.length), true); return 'file' in o && robotsMeta(o.file) ? [l] : [] })
assert('seo: blog.html (what the URL of a hidden post serves) is noindex, and no sitemap page is', robotsMeta('blog.html') && !indexedNoindex.length, robotsMeta('blog.html') ? indexedNoindex.slice(0, 3).join(', ') : 'blog.html has no robots noindex')

// ── 404 ──
const nf = existsSync(join(DIST, '404.html')) ? read('404.html') : ''
// the h1 holds text, not only the drawing (the W3C checker calls an svg-only heading empty)
const nfH1 = /<h1>([\s\S]*?)<\/h1>/.exec(nf)?.[1] ?? '', nfH1Text = nfH1.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim()
assert('seo: dist/404.html is a noindex page with the dot 404 and a text h1, links home, the categories and the boards, and no script', nf.includes('content="noindex"') && nfH1.startsWith('<svg') && !!nfH1Text && nf.includes('href="/"') && [...categoryIds, ...boardIds].every(id => nf.includes(`href="/${id}/"`)) && !/<script/i.test(nf))

done('all seo checks passed')
