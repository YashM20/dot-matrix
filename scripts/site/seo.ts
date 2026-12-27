/**
 * SEO step (issue #146, docs/DEPLOY.md "SEO"). Runs on `dist/` after `scripts/site/postbuild.ts` (the
 * `site-postbuild` plugin in vite.config.ts runs both) and reads only what postbuild wrote plus the pure board, blog
 * and lab data:
 *
 * 1. Crawlable roots: every board page, widget page, the home page, the blog and the lab get a static block inside
 *    their root `<div>` (`./seo-html.ts`): headings, blurbs and links. The app's `createRoot` replaces it on mount.
 *    Every post carries its whole text: a markdown post's, and the essay's from `src/essay/text.ts` (its page reads it too).
 * 2. JSON-LD: `WebSite` on the home page, a `CollectionPage` per board with its cards as `hasPart` and per category
 *    with its boards (#724), and a `BreadcrumbList` on category, board and card pages (`Matrix > UI KIT > Mosaic`).
 *    Widget, blog and lab pages already have the rest of theirs from postbuild.
 * 3. `dist/sitemap.xml` (home, categories, boards, ABOUT, canonical widget slugs, blog, the lab while its flag is on, privacy, terms) and `dist/robots.txt`.
 * 4. A `rel=canonical` and the OG and Twitter tags on the legal pages, which have none in their source.
 * 5. `dist/404.html` (`./notfound.ts`): what Vercel serves for a path no file or rewrite matches.
 *
 * Every insert sits between `<!-- seo -->` markers, so a rerun replaces it. `SITE_URL` (or, on Vercel,
 * `VERCEL_PROJECT_PRODUCTION_URL`) makes the URLs absolute, as in postbuild; without it the sitemap stays root-relative
 * and robots.txt names no sitemap (a sitemap needs absolute URLs). `scripts/site/seo-check.ts` checks the result.
 *
 *   npx tsx scripts/site/seo.ts   → rewrite ./dist (needs a build with postbuild's pages)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boardIds, boardLabel, boardManifest, boardMeta } from '../../src/widgets/manifest'
import { categories, categoryById, categoryOf } from '../../src/widgets/categories'
import { categoryMeta } from '../../src/site/place-meta'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { ABOUT_META, metaTags, SITE_DESCRIPTION, SITE_NAME } from '../../src/site/meta'
import { ABOUT_PATH } from '../../src/site/paths'
import { widgetTitle } from '../../src/site/widget-meta'
import { POSTS, postPath } from '../../src/blog/posts'
import { LAB } from '../../src/lab/experiments'
import { flag } from '../../src/site/flags'
import { aboutBody, blogIndexBody, boardBody, categoryBody, esc, homeBody, jsonLd, labBody, postBody, staticStyles, widgetBody, type WidgetRow } from './seo-html'
import { notFoundPage } from './notfound'
import { blogFacts } from './blog-meta'
import { postTopHead, postTopHtml } from './post-top-html'
import { CHUNK_GRAPH, entryOf, postChunks, readGraph } from './preload'
import { NAME_PITCH, OXANIUM, RAIL, RAIL_CSS, railFont, railHtml } from './rail-html'
import { aboutHeadHtml, BOARD_HEAD_CSS, BOARD_PITCH, HEAD as BOARD_HEAD, boardHeadHtml, categoryHeadHtml, homeHeadHtml, splitTitle } from './board-head-html'
import { nameTableHead } from './dot-name-html'
import { builtFrameHead } from './built-frame'
import { ALL_TITLE, categoryTitle } from '../../src/components/browse/data'
import { ABOUT_TITLE } from '../../src/components/aboutText'
import { boards } from '../../src/widgets'

const DIST = 'dist'
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
export const origin = (process.env.SITE_URL || (vercel ? `https://${vercel}` : '')).replace(/\/+$/, '')

/** The built widget index (postbuild's `dist/widgets.json`). */
export const readWidgets = (dist = DIST): WidgetRow[] => JSON.parse(readFileSync(join(dist, 'widgets.json'), 'utf8')).widgets
/** A board's cards, in index order (a card shown on several boards is listed on each). */
export const cardsOf = (id: string, widgets: readonly WidgetRow[]) => widgets.filter(w => (w.boards.length ? w.boards : [w.board]).includes(id))

