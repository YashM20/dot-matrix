/**
 * Post-build site step (runs after `vite build`, from the `site-postbuild` plugin in vite.config.ts):
 *
 * 1. OG images: `dist/og/<board>.png` (+ `default.png`), 1200×630, one hero card per board through
 *    `scripts/og.ts` (headless raster, same dots as the app), and `dist/og/widget/<uid>.png` per widget
 *    (keyed by uid, so a rename never breaks a cached preview).
 * 2. Crawler pages: `dist/<board>/index.html`, copies of `dist/index.html` with that board's `<title>`,
 *    description, canonical and OG/Twitter tags (`src/site/meta.ts`), so a shared `/light/` link previews
 *    the Light board without running JS; `dist/<category>/index.html` the same for each category (#724).
 *    `dist/index.html` gets the default tags the same way.
 * 3. Widget pages (docs/SHARE-PLAN.md §3): `dist/widget/<slug>/index.html` plus two copies for the uid forms
 *    (`dist/widget/<uid>/`, `dist/<uid>/`), all with `rel=canonical` → `/widget/<slug>/`, the widget's OG tags,
 *    `<meta name="dot480:widget">` (uid, slug, board: the app loads only that board's chunk; `data-facts`, the card's
 *    sampled facts, so the card page doesn't draw and sample it again, #651) and schema.org JSON-LD.
 *    `dist/widgets.json` is the full derived index (`scripts/widgets/meta.ts`).
 * 4. Blog pages (`src/blog/posts.ts`): `dist/blog/index.html` and `dist/blog/<slug>/index.html`, copies of
 *    `dist/blog.html` with the post's title, description, canonical, OG/Twitter tags (`og:type` article) and
 *    schema.org JSON-LD (BlogPosting; CollectionPage for the index). The social image is
 *    `public/og/blog/<slug>-social.png` (`pnpm og:blog`) once it exists, else `/og/default.png`; its alt text
 *    (`og:image:alt`, `twitter:image:alt`) comes from `public/og/blog/alt.json`. `dist/blog.html` itself, the page a
 *    post behind a release flag falls back to, is noindex.
 * 5. The lab page (`src/lab/experiments.ts`): `dist/lab/index.html` from `dist/lab.html`, with its meta and JSON-LD.
 * 6. ABOUT (#318): `dist/about/index.html`, a copy of `dist/index.html` with its own title, description and canonical.
 * 7. Cold-load hints (#348, scripts/site/preload.ts): `/`, each board page and each widget page (#540) name the lazy
 *    chunks they are sure to need as `<link rel="modulepreload">`, so those start with the main bundle.
 *
 * Widget OG images are cached in `node_modules/.cache/dot480-og` (or `OG_CACHE`), keyed by the OG renderer's source and
 * the card's golden hashes: a cold run renders all of them (~2 min), a warm one copies.
 *
 * `SITE_URL` (or, on Vercel, `VERCEL_PROJECT_PRODUCTION_URL`) makes og:url / og:image absolute, which most link
 * unfurlers require; without it they stay root-relative.
 *
 *   npx tsx scripts/site/postbuild.ts            → every step on ./dist
 *   npx tsx scripts/site/postbuild.ts --no-og    → pages only (fast)
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ogImage } from '../og'
import { readGoldens } from '../lib/goldenFiles'
import type { Goldens } from '../lib/goldenKey'
import { boards } from '../../src/widgets'
import { BLOG, heroImage, POSTS, postPath, postSearchTitle, socialImage } from '../../src/blog/posts'
import { EXPERIMENTS, LAB, experimentPath } from '../../src/lab/experiments'
import { ABOUT_META, metaTags, pageMeta, type PageMeta } from '../../src/site/meta'
import { categoryMeta } from '../../src/site/place-meta'
import { categories } from '../../src/widgets/categories'
import { widgetPageMeta, widgetTitle } from '../../src/site/widget-meta'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { boardLabel } from '../../src/widgets/manifest'
import type { WidgetMeta } from '../../src/widgets/meta'
import { pageFacts, widgetIndex, type PageFacts } from '../widgets/meta'
import { BLOG_MODULE, BOARD_VIEW_MODULE, BROWSE_MODULE, CATEGORY_MODULE, CHUNK_GRAPH, INPUT_MODULE, WIDGET_PAGE_MODULE, boardModules, entryOf, hintTags, leadBoards, pageHints, readGraph, withHints } from './preload'

const DIST = 'dist'
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
const origin = (process.env.SITE_URL || (vercel ? `https://${vercel}` : '')).replace(/\/+$/, '')
/** OG hero card per board, where the first card that needs no live media is not the best face. */
const HERO: Record<string, string> = {}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** `html` with its `<!-- meta -->…<!-- /meta -->` block and `<title>` set for a board id (default page when undefined) or any `PageMeta`. */
export function withMeta(html: string, page?: string | PageMeta, extra: string[] = []): string {
  const m = typeof page === 'object' ? page : pageMeta(page, boardBlurbs)
  const tags = metaTags(m, origin).map(([attr, key, content]) => `<meta ${attr}="${key}" content="${esc(content)}" />`)
  tags.push(`<link rel="canonical" href="${esc(origin + m.path)}" />`, ...extra)
  const block = `<!-- meta -->\n    ${tags.join('\n    ')}\n    <!-- /meta -->`
  if (!/<!-- meta -->[\s\S]*?<!-- \/meta -->/.test(html)) throw new Error('index.html has no <!-- meta --> block')
  return html.replace(/<!-- meta -->[\s\S]*?<!-- \/meta -->/, block).replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(m.title)}</title>`)
}

/**
 * The extra head tags of a widget page: the app's board hint and schema.org JSON-LD (data, not script: CSP-safe).
 * `page` (`pageFacts`) rides on the board hint as `data-facts`, for the card page to read instead of sampling, plus
 * `data-facts-follow` when they follow the time of day (#651).
 */
export function widgetHead(w: WidgetMeta, m: PageMeta, page?: PageFacts): string[] {
  const ld = {
    '@context': 'https://schema.org', '@type': 'CreativeWork', name: widgetTitle(w.name), description: w.blurb, identifier: w.uid,
    url: origin + m.path, image: origin + m.image, keywords: w.tags.join(', '), isPartOf: { '@type': 'Collection', name: `${boardLabel(w.board)} board`, url: `${origin}/${w.board}/` },
    ...(w.version && { version: w.version }),
  }
  return [
    `<meta name="dot480:widget" content="${esc(w.uid)}" data-slug="${esc(w.slug)}" data-board="${esc(w.board)}"${page ? ` data-facts="${esc(JSON.stringify(page.facts))}"${page.follows ? ' data-facts-follow' : ''}` : ''} />`,
    // `<` is escaped so a blurb can never close the script element
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
  ]
}

/** The first card that needs no live media (a camera card would render blank), unless `HERO` says otherwise. */
function heroOf(id: string): string {
  const b = boards.find(x => x.id === id)!
  return HERO[id] ?? (b.items.find(p => !p.media) ?? b.items[0]).id
}

const page = (dir: string, html: string) => { mkdirSync(join(DIST, dir), { recursive: true }); writeFileSync(join(DIST, dir, 'index.html'), html) }

/** schema.org JSON-LD as a data block (not script: CSP-safe); `<` escaped so text can never close the element. */
const jsonLd = (o: object) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`

