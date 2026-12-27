/**
 * Page-speed checks on a built `dist/` and `vercel.json` (the SEO page-speed pass; scripts/ci/lighthouse.ts measures
 * the same pages in a browser). Each check pins one thing Lighthouse found, so it can't come back without a browser:
 *  - every built page has at most one render-blocking stylesheet and no render-blocking script (a CSS import in a
 *    module shared by two pages becomes a second stylesheet: put it in the page's own CSS with `@import`);
 *  - the first-load fonts use `font-display: swap`, are woff2, and ship from `/assets/` (cached for a year);
 *  - caching: hashed `/assets/` are immutable, the icons, the manifest, OG images and blog images get a cache lifetime;
 *  - images: OG images are 1200 × 630 PNGs under 300 kB, every `<img>` in a built page has width, height and alt;
 *  - LCP and CLS: the blog index preloads its hero, each post carries its own in the HTML and the legal pages' font never
 *    swaps (#779), and a lazy view's placeholder holds a full screen (and so does a widget page while its card loads), so
 *    the footer never paints in the first screen and then jumps;
 *  - cold load (#348): `/`, each board page and each widget page (#540) preload the lazy chunks they are sure to need,
 *    and nothing more;
 *  - card pages (#651): each carries its card's sampled facts, so the page doesn't draw and sample its card twice;
 *  - Speculation Rules (#347, #707, ./speculation.ts): the built rules file and its header prerender the blog and ABOUT and prefetch the legal pages, nothing else.
 *
 *   npx tsx scripts/site/perf-check.ts [--dist <dir>]   → exit 1 on a failure (CI runs it after the build)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'
import { checker } from '../lib/check'
import { sourceRegex } from '../lib/vercel-source'
import { boardChunks } from '../lib/board-chunks'
import { STATIC_CLASS } from './seo-html'
import { checkSpeculation } from './speculation'
import { BLOG_MODULE, BOARD_VIEW_MODULE, BROWSE_MODULE, CATEGORY_MODULE, CHUNK_GRAPH, INPUT_MODULE, WIDGET_PAGE_MODULE, boardModules, closure, entryOf, leadBoards, modulePreloads, readGraph, widgetBoardOf } from './preload'
import { categories } from '../../src/widgets/categories'
import { ALL_POSTS } from '../../src/blog/posts'
import { IR_START } from '../../src/essay/figures/IrFrame'

const argv = process.argv.slice(2)
const DIST = argv.includes('--dist') ? argv[argv.indexOf('--dist') + 1] : 'dist'
const { assert, done } = checker('perf')
if (!existsSync(join(DIST, 'index.html'))) { assert(`perf: ${DIST}/index.html exists (run the build first)`, false); done() }

const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk(DIST)
const pages = files.filter(f => f.endsWith('.html'))
const rel = (f: string) => relative(DIST, f).replace(/\\/g, '/')

// ── render-blocking resources ──
const head = (html: string) => html.slice(0, Math.max(0, html.indexOf('</head>')))
const blockingCss = (html: string) => [...head(html).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(m => m[0]).filter(l => !/\bmedia="(print|not all)"/.test(l))
const blockingJs = (html: string) => [...head(html).matchAll(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/g)].map(m => m[0]).filter(t => !/\btype="module"|\basync\b|\bdefer\b/.test(t))
const twoCss = pages.filter(p => blockingCss(readFileSync(p, 'utf8')).length > 1)
assert('perf: every page has at most one render-blocking stylesheet', !twoCss.length,
  twoCss.length ? `${twoCss.length} pages, e.g. ${rel(twoCss[0])}: ${blockingCss(readFileSync(twoCss[0], 'utf8')).map(l => /href="([^"]+)"/.exec(l)?.[1]).join(', ')}` : `${pages.length} pages`)
const syncJs = pages.filter(p => blockingJs(readFileSync(p, 'utf8')).length)
assert('perf: no page loads a render-blocking script in <head>', !syncJs.length, syncJs.slice(0, 3).map(rel).join(', '))
const lateCrit = pages.filter(p => {
  // only where a module preload burst follows the entry (the legal pages' one small script imports nothing)
  const h = head(readFileSync(p, 'utf8')), mod = h.indexOf('<script type="module"')
  if (mod < 0 || !/<link\b[^>]*\brel="modulepreload"/.test(h)) return false
  const css = h.search(/<link\b[^>]*\brel="stylesheet"[^>]*>/), font = h.search(/<link\b[^>]*\brel="preload"[^>]*\bas="font"[^>]*\bfetchpriority="high"/)
  return (css >= 0 && css > mod) || (font >= 0 && font > mod)
})
assert('perf: every page with module preloads places its stylesheet and high-priority font preload before the module script and preloads (#617)', !lateCrit.length, lateCrit.slice(0, 3).map(rel).join(', '))

// ── fonts ──
const index = readFileSync(join(DIST, 'index.html'), 'utf8')
const css = blockingCss(index).map(l => /href="\/([^"]+)"/.exec(l)?.[1]).filter((h): h is string => !!h).map(h => readFileSync(join(DIST, h), 'utf8')).join('\n')
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(m => m[1])
assert('perf: the home page stylesheet declares its web font', faces.length > 0, `${faces.length} @font-face`)
assert('perf: every @font-face uses font-display: swap (text shows before the font loads)', faces.every(f => /font-display:\s*swap/.test(f)))
const fontUrls = faces.flatMap(f => [...f.matchAll(/url\(([^)]+)\)/g)].map(m => m[1].replace(/["']/g, '')))
assert('perf: web fonts are woff2 from /assets/ (hashed, cached for a year)', fontUrls.length > 0 && fontUrls.every(u => /^\/assets\/[^/]+\.woff2$/.test(u)), fontUrls.filter(u => !/^\/assets\/[^/]+\.woff2$/.test(u)).join(', '))

// ── caching headers (vercel.json): the last matching block wins for a key, as on Vercel ──
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] }
const cacheOf = (path: string) => vercel.headers.filter(b => sourceRegex(b.source).test(path)).flatMap(b => b.headers).filter(h => h.key.toLowerCase() === 'cache-control').pop()?.value ?? ''
const maxAge = (v: string) => Number(/max-age=(\d+)/.exec(v)?.[1] ?? 0)
const asset = files.map(rel).find(f => /^assets\/.+\.js$/.test(f)) ?? 'assets/x.js'
assert('perf: hashed /assets/ are cached for a year, immutable', maxAge(cacheOf(`/${asset}`)) >= 31536000 && /immutable/.test(cacheOf(`/${asset}`)), cacheOf(`/${asset}`))
// the manifest too (#794): every page links it, and with no lifetime each page view asks the CDN for it again
for (const p of ['/og/default.png', '/og/blog/blog-hero.png', '/favicon.svg', '/favicon.ico', '/manifest.webmanifest', '/icons/apple-touch-icon.png'])
  assert(`perf: ${p} has a cache lifetime of at least a day`, maxAge(cacheOf(p)) >= 86400, cacheOf(p) || 'none (Vercel revalidates every request)')

// ── images ──
const png = (f: string) => { const b = readFileSync(f); return b.toString('latin1', 1, 4) === 'PNG' ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null }
const og = files.filter(f => /[\\/]og[\\/]/.test(f) && f.endsWith('.png') && !/-hero\.png$/.test(f))
const badOg = og.filter(f => { const d = png(f); return !d || d.w !== 1200 || d.h !== 630 || statSync(f).size > 300 * 1024 })
assert('perf: OG images are 1200 × 630 PNGs under 300 kB', og.length > 0 && !badOg.length, badOg.length ? badOg.slice(0, 3).map(rel).join(', ') : `${og.length} images, largest ${Math.round(Math.max(...og.map(f => statSync(f).size)) / 1024)} kB`)
const imgs = pages.flatMap(p => [...readFileSync(p, 'utf8').matchAll(/<img\b[^>]*>/g)].map(m => ({ p, tag: m[0] })))
const badImg = imgs.filter(i => !/\bwidth="\d+"/.test(i.tag) || !/\bheight="\d+"/.test(i.tag) || !/\balt="/.test(i.tag))
assert('perf: every <img> in a built page has width, height (no layout shift) and alt', !badImg.length, badImg.slice(0, 2).map(i => `${rel(i.p)}: ${i.tag.slice(0, 80)}`).join('; ') || `${imgs.length} images`)

// ── LCP and layout shift ──
// the blog index's hero is an LCP image and React draws it: the page names it in a preload, so it loads with the CSS
const heroes = readdirSync(join(DIST, 'og', 'blog')).filter(f => f.endsWith('-hero.png'))
assert('perf: the blog index preloads its hero image', !heroes.includes('blog-hero.png') || /<link rel="preload" as="image" href="\/og\/blog\/blog-hero\.png" fetchpriority="high"/.test(head(readFileSync(join(DIST, 'blog', 'index.html'), 'utf8'))))
// a post's hero is its LCP image on a phone (#779): it sits in the HTML as a data URI, ahead of the crawlable text, so it
// paints before the scripts run, and it stays small because it rides with the text; a preload would fetch it twice
const HERO_MAX = 12 * 1024
const postPages = pages.filter(p => /^blog\/[^/]+\/index\.html$/.test(rel(p)))
const badHero = postPages.flatMap(p => {
  const html = readFileSync(p, 'utf8'), slug = rel(p).split('/')[1], file = join(DIST, 'og', 'blog', `${slug}-hero.png`)
  if (!existsSync(file)) return []
  const bytes = readFileSync(file), at = html.indexOf(`<img class="post-hero" src="data:image/png;base64,${bytes.toString('base64')}"`)
  return [
    (at < 0 || at > html.indexOf(`<div class="${STATIC_CLASS}"`)) && `${slug}: not in the HTML`,
    bytes.length > HERO_MAX && `${slug}: ${(bytes.length / 1024).toFixed(1)} kB (a hero with more than 256 colours loses its palette, scripts/og-blog.ts)`,
    /<link rel="preload" as="image"/.test(html) && `${slug}: preloads an image too`,
    // the one mark main.tsx waits on before React takes over (src/site/shown.ts): without it React's copy can set LCP
    html.split(' elementtiming="').length !== 2 && `${slug}: ${html.split(' elementtiming="').length - 1} elementtiming marks, wants 1`,
  ].filter((x): x is string => !!x)
})
assert(`perf: every post has its hero in the HTML, under ${HERO_MAX / 1024} kB (#779)`, postPages.length > 0 && !badHero.length, badHero.join('; ') || `${postPages.length} posts`)
// the cookbook opens on a program whose text is a phone's largest element, so the program is in the HTML too (#803)
const cookbook = readFileSync(join(DIST, 'blog', 'field-ir-cookbook', 'index.html'), 'utf8'), program = cookbook.indexOf(`>${IR_START.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</textarea>`)
assert('perf: the cookbook has its first program in the HTML, ahead of the crawlable text (#803)', program > 0 && program < cookbook.indexOf(`<div class="${STATIC_CLASS}"`))
// the legal pages' text is all in the HTML, so a face that swaps in late moves it (#779): their --sans names a face that is
// `font-display: optional`, and the page preloads that face's own file ahead of its stylesheet
const badLegal = ['privacy', 'terms'].flatMap(name => {
  const html = readFileSync(join(DIST, `${name}.html`), 'utf8'), h = head(html)
  const sheet = blockingCss(html).map(l => /href="\/([^"]+)"/.exec(l)?.[1]).filter((x): x is string => !!x).map(x => readFileSync(join(DIST, x), 'utf8')).join('\n')
  const family = /^\s*["']?([^"',]+)/.exec([...sheet.matchAll(/--sans:([^;}]+)/g)].pop()?.[1] ?? '')?.[1]?.trim()
  const own = [...sheet.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(m => m[1]).filter(f => /font-family:\s*["']?([^"';]+)/.exec(f)?.[1]?.trim() === family)
  const url = /url\(["']?([^"')]+)/.exec(own[0] ?? '')?.[1], at = url ? h.search(new RegExp(`<link rel="preload" href="${url.replace(/[.]/g, '\\.')}" as="font"`)) : -1
  return own.length && own.every(f => /font-display:\s*optional/.test(f)) && at >= 0 && at < h.indexOf('rel="stylesheet"') ? [] : [`${name}: --sans is ${family ?? 'unset'}, ${own.length} face(s), ${at < 0 ? 'not preloaded' : 'preloaded'}`]
})
assert('perf: the legal pages paint in one face (font-display: optional, its file preloaded), so their text never reflows (#779)', !badLegal.length, badLegal.join('; '))
// blog.html is the bare blog entry (and the dev server's fallback): a hero preload there would fetch an image it may never show
assert('perf: the blog fallback page (blog.html) preloads no image', !/<link rel="preload" as="image"/.test(readFileSync(join(DIST, 'blog.html'), 'utf8')))
// a lazy view's placeholder holds a full screen, so the footer first paints below the fold (CLS on /browse/, /about
// and the widget pages came from a 60vh placeholder)
const loading = /(?:^|\})\.view-loading\{([^}]*)\}/.exec(css)?.[1] ?? ''
assert('perf: the lazy view placeholder is at least a screen tall (no footer jump)', /min-height:100s?vh/.test(loading), loading || 'no .view-loading rule')
// the same for a widget page while its card's board loads (its own chunk's stylesheet)
const lazyCss = files.filter(f => /^assets\/[^/]+\.css$/.test(rel(f))).map(f => readFileSync(f, 'utf8')).join('\n')
assert('perf: a loading widget page is at least a screen tall (no footer jump on phones)', /\.wp\[aria-busy=("?)true\1\]\{[^}]*min-height:100s?vh/.test(lazyCss))
const firstSheets = new Set(blockingCss(index).map(l => /href="\/([^"]+)"/.exec(l)?.[1]))
const chunkCss = files.filter(f => /^assets\/[^/]+\.css$/.test(rel(f)) && !firstSheets.has(rel(f))).map(f => readFileSync(f, 'utf8')).join('\n')
// on a desktop the card page's frame (its shell the viewport's height, the footer at its bottom) is first-load CSS, and
// the placeholder fills the frame: in the card chunk's CSS, the footer painted below the placeholder and jumped up into
// view when the chunk landed (CLS 0.0063, #794; scripts/verify/card-frame.ts checks the cascade from the source)
assert('perf: the card page\'s desktop frame is in the first-load CSS, the card chunk\'s CSS leaves the shell alone (no footer jump on desktops)',
  /\.shell--widget\{[^}]*height:100svh/.test(css) && /\.shell--widget>main>\.view-loading\{[^}]*min-height:0/.test(css) && !/\.shell--widget(?:>main|>\.bottom)?\{[^}]*(?:height|flex|margin|padding)/.test(chunkCss))

// ── cold-load hints (#348, scripts/site/preload.ts) ──
// `/` and each board page preload the lazy chunks they are sure to need, and no other page preloads any. The expected
// lists come from the chunk files on disk (their static imports, as size.ts reads them); only the roots' file names
// come from the build's chunk graph.
if (!existsSync(CHUNK_GRAPH)) assert(`perf: the build left its chunk graph (${CHUNK_GRAPH})`, false)
else {
  const graph = readGraph(), mods = boardModules(), assets = join(DIST, 'assets'), importsOf = new Map<string, string[]>()
  const imports = (f: string) => importsOf.get(f) ?? importsOf.set(f, existsSync(join(assets, f)) ? [...readFileSync(join(assets, f), 'utf8').matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map(m => m[1]) : []).get(f)!
  const loadedBy = (html: string) => { const e = entryOf(html); return new Set(e ? closure(imports, [e]) : []) }
  /** A page's module preloads beyond its entry's static closure (which Vite preloads itself). */
  const extra = (html: string) => { const loaded = loadedBy(html); return modulePreloads(html).filter(f => !loaded.has(f)) }
  const want = (html: string, roots: string[]) => closure(imports, roots.map(r => graph.modules[r] ?? `(no chunk for ${r})`), loadedBy(html))
  /** Empty when `html` preloads exactly what `roots` need, each root included; else what it has against what it needs. */
  const diff = (html: string, roots: string[]) => {
    const has = extra(html), need = want(html, roots)
    const ok = has.length === need.length && need.every(f => has.includes(f)) && roots.every(r => has.includes(graph.modules[r]))
    return ok ? '' : `has ${has.join(', ') || 'none'}; needs ${need.join(', ')}`
  }
  const lead = leadBoards(), home = readFileSync(join(DIST, 'index.html'), 'utf8')
  const homeDiff = diff(home, [BROWSE_MODULE, ...lead.map(id => mods.get(id) ?? id), INPUT_MODULE])
  assert(`perf: / preloads ALL's chunk, its first row's boards (${lead.join(', ')}) and the card input layer, and nothing more`, lead.length > 0 && !homeDiff, homeDiff)
  const badBoards = [...mods].map(([id, mod]) => [id, diff(readFileSync(join(DIST, id, 'index.html'), 'utf8'), [BOARD_VIEW_MODULE, mod, INPUT_MODULE])]).filter(([, d]) => d)
  assert('perf: each board page preloads the board view, its own chunk and the card input layer, and nothing more', mods.size > 0 && !badBoards.length, badBoards.slice(0, 3).map(([id, d]) => `${id}: ${d}`).join('; ') || `${mods.size} boards`)
  const badCategories = categories.map(c => [c.id, diff(readFileSync(join(DIST, c.id, 'index.html'), 'utf8'), [CATEGORY_MODULE, mods.get(c.boards[0]) ?? c.boards[0], INPUT_MODULE])]).filter(([, d]) => d)
  assert('perf: each category page preloads its own chunk, its first board\'s and the card input layer, and nothing more (#724)', !badCategories.length, badCategories.slice(0, 3).map(([id, d]) => `${id}: ${d}`).join('; '))
  // #803: a post's HTML names only its small entry. Lighthouse adds every script that finished before the hero's paint to
  // LCP, so the page (React and all) starts once the hero is on screen; the index has no built top and preloads the page
  const ENTRY_MAX = 5 * 1024
  const badPosts = postPages.flatMap(p => {
    const html = readFileSync(p, 'utf8'), files = [...new Set([...loadedBy(html), ...modulePreloads(html)])]
    const bytes = files.reduce((n, f) => n + gzipSync(readFileSync(join(assets, f))).length, 0), app = graph.modules[BLOG_MODULE]
    // what the entry then preloads beside the page: the body's chunks, all of them and nothing else
    const post = ALL_POSTS.find(x => x.slug === rel(p).split('/')[1])!, page = closure(imports, [app], loadedBy(html))
    const body = closure(imports, (post.kind === 'essay' ? ['src/essay/Essay'] : ['src/blog/Doc', `docs/blog/${post.slug}`]).map(r => graph.modules[r] ?? `(no chunk for ${r})`), new Set([...loadedBy(html), ...page]))
    const named = / data-chunks="([^"]*)"/.exec(html)?.[1].split(' ') ?? []
    return [
      !(files.length && app && !files.includes(app) && bytes <= ENTRY_MAX) && `${rel(p)}: ${(bytes / 1024).toFixed(1)} kB in ${files.join(', ')}`,
      named.slice().sort().join() !== body.slice().sort().join() && `${rel(p)}: names ${named.join(', ') || 'none'}; its body needs ${body.join(', ')}`,
    ].filter((x): x is string => !!x)
  })
  assert(`perf: a post's HTML starts under ${ENTRY_MAX / 1024} kB gz of script, and names its body's chunks for after its hero (#803)`, postPages.length > 0 && !badPosts.length, badPosts.slice(0, 2).join('; '))
  const blogDiff = diff(readFileSync(join(DIST, 'blog', 'index.html'), 'utf8'), [BLOG_MODULE])
  assert('perf: the blog index preloads the blog\'s page, and nothing more (#803)', !blogDiff, blogDiff)
  // a widget page (#540): the card page's chunk and its board's closure; the board chunk the graph names must be one the
  // manifest's loader fetches (found by content, scripts/lib/board-chunks.ts), so the graph can't point at the wrong file
  const boardFiles = new Set(boardChunks(assets)), widgetPages = pages.filter(p => /^(widget\/[^/]+|[^/]+)\/index\.html$/.test(rel(p)) && widgetBoardOf(readFileSync(p, 'utf8')))
  const badWidgets = widgetPages.flatMap(p => {
    const html = readFileSync(p, 'utf8'), id = widgetBoardOf(html)!, mod = mods.get(id), d = mod ? diff(html, [WIDGET_PAGE_MODULE, mod, INPUT_MODULE]) : `no loader for board ${id}`
    return d ? [`${rel(p)}: ${d}`] : !boardFiles.has(graph.modules[mod!]) ? [`${rel(p)}: ${graph.modules[mod!]} is not a board chunk`] : []
  })
  assert('perf: each widget page preloads the card page, its board and the card input layer, and nothing more', widgetPages.length > 0 && !badWidgets.length, badWidgets.slice(0, 3).join('; ') || `${widgetPages.length} pages`)
  // #617: on a phone the concept credit is a henry card page's LCP text; its words (the blurbs chunk) load with the card
  // page's chunk, not one round trip after the card mounts
  const blurbsFile = graph.modules['src/widgets/blurbs'], timer = join(DIST, 'widget', 'timer', 'index.html')
  assert('perf: a card page preloads the blurbs chunk (the concept credit paints with the card, #617)', !!blurbsFile && existsSync(timer) && modulePreloads(readFileSync(timer, 'utf8')).includes(blurbsFile), blurbsFile ?? 'no chunk for src/widgets/blurbs')
  // #651: each card page carries its card's sampled facts, so the page doesn't draw and sample its card a second time
  const head = (slug: string) => { const f = join(DIST, 'widget', slug, 'index.html'); return existsSync(f) ? /<meta name="dot480:widget"[^>]*>/.exec(readFileSync(f, 'utf8'))?.[0] ?? '' : '' }
  const bare = widgetPages.filter(p => !/<meta name="dot480:widget"[^>]* data-facts="/.test(readFileSync(p, 'utf8'))).map(rel)
  assert('perf: every card page carries its sampled facts (timer\'s and gpu-starfield\'s steady, pond-koi\'s following the time, #651)',
    !bare.length && [head('timer'), head('gpu-starfield')].every(h => / data-facts="/.test(h) && !/data-facts-follow/.test(h)) && /data-facts-follow/.test(head('pond-koi')), bare.slice(0, 3).join(', '))
  // #540: the How it’s made lines load after the card page has drawn (CardMade, onSettled), so they stay out of the card
  // page chunk's static closure and out of its preload hints (inside it they cost pond-koi's phone LCP and TBT)
  const madeFile = graph.modules['src/widgets/made'], pageClosure = closure(imports, [graph.modules[WIDGET_PAGE_MODULE]])
  assert('perf: the How it’s made lines are a chunk of their own, outside the card page chunk and its preloads (#540)',
    !!madeFile && madeFile !== graph.modules[WIDGET_PAGE_MODULE] && !pageClosure.includes(madeFile) && existsSync(timer) && !modulePreloads(readFileSync(timer, 'utf8')).includes(madeFile),
    madeFile ?? 'no chunk for src/widgets/made')
  const hinted = new Set(['index.html', 'blog/index.html', ...[...mods.keys(), ...categories.map(c => c.id)].map(id => `${id}/index.html`), ...widgetPages.map(rel)])
  const others = pages.filter(p => !hinted.has(rel(p)) && extra(readFileSync(p, 'utf8')).length)
  assert('perf: no other page preloads a lazy chunk', !others.length, others.slice(0, 3).map(rel).join(', '))
  const missing = pages.flatMap(p => modulePreloads(readFileSync(p, 'utf8'))).filter(f => !existsSync(join(assets, f)))
  assert('perf: every module preload names a built file', !missing.length, [...new Set(missing)].slice(0, 3).join(', '))
}

// ── Speculation Rules (#347): the built copy of the rules, with the header that names it ──
checkSpeculation(assert, DIST)

done('perf checks passed')