export interface SitemapEntry { path: string; lastmod?: string }
/** Every page the sitemap lists, by path: one per canonical URL. */
export function sitemapEntries(widgets: readonly WidgetRow[]): SitemapEntry[] {
  return [
    { path: '/' }, ...categories.map(c => ({ path: `/${c.id}/` })), ...boardIds.map(id => ({ path: `/${id}/` })), { path: ABOUT_PATH }, ...widgets.map(w => ({ path: w.url })),
    { path: postPath(), lastmod: POSTS.map(p => p.date).sort().at(-1) }, ...POSTS.map(p => ({ path: postPath(p.slug), lastmod: p.date })),
    ...(flag('lab') ? [{ path: LAB.path }] : []), { path: '/privacy' }, { path: '/terms' },
  ]
}

export function sitemapXml(entries: readonly SitemapEntry[]): string {
  const url = (e: SitemapEntry) => `  <url><loc>${esc(origin + e.path)}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</url>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map(url).join('\n')}\n</urlset>\n`
}

export const robotsTxt = (): string => `User-agent: *\nAllow: /\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`

const EARLY = /\n?[ \t]*<!-- seo-early -->[\s\S]*?<!-- \/seo-early -->/
const HEAD = /\n?\s*<!-- seo-head -->[\s\S]*?<!-- \/seo-head -->/, BODY = /<!-- seo -->[\s\S]*?<!-- \/seo -->/, TAIL = /<!-- seo-tail -->[\s\S]*?<!-- \/seo-tail -->/
const HIGH_PRELOAD = /^<link\b[^>]*\brel="preload"[^>]*\bfetchpriority="high"/
/**
 * `html` with the static block in the root `<div id="…">`, the head extras before `</head>` and `tail` right after the
 * root (outside it, so `createRoot` leaves it alone: the card page's static rail); replaces an earlier run's.
 * Render-blocking stylesheets and `fetchpriority="high"` preloads (the rail font, #617) sit ahead of `<script
 * type="module">` and its `<link rel="modulepreload">` burst so the browser fetches CSS and the LCP font first
 * instead of queuing them behind 30 to 50 module preloads.
 */
export function inject(html: string, rootId: string, body: string, head: string[] = [], tail = ''): string {
  let out = html.replace(EARLY, '').replace(HEAD, '').replace(BODY, '').replace(TAIL, '')
  const root = `<div id="${rootId}"></div>`
  if (!out.includes(root)) throw new Error(`no empty <div id="${rootId}"> to fill`)
  const headEnd = out.indexOf('</head>')
  const headPart = headEnd >= 0 ? out.slice(0, headEnd) : ''
  const entry = headPart.match(/<script type="module"(?=[\s>])/)
  const early = entry ? head.filter(t => HIGH_PRELOAD.test(t)) : []
  const rest = early.length ? head.filter(t => !HIGH_PRELOAD.test(t)) : head
  if (entry) {
    // hoist Vite's render-blocking stylesheet(s) above the entry script and modulepreload burst (idempotent on reruns)
    const after = headPart.slice(entry.index!)
    const sheets: string[] = []
    const cleaned = after.replace(/\n?[ \t]*(<link\b[^>]*\brel="stylesheet"[^>]*>)/g, (_, tag: string) => { sheets.push(tag); return '' })
    const lead = [...sheets, ...(early.length ? ['<!-- seo-early -->', ...early, '<!-- /seo-early -->'] : [])]
    if (lead.length) out = `${headPart.slice(0, entry.index!)}${lead.join('\n    ')}\n    ${cleaned}${out.slice(headEnd)}`
  }
  const tags = [staticStyles(), ...rest].join('\n    ')
  return out.replace('</head>', `    <!-- seo-head -->\n    ${tags}\n    <!-- /seo-head -->\n  </head>`)
    .replace(root, `<div id="${rootId}"><!-- seo -->${body}<!-- /seo --></div>${tail && `<!-- seo-tail -->${tail}<!-- /seo-tail -->`}`)
}