/** The robots tag on `dist/blog.html` (seo-check finds it there and on no page a post or the index is served from). */
export const NOINDEX = '<meta name="robots" content="noindex" />'

/** The index's cold-load hints (#803): the blog's page, so it loads beside its small entry. */
const blogHints = (html: string) => { const entry = entryOf(html); return existsSync(CHUNK_GRAPH) && entry ? hintTags(pageHints(readGraph(), entry, [BLOG_MODULE])) : [] }

/** The blog's crawler pages (step 4): every post and the index, from `dist/blog.html`. */
export function blogPages() {
  const file = join(DIST, 'blog.html')
  if (!existsSync(file)) return
  const html = readFileSync(file, 'utf8'), has = (path: string) => existsSync(join('public', path))
  const social = (slug: string) => (has(socialImage(slug)) ? socialImage(slug) : '/og/default.png')
  // the social image's alt text, from the generator's alt.json (only when that image is the page's og:image; else
  // metaTags' default alt, which describes /og/default.png)
  const altFile = join('public', 'og', 'blog', 'alt.json')
  const alts: Record<string, { social?: string }> = existsSync(altFile) ? JSON.parse(readFileSync(altFile, 'utf8')) : {}
  const imageAlt = (slug: string) => (has(socialImage(slug)) ? alts[slug]?.social : undefined)
  const author = { '@type': 'Organization', name: 'Reactopia', url: 'https://reactopia.me/' }
  // the index's hero is its LCP image on a wide screen, but React draws it: name it in the HTML so the browser fetches
  // it with the CSS (Lighthouse "LCP request discovery"; scripts/site/perf-check.ts keeps it). A post carries its hero in
  // its HTML (scripts/site/post-top-html.ts, #779), so it preloads none
  const preload = has(heroImage(BLOG.slug)) ? [`<link rel="preload" as="image" href="${heroImage(BLOG.slug)}" fetchpriority="high" />`] : []
  const index: PageMeta = { title: BLOG.title, description: BLOG.dek, path: postPath(), image: social(BLOG.slug), imageAlt: imageAlt(BLOG.slug) }
  const listLd = jsonLd({
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: BLOG.title, description: BLOG.dek, url: origin + index.path, image: origin + index.image,
    hasPart: POSTS.map(p => ({ '@type': 'BlogPosting', headline: p.title, url: origin + postPath(p.slug), datePublished: p.date })),
  })
  // blog.html is the bare entry (its own URL, and the dev server's fallback), so only the index's own page preloads the index's hero.
  // It is also what a post behind a release flag gets while the build leaves the post out (vercel.json, FLAGGED_POSTS), so it
  // is noindex (#597): a hidden post's URL never gets indexed, and a post that ships has its own page, served before the rewrite
  writeFileSync(file, withMeta(html, index, [listLd, NOINDEX])); page('blog', withHints(withMeta(html, index, [...preload, listLd]), blogHints(html)))
  for (const p of POSTS) {
    const m: PageMeta = { title: postSearchTitle(p), description: p.dek, path: postPath(p.slug), image: social(p.slug), imageAlt: imageAlt(p.slug) }
    const ld = {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.dek, datePublished: p.date, author, publisher: author,
      image: [origin + m.image, ...(has(heroImage(p.slug)) ? [origin + heroImage(p.slug)] : [])], url: origin + m.path, mainEntityOfPage: origin + m.path,
    }
    page(join('blog', p.slug), withMeta(html, m, [`<meta property="article:published_time" content="${p.date}" />`, jsonLd(ld)]).replace('property="og:type" content="website"', 'property="og:type" content="article"'))
  }
  console.log(`site: blog index + ${POSTS.length} post pages`)
}

/** The lab's crawler page (step 5): `dist/lab/index.html` from `dist/lab.html`, with its meta and a CollectionPage. */
export function labPage() {
  const file = join(DIST, 'lab.html')
  if (!existsSync(file)) return
  const m: PageMeta = { title: LAB.title, description: LAB.dek, path: LAB.path, image: '/og/default.png' }
  const html = withMeta(readFileSync(file, 'utf8'), m, [jsonLd({
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: LAB.title, description: LAB.dek, url: origin + m.path,
    hasPart: EXPERIMENTS.map(x => ({ '@type': 'CreativeWork', name: x.title, description: x.dek, url: origin + experimentPath(x.slug), dateCreated: x.date })),
  })])
  writeFileSync(file, html); page('lab', html)
  console.log(`site: lab page (${EXPERIMENTS.length} piece${EXPERIMENTS.length === 1 ? '' : 's'})`)
}

/**
 * Step 7: the hint tags for `/` (ALL's chunk and the boards of its first row) and for one board's page, from the build's
 * chunk graph. Without the graph (postbuild run on a build made elsewhere) no page gets hints; perf-check.ts fails then.
 */
export function coldHints(html: string): { home: string[]; board: (id: string) => string[]; category: (first: string) => string[]; widget: (board: string) => string[] } {
  const entry = entryOf(html)
  if (!existsSync(CHUNK_GRAPH) || !entry) { console.warn(`site: no ${CHUNK_GRAPH}, so no cold-load hints`); return { home: [], board: () => [], category: () => [], widget: () => [] } }
  const g = readGraph(), mods = boardModules(), mod = (id: string) => mods.get(id) ?? (() => { throw new Error(`preload: no loader for board ${id}`) })()
  const lead = leadBoards()
  const home = hintTags(pageHints(g, entry, [BROWSE_MODULE, ...lead.map(mod), INPUT_MODULE]))
  console.log(`site: cold-load hints, / has ${home.length} (ALL + ${lead.join(', ')})`)
  // a card's page: the card page's chunk and the card's board (one list per board, shared by its cards)
  const byBoard = new Map<string, string[]>()
  const widget = (id: string) => byBoard.get(id) ?? byBoard.set(id, hintTags(pageHints(g, entry, [WIDGET_PAGE_MODULE, mod(id), INPUT_MODULE]))).get(id)!
  // a category's page (#724): its own chunk and its first board's, whose cards open the page
  return { home, board: id => hintTags(pageHints(g, entry, [BOARD_VIEW_MODULE, mod(id), INPUT_MODULE])), category: first => hintTags(pageHints(g, entry, [CATEGORY_MODULE, mod(first), INPUT_MODULE])), widget }
}