const site = { '@type': 'WebSite', name: SITE_NAME, url: `${origin}/` }
export function boardLd(id: string, cards: readonly WidgetRow[]): object {
  const b = boardManifest.find(x => x.id === id)!
  return {
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: b.title, description: boardBlurbs[b.id], url: `${origin}/${id}/`,
    image: `${origin}/og/${id}.png`, isPartOf: site,
    hasPart: cards.map(w => ({ '@type': 'CreativeWork', name: widgetTitle(w.name), description: w.blurb, url: origin + w.url, image: `${origin}/og/widget/${w.uid}.png` })),
  }
}
/** schema.org BreadcrumbList (#540): the trail the page shows, MATRIX first; `[name, path]` per step. */
export const crumbsLd = (...steps: [name: string, path: string][]): object => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [[SITE_NAME, '/'] as [string, string], ...steps].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: origin + path })),
})
/** The trail down to a board (#724): its category, then the board. */
export const boardCrumbs = (id: string): [name: string, path: string][] => { const c = categoryOf(id); return [[c.label, `/${c.id}/`], [boardLabel(id), `/${id}/`]] }
/** A category page's CollectionPage (#724): its boards as `hasPart`. */
export function categoryLd(id: string): object {
  const c = categoryById(id)!
  return {
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.label, description: categoryMeta(c.id).description, url: `${origin}/${c.id}/`,
    image: `${origin}/og/${c.boards[0]}.png`, isPartOf: site,
    hasPart: c.boards.map(b => ({ '@type': 'CollectionPage', name: boardManifest.find(x => x.id === b)!.title, description: boardBlurbs[b], url: `${origin}/${b}/` })),
  }
}
export const aboutLd = (): object => ({ '@context': 'https://schema.org', '@type': 'AboutPage', name: ABOUT_META.title, description: ABOUT_META.description, url: origin + ABOUT_PATH, isPartOf: site })
export const homeLd = (): object => ({ '@context': 'https://schema.org', ...site, description: SITE_DESCRIPTION, inLanguage: 'en' })

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const LEGAL = /\n?\s*<!-- seo-legal -->[\s\S]*?<!-- \/seo-legal -->/
/**
 * The legal pages are plain HTML with only a title and a description: add a canonical and the OG and Twitter tags
 * from those two, so a shared /privacy link previews like every other page. `preload` (the font's tag) goes ahead of
 * the page's scripts and stylesheet: their face is `font-display: optional` (src/legal/legal.css), which keeps the page
 * still only if it is in for the first paint (#779).
 */
export const legalHead = (name: string, preload: readonly string[] = []) => (html: string): string => {
  const out = html.replace(LEGAL, '').replace(EARLY, '').replace(/\n?[ \t]*<script type="module"/, m => (preload.length ? `\n    <!-- seo-early -->\n    ${preload.join('\n    ')}\n    <!-- /seo-early -->${m}` : m)), title = unesc(/<title>([^<]*)<\/title>/.exec(out)?.[1] ?? SITE_NAME)
  const description = unesc(/<meta name="description" content="([^"]*)"/.exec(out)?.[1] ?? SITE_DESCRIPTION)
  const tags = metaTags({ title, description, path: `/${name}`, image: '/og/default.png' }, origin)
    .filter(([, key]) => key !== 'description').map(([attr, key, content]) => `<meta ${attr}="${key}" content="${esc(content)}" />`)
  const block = [`<link rel="canonical" href="${esc(`${origin}/${name}`)}" />`, ...tags].join('\n    ')
  return out.replace('</head>', `    <!-- seo-legal -->\n    ${block}\n    <!-- /seo-legal -->\n  </head>`)
}

/** Read, change and write one built file; false when the build has no such file. */
function edit(file: string, change: (html: string) => string): boolean {
  const f = join(DIST, file)
  if (!existsSync(f)) return false
  writeFileSync(f, change(readFileSync(f, 'utf8')))
  return true
}

/** A board's cards as the card page walks them (`loadBoard(id).items`, each once). */
export function boardItems(id: string) {
  const items = boards.find(b => b.id === id)?.items ?? []
  return items.filter((p, i) => items.findIndex(q => q.id === p.id) === i)
}

/**
 * The static rail's face (`railFont`, block display, so its blurb never paints in the fallback face) and the preload of
 * the Latin file it and the page share. None when the build has no such file: the copy then uses the page's face.
 * The preload carries `fetchpriority="high"` and `inject` places it (with the entry stylesheet) before `<script
 * type="module">` and the page's module preloads (#617, #641): at the end of `<head>`, `fetchpriority="high"` alone
 * still queued the font behind 30 to 50 module preloads in document order.
 */
export function railFontHead(dist = DIST): string[] {
  const dir = join(dist, 'assets'), names = existsSync(dir) ? readdirSync(dir) : []
  const files = Object.fromEntries(OXANIUM.flatMap(([k]) => names.filter(f => new RegExp(`^oxanium-${k}-wght-normal-[\\w-]+\\.woff2$`).test(f)).slice(0, 1).map(f => [k, f])))
  if (!files.latin) { console.warn('seo: no Oxanium Latin woff2 in dist/assets, so card pages preload no font'); return [] }
  return [`<style>${railFont(files)}</style>`, `<link rel="preload" href="/assets/${files.latin}" as="font" type="font/woff2" crossorigin fetchpriority="high" />`]
}