export function postbuild({ og = true } = {}) {
  const index = readFileSync(join(DIST, 'index.html'), 'utf8'), hints = coldHints(index)
  writeFileSync(join(DIST, 'index.html'), withHints(withMeta(index), hints.home))
  for (const b of boards) page(b.id, withHints(withMeta(index, b.id), hints.board(b.id)))
  for (const c of categories) page(c.id, withHints(withMeta(index, categoryMeta(c.id)), hints.category(c.boards[0])))
  page('about', withMeta(index, ABOUT_META))
  blogPages()
  labPage()
  console.log(`site: ${boards.length} board pages, ${categories.length} category pages${origin ? ` (${origin})` : ' (relative URLs: set SITE_URL for absolute og:image)'}`)
  const t0 = performance.now(), widgets = widgetIndex(), facts = pageFacts(widgets)
  for (const w of widgets) {
    const m = widgetPageMeta(w), html = withHints(withMeta(index, m, widgetHead(w, m, facts.get(w.slug))), hints.widget(w.board))
    page(join('widget', w.slug), html); page(join('widget', w.uid), html); page(w.uid, html)
  }
  writeFileSync(join(DIST, 'widgets.json'), JSON.stringify({ version: 1, origin: origin || undefined, widgets }))
  console.log(`site: ${widgets.length * 3} widget pages (${[...facts.values()].filter(f => f.follows).length} cards with facts that follow the time) + dist/widgets.json (${((performance.now() - t0) / 1000).toFixed(1)} s)`)
  if (!og) return
  mkdirSync(join(DIST, 'og', 'widget'), { recursive: true })
  const t1 = performance.now()
  // ~0.7 s per image: cached by the renderer's source, the card's golden hashes and the board title and card name the
  // image draws (as scripts/og.ts finds them), so only changed cards re-render and a rename never keeps the old text
  const cache = process.env.OG_CACHE || join('node_modules', '.cache', 'dot480-og'), golden = readGoldens().presets, salt = createHash('sha1').update(OG_SOURCES.map(f => readFileSync(f)).join('\0')).digest('hex')
  mkdirSync(cache, { recursive: true })
  let fresh = 0
  const imageOf = new Map<string, string>()
  for (const w of widgets) {
    const title = boards.find(b => b.items.some(i => i.id === w.slug))?.title ?? ''
    const hit = join(cache, `${w.uid}-${ogKey(salt, w.slug, `${title}|${w.name}`, golden)}.png`)
    if (!existsSync(hit)) { writeFileSync(hit, ogImage(w.slug).png()); fresh++ }
    copyFileSync(hit, join(DIST, 'og', 'widget', `${w.uid}.png`))
    imageOf.set(w.slug, hit)
  }
  const t2 = performance.now()
  // a board's image is ogImage(its hero card), the same call as that card's widget image, so copy it (#544)
  const jobs: [file: string, card: string][] = [['default', heroOf(boards[0].id)], ...boards.map(b => [b.id, heroOf(b.id)] as [string, string])]
  let copied = 0
  for (const [file, card] of jobs) {
    const to = join(DIST, 'og', `${file}.png`), hit = imageOf.get(card)
    if (hit) { copyFileSync(hit, to); copied++ } else writeFileSync(to, ogImage(card).png())
  }
  console.log(`site: ${widgets.length} widget OG images (${fresh} rendered, ${widgets.length - fresh} cached) + ${jobs.length} board images (${copied} copied from their hero card's) in dist/og/ (${((t2 - t1) / 1000).toFixed(1)} s + ${((performance.now() - t2) / 1000).toFixed(1)} s)`)
}

/** What a widget OG image depends on besides its card: the OG layout and the raster path. */
const OG_SOURCES = ['scripts/og.ts', 'scripts/lib/raster.ts', 'scripts/lib/cards.ts', 'scripts/lib/stats.ts', ...['gridSampler', 'steps', 'emit', 'composite', 'cells', 'sites', 'tone'].map(f => `src/engine/sampler/${f}.ts`)]
/** A widget OG image's cache key: the OG sources' salt, the card, the text it draws (board title, card name) and its
 *  rows in `goldens/<board>.json`. */
export const ogKey = (salt: string, slug: string, text: string, golden: Goldens): string =>
  createHash('sha1').update(`${salt}|${slug}|${text}|${JSON.stringify(golden[slug] ?? null)}`).digest('hex').slice(0, 16)

if (/[\\/]scripts[\\/]site[\\/]postbuild\.ts$/.test(process.argv[1] ?? '')) postbuild({ og: !process.argv.includes('--no-og') })