export function seo() {
  if (!existsSync(join(DIST, 'widgets.json'))) throw new Error('no dist/widgets.json: run the build (postbuild writes it) first')
  const widgets = readWidgets(), slugs = new Set(widgets.map(w => w.slug))
  let pages = 0
  const fill = (file: string, rootId: string, body: string, head?: string[], tail?: string) => { if (edit(file, h => inject(h, rootId, body, head, tail))) pages++ }

  // a board page (#644), `/`, a category page and ABOUT (#780) paint their first words from the HTML on a phone: the overlay, its rules and the same face and preload as a card page's rail
  const fontHead = railFontHead()
  const boardHead = [`<style>${BOARD_HEAD_CSS}</style><noscript><style>.${BOARD_HEAD}{display:none!important}</style></noscript>`, ...fontHead]
  const home = homeHeadHtml(), about = aboutHeadHtml()
  // the page's title name in dots, drawn here so the first commit doesn't sample it (./dot-name-html.ts, #794)
  const titleName = (title: string) => nameTableHead([[splitTitle(title)[0], BOARD_PITCH]])
  fill('index.html', 'root', homeBody(widgets), [jsonLd(homeLd()), ...boardHead, titleName(ALL_TITLE), home.head], home.body)
  for (const c of categories) {
    const head = categoryHeadHtml(c.id)
    fill(join(c.id, 'index.html'), 'root', categoryBody(c.id, widgets), [jsonLd(categoryLd(c.id)), jsonLd(crumbsLd([c.label, `/${c.id}/`])), ...boardHead, titleName(categoryTitle(c)), head.head], head.body)
  }
  for (const id of boardIds) {
    const cards = cardsOf(id, widgets), head = boardHeadHtml(id), ld = [jsonLd(boardLd(id, cards)), jsonLd(crumbsLd(...boardCrumbs(id)))]
    const name = titleName(boardMeta(id)!.title)
    fill(join(id, 'index.html'), 'root', boardBody(id, cards), head ? [...ld, ...boardHead, name, head.head] : [...ld, name], head?.body)
  }
  fill(join('about', 'index.html'), 'root', aboutBody(), [jsonLd(aboutLd()), ...boardHead, titleName(ABOUT_TITLE), about.head], about.body)
  // a card page paints its rail's text from the HTML on a phone (#617): the overlay, its rules and the sans face's preload
  const railHead = [`<style>${RAIL_CSS}</style><noscript><style>.${RAIL}{display:none!important}</style></noscript>`, ...fontHead]
  for (const w of widgets) {
    const body = widgetBody(w, widgets), crumbs = jsonLd(crumbsLd(...boardCrumbs(w.board), [widgetTitle(w.name), w.url]))
    const items = boardItems(w.board), preset = items.find(p => p.id === w.slug)
    const rail = preset && railHtml(w, preset, items)
    // the card's name in dots as its rail draws it (`widgetTitle(preset.name)` at `NAME_PITCH`, #794)
    const name = preset ? [nameTableHead([[widgetTitle(preset.name), NAME_PITCH]])] : []
    // its card's first live frame, when the `builtframe` flag is on at build time (./built-frame.ts, #794)
    const frame = preset && builtFrameHead(preset, boards.find(b => b.id === w.board)?.sources)
    if (frame) name.push(frame)
    for (const dir of [join('widget', w.slug), join('widget', w.uid), w.uid]) fill(join(dir, 'index.html'), 'root', body, rail ? [crumbs, ...railHead, rail.head, ...name] : [crumbs, ...name], rail?.body)
  }
  // blog.html is what `/blog/<anything>` falls back to: it carries the index, like postbuild's copy
  for (const file of ['blog.html', join('blog', 'index.html')]) fill(file, 'blog', blogIndexBody())
  // a post paints its top (the hero, the essay's lede) before its chunks load (#644): the page's Oxanium file comes with
  // the HTML, so that text paints in its own face and the post's text later lands in the same box
  const fontPreload = fontHead.filter(tag => tag.startsWith('<link')), facts = blogFacts()
  // the chunks its body needs, for the entry to preload after that paint (#803)
  const graph = existsSync(CHUNK_GRAPH) ? readGraph() : undefined, entry = existsSync(join(DIST, 'blog.html')) ? entryOf(readFileSync(join(DIST, 'blog.html'), 'utf8')) : undefined
  // and its top, hero included, is in the HTML ahead of the crawlable text, so it paints before any script (#779)
  for (const p of POSTS) {
    const file = join('docs', 'blog', `${p.slug}.md`), md = p.kind === 'md' && existsSync(file) ? readFileSync(file, 'utf8') : undefined
    fill(join('blog', p.slug, 'index.html'), 'blog', postTopHtml(p, facts, md, graph && entry ? postChunks(graph, entry, p) : []) + postBody(p, md, slugs), [postTopHead, jsonLd(crumbsLd(['Blog', postPath()], [p.title, postPath(p.slug)])), ...fontPreload])
  }
  for (const file of ['lab.html', join('lab', 'index.html')]) fill(file, 'lab', labBody())

  for (const name of ['privacy', 'terms']) edit(`${name}.html`, legalHead(name, fontPreload))

  const entries = sitemapEntries(widgets)
  writeFileSync(join(DIST, 'sitemap.xml'), sitemapXml(entries))
  writeFileSync(join(DIST, 'robots.txt'), robotsTxt())
  writeFileSync(join(DIST, '404.html'), notFoundPage())
  console.log(`seo: ${pages} pages with crawlable roots, sitemap.xml (${entries.length} URLs), robots.txt, 404.html${origin ? ` (${origin})` : ' (relative URLs: set SITE_URL for an absolute sitemap)'}`)
}

if (/[\\/]scripts[\\/]site[\\/]seo\.ts$/.test(process.argv[1] ?? '')) seo()
