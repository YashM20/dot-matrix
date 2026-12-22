/**
 * The crawlable markup `scripts/site/seo.ts` puts into the built pages (issue #146): plain HTML strings, no DOM.
 * Every page's root gets a block a crawler can read without running JS (headings, blurbs, links). React's
 * `createRoot` replaces the root on mount, so nothing hydrates against it. The block is visually hidden while the
 * app loads (no flash) and shown as a plain page when scripts are off (`<noscript>`). It is never `display:none`.
 */
import { boardIds, boardLabel, boardManifest, nextBoard } from '../../src/widgets/manifest'
import { categories, categoryById, categoryOf } from '../../src/widgets/categories'
import { boardBlurbs, conceptCredit } from '../../src/widgets/blurbs'
import { ABOUT_META, SITE_DESCRIPTION, SITE_NAME } from '../../src/site/meta'
import { ABOUT_PATH } from '../../src/site/paths'
import { widgetTitle } from '../../src/site/widget-meta'
import { releases } from '../../src/changelog'
import { BLOG, ESSAY_SLUG, groupedPosts, nextRead, POSTS, postPath, type PostInfo } from '../../src/blog/posts'
import { blogBoards, openCardText, readFor } from '../../src/blog/post-cards'
import { cardLinks } from '../../src/widgets/related'
import { cardChips } from '../../src/widgets/meta'
import { tryLine } from '../../src/widgets/try'
import { MADE, madeLine } from '../../src/widgets/made'
import { boardIntros, introPost } from '../../src/widgets/intros'
import { EXPERIMENTS, LAB, experimentPath } from '../../src/lab/experiments'
import { inline, parse, tex, type Block, type Inline, type ListBlock } from '../../src/blog/markdown'
import { flag } from '../../src/site/flags'
import { aboutLede } from '../../src/components/aboutText'
import { nextCategory } from '../../src/components/browse/data'
import { ESSAY_LEDE, ESSAY_SECTIONS, essayOutro, type EssayBlock } from '../../src/essay/text'

/** The fields of a `dist/widgets.json` row this step reads (the facts are optional, so a test can pass a bare row). */
export interface WidgetRow {
  slug: string; uid: string; name: string; blurb: string; board: string; boards: string[]; tags: string[]; url: string
  group?: string; grid?: { cols: number; rows: number; pitch: number }; dots?: number; renderer?: string; layerCount?: number; layers?: string[]
  controls?: string[]; hint?: string; animated?: boolean; live?: boolean; media?: string; clock?: boolean
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** schema.org JSON-LD as a data block (not script: CSP-safe); `<` escaped so text can never close the element. */
export const jsonLd = (o: object) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`

/**
 * The class of the static block, and the head styles that hide it while the app loads and show it without JS. Hidden,
 * it is a 1 px clip. At phone width (`SKIP_WIDTH`, where the static rail or board head paints the first words) it also
 * sits off-screen with `content-visibility: auto`, so the browser skips its layout, its text's shaping and its font
 * lookups: on main that was most of the first layout of a phone's card or board page, before any script ran (#794).
 * Wider, nothing else is laid out before the app, so the block stays: its layout there resolves the page's fonts in a
 * short task while the scripts load, and skipping it moved that work into React's first render (a longer longest task
 * at 4x CPU, perf-ab). Its words stay in the DOM and the accessibility tree, and a link focused in it brings it back.
 */
export const STATIC_CLASS = 'dot-static'
export const SKIP_WIDTH = 760
const HIDE = `.${STATIC_CLASS}{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}`
  + `@media (max-width:${SKIP_WIDTH}px){.${STATIC_CLASS}{left:-9999px;content-visibility:auto;contain-intrinsic-size:1px 1px}}`
const SHOW = `.${STATIC_CLASS}{position:static;width:auto;height:auto;margin:0 auto;padding:24px;overflow:visible;clip:auto;clip-path:none;white-space:normal;content-visibility:visible;contain-intrinsic-size:none;max-width:68ch;font:16px/1.6 system-ui,sans-serif}`
  + `.${STATIC_CLASS} a{color:inherit}.${STATIC_CLASS} pre{white-space:pre-wrap}`
export const staticStyles = (): string => `<style>${HIDE}</style><noscript><style>${SHOW}</style></noscript>`

const boardTitle = (id: string) => boardManifest.find(b => b.id === id)?.title ?? id.toUpperCase()
const boardLink = (id: string) => `<a href="/${id}/">${esc(boardLabel(id))}</a>`
/** A category's page (#724) by its label: what the picker calls it. */
export const categoryLink = (id: string) => { const c = categoryById(id)!; return `<a href="/${c.id}/">${esc(c.label)}</a>` }
const siteNav = (...extra: string[]) => `<nav aria-label="Breadcrumb"><a href="/">${SITE_NAME}</a>${extra.map(x => ` / ${x}`).join('')}</nav>`
const wrap = (body: string) => `<div class="${STATIC_CLASS}">${body}</div>`
/** "A, B and C" */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

const cardItems = (id: string, widgets: readonly WidgetRow[]) => widgets.filter(w => w.board === id).map(w => `<li><a href="${esc(w.url)}">${esc(widgetTitle(w.name))}</a>: ${esc(w.blurb)}</li>`).join('')

/** The home page (ALL, #315): what the site is, every board by category (#724) with a link to each of its cards, and the other pages. */
export function homeBody(widgets: readonly WidgetRow[]): string {
  const groups = categories.map(c => `<h2>${categoryLink(c.id)}</h2><p>${esc(c.blurb)}</p>${c.boards
    .map(id => `<h3>${boardLink(id)}</h3><p>${esc(boardBlurbs[id])}</p><ul>${cardItems(id, widgets)}</ul>`).join('')}`).join('')
  const more = [
    `<li><a href="${postPath()}">Blog</a>: ${esc(BLOG.dek)}</li>`, ...(flag('lab') ? [`<li><a href="${LAB.path}">Lab</a>: ${esc(LAB.dek)}</li>`] : []),
    `<li><a href="${ABOUT_PATH}">About</a>: ${esc(ABOUT_META.description)}</li>`, '<li><a href="/privacy">Privacy</a></li>', '<li><a href="/terms">Terms</a></li>',
  ].join('')
  return wrap(`<h1>${SITE_NAME}</h1><p>${esc(SITE_DESCRIPTION)}</p>${groups}<h2>More</h2><ul>${more}</ul>`)
}

/** A board's intro, as the board page shows it under the grid (`src/components/BoardIntro.tsx`, #540): the text, then the
 * related board and the post that explains the board. Empty for a board without one. */
export function introHtml(id: string): string {
  const intro = boardIntros[id as keyof typeof boardIntros], post = introPost(id)
  if (!intro) return ''
  return `<p>${esc(intro.text)}</p><p>Related board: ${boardLink(intro.related)}`
    + (post ? ` · Read: <a href="${postPath(post.slug)}">${esc(post.title)}</a>` : '') + '</p>'
}

const howItWorks = () => `How it works: <a href="${postPath(ESSAY_SLUG)}">${esc(POSTS.find(p => p.slug === ESSAY_SLUG)?.title ?? 'The essay')}</a>`
/** The end of a board page (`NextBoard`, src/components/NextBoard.tsx): the essay, and the next board in its group. */
export const nextBoardHtml = (id: string) => `<p>${howItWorks()} · Next board: ${boardLink(nextBoard(id))}</p>`

/** A board page: the breadcrumb through its category (#724), its title, its blurb, its intro, a link to every card's
 * widget page, the next board and its category. */
export function boardBody(id: string, cards: readonly WidgetRow[]): string {
  const list = cards.map(w => `<li><a href="${esc(w.url)}">${esc(widgetTitle(w.name))}</a>: ${esc(w.blurb)}</li>`).join('')
  const c = categoryOf(id)
  return wrap(`${siteNav(categoryLink(c.id), boardLink(id))}<h1>${esc(boardTitle(id))}</h1><p>${esc(boardBlurbs[id as keyof typeof boardBlurbs] ?? '')}</p>${introHtml(id)}`
    + `<h2>${cards.length} card${cards.length === 1 ? '' : 's'}</h2><ul>${list}</ul>${nextBoardHtml(id)}`
    + `<p>More in ${categoryLink(c.id)} · <a href="/">All boards</a></p>`)
}

/** A category page (#724): the breadcrumb, its name and line, then each of its boards (subcategories) under a heading
 * that links the board, with the board's line and a link to every card; then the next category (`NextCategory`,
 * src/components/browse/NextCategory.tsx, #804) and the others. */
export function categoryBody(id: string, widgets: readonly WidgetRow[]): string {
  const c = categoryById(id)!, n = c.boards.reduce((k, b) => k + widgets.filter(w => w.board === b).length, 0)
  const boards = c.boards.map(b => `<h2>${boardLink(b)}</h2><p>${esc(boardBlurbs[b])}</p><ul>${cardItems(b, widgets)}</ul>`).join('')
  const others = categories.filter(x => x.id !== c.id).map(x => `<li>${categoryLink(x.id)}: ${esc(x.blurb)}</li>`).join('')
  return wrap(`${siteNav(categoryLink(c.id))}<h1>${esc(c.label)}</h1><p>${esc(c.blurb)}</p><p>${n} cards on ${c.boards.length} boards.</p>${boards}`
    + `<p>${howItWorks()} · Next category: ${categoryLink(nextCategory(c.id).id)}</p><h2>Other categories</h2><ul>${others}</ul><p><a href="/">All boards</a></p>`)
}

/** A board's cards among `widgets` (the built index, board order): what the card page's previous and next walk. */
export const onBoard = (board: string, widgets: readonly WidgetRow[]) => widgets.filter(c => (c.boards.length ? c.boards : [c.board]).includes(board))

/** A widget page: the card's name and blurb, the boards that show it, then the card page's links (#540): previous and
 * next on its board (the next board on a one-card board), up to three related cards and the Read line (`readFor`). */
export function widgetBody(w: WidgetRow, widgets: readonly WidgetRow[] = []): string {
  const on = w.boards.length ? w.boards : [w.board]
  const card = (c: WidgetRow) => `<a href="${esc(c.url)}">${esc(widgetTitle(c.name))}</a>`
  const { steps, related } = cardLinks(w, onBoard(w.board, widgets), widgets)
  const read = readFor(w.slug, w.board)
  const links = steps.map(s => `<li>${s.rel === 'prev' ? 'Previous' : 'Next'}: ${card(s.card)}</li>`).join('')
    + (steps.length ? '' : `<li>Next board: ${boardLink(nextBoard(w.board))}</li>`)
    + (related.length ? `<li>Related: ${related.map(c => card(c) + (c.board === w.board ? '' : ` (${esc(boardLabel(c.board))})`)).join(', ')}</li>` : '')
    + (read ? `<li>Read: <a href="${esc(read.href)}">${esc(read.title)}</a></li>` : '')
  return wrap(`${siteNav(categoryLink(categoryOf(w.board).id), boardLink(w.board), esc(widgetTitle(w.name)))}<h1>${esc(widgetTitle(w.name))}</h1><p>${esc(w.blurb)}</p>`
    + `<p>A dot-matrix card on the ${andList(on.map(boardLink))} board${on.length === 1 ? '' : 's'}.</p>`
    + cardFacts(w) + (links ? `<ul>${links}</ul>` : '') + madeHtml(w.slug) + `<p><a href="/">All boards</a></p>`)
}

/** The card's "How it’s made" line (`src/widgets/made.ts`, #540) after the links, where the card page shows it last in its rail. */
export const madeHtml = (slug: string) => { const m = madeLine(slug); return m ? `<dl><dt>${MADE}</dt><dd>${esc(m)}</dd></dl>` : '' }

/** The card page's "what it does" chips and facts table (`CardFacts` in src/components/widget/CardRail.tsx), as text,
 * led by the Try line (`src/widgets/try.ts`, #540). */
function cardFacts(w: WidgetRow): string {
  const chips = cardChips(w).map(c => c.toLowerCase())
  const facts: [string, string | undefined][] = [
    ['Try', tryLine(w.slug)], ['Kind', w.group], ['Grid', w.grid && `${w.grid.cols} × ${w.grid.rows} dots · ${w.grid.pitch} px pitch`], ['Dots lit', w.dots?.toLocaleString('en')],
    ['Renderer', w.renderer?.toUpperCase()], ['Layers', w.layers && `${w.layerCount} · ${w.layers.join(', ')}`],
    ['Controls', w.controls?.length ? w.controls.join(', ') : undefined], ['Tags', w.tags.length ? w.tags.join(' · ') : undefined], ['Id', `${w.slug} ${w.uid}`],
  ]
  return (chips.length ? `<p>What it does: ${esc(chips.join(', '))}</p>` : '')
    + `<dl>${facts.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v!)}</dd>`).join('')}</dl>`
}

/** Boards as a list: each by name, with its blurb (the blog's board lists). */
const boardList = (ids: readonly string[]) => `<ul>${ids.map(id => `<li>${boardLink(id)}: ${esc(boardBlurbs[id as keyof typeof boardBlurbs] ?? '')}</li>`).join('')}</ul>`

/** The blog index as the app shows it (#692): the jump row to each group, then every group under its heading with each
 * post's line and date, then the boards the posts explain (`BlogBoards`, src/blog/PostBoards.tsx). */
export function blogIndexBody(): string {
  const groups = groupedPosts()
  // one line of links, like the breadcrumb, so the row reads as a row with no stylesheet
  const jump = `<nav aria-label="Kinds of post">${groups.map(g => `<a href="#${g.id}">${g.label}</a>`).join(' · ')}</nav>`
  const post = (p: PostInfo) => `<li><a href="${postPath(p.slug)}">${esc(p.title)}</a>: ${esc(p.dek)} <time datetime="${p.date}">${p.date}</time></li>`
  const lists = groups.map(g => `<section id="${g.id}" aria-labelledby="${g.id}-h"><h2 id="${g.id}-h">${g.label}</h2><ul>${g.posts.map(post).join('')}</ul></section>`).join('')
  return wrap(`${siteNav(`<a href="${postPath()}">Blog</a>`)}<h1>Blog</h1><p>${esc(BLOG.dek)}</p>${jump}${lists}`
    + `<h2>Explore the boards</h2><p>The posts explain these boards. Each one is a page of live cards.</p>${boardList(blogBoards())}<p><a href="/">All boards</a></p>`)
}

/**
 * ABOUT (`/about/`): what this is, the links, the credits and the visitor log, as `src/components/About.tsx` shows them
 * with the `make` flag off (its default). The app's view replaces this block on mount.
 */
export function aboutBody(): string {
  const c = conceptCredit, log = releases.map(r => `<li><b>${esc(r.version)}</b> <time datetime="${esc(r.date)}">${esc(r.date)}</time>: ${esc(r.title)}. ${esc(r.summary)}</li>`).join('')
  return wrap(`${siteNav(`<a href="${ABOUT_PATH}">About</a>`)}<h1>About</h1>`
    + `<p>${esc(aboutLede(flag('make')))}</p>`
    + `<p><a href="/blog/dot-matrix-essay/">HOW IT WORKS</a> · <a href="${postPath()}">Blog</a> · <a href="https://github.com/YashM20/dot-matrix">Source</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>`
    + `<h2>Browse by category</h2><ul>${categories.map(c => `<li>${categoryLink(c.id)}: ${esc(c.blurb)}</li>`).join('')}</ul><p><a href="/">All boards</a></p>`
    + `<h2>Credits</h2><p>This project started from the ESP-Mosaico concept screens for a 480 × 480 OLED device by <a href="${esc(c.profile)}" rel="noreferrer">${esc(c.by)} (${esc(c.handle)})</a>. The first seven boards rebuild his sheets, and the 480 in Dot/480 is his screen. Cards built on someone else's work name it on their own page. The full list is in <a href="https://github.com/YashM20/dot-matrix/blob/main/docs/CREDITS.md">CREDITS.md</a>.</p>`
    + `<h2>What changed</h2><ul>${log}</ul>`)
}

/** The lab index: every piece with its line. */
export function labBody(): string {
  const list = EXPERIMENTS.map(x => `<li><a href="${experimentPath(x.slug)}">${esc(x.title)}</a>: ${esc(x.dek)}</li>`).join('')
  return wrap(`${siteNav(`<a href="${LAB.path}">Lab</a>`)}<h1>${esc(LAB.title)}</h1><p>${esc(LAB.dek)}</p><ul>${list}</ul>`)
}

// ── a markdown post as static HTML (the same parser the blog uses, src/blog/markdown.ts) ──

const maths = (src: string) => tex(src).map(r => (r.t === 'text' ? esc(r.s) : `<${r.t}>${esc(r.s)}</${r.t}>`)).join('')
/** A link as the blog writes it: another post's file becomes its page, an outside link gets `rel=noreferrer`. */
function href(h: string): string {
  const md = /^([a-z0-9-]+)\.md(#.*)?$/.exec(h)
  return md ? postPath(md[1]) + (md[2] ?? '') : h
}
function spans(c: Inline[]): string {
  return c.map(x => {
    switch (x.t) {
      case 'text': return esc(x.s)
      case 'code': return `<code>${esc(x.s)}</code>`
      case 'math': return maths(x.s)
      case 'b': return `<b>${spans(x.c)}</b>`
      case 'i': return `<em>${spans(x.c)}</em>`
      case 'a': return `<a href="${esc(href(x.href))}"${/^https?:/.test(x.href) ? ' rel="noreferrer"' : ''}>${spans(x.c)}</a>`
    }
  }).join('')
}
const list = (b: ListBlock): string => {
  const items = b.items.map(it => `<li>${spans(it.c)}${it.sub ? list(it.sub) : ''}</li>`).join('')
  return b.ordered ? `<ol${b.start === 1 ? '' : ` start="${b.start}"`}>${items}</ol>` : `<ul>${items}</ul>`
}
/** One block; a live-card figure becomes its caption and a link to the card's page by name, other figure notes are left out. */
function block(b: Block, widgets: ReadonlySet<string>): string {
  switch (b.t) {
    case 'p': return `<p>${spans(b.c)}</p>`
    case 'list': return list(b)
    case 'table': return `<table><thead><tr>${b.head.map(c => `<th>${spans(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map(c => `<td>${spans(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    case 'code': return `<pre><code>${esc(b.text)}</code></pre>`
    case 'math': return `<p>${maths(b.tex)}</p>`
    case 'h': return b.level === 1 ? '' : `<h${b.level} id="${esc(b.id)}">${spans(inline(b.text))}</h${b.level}>`
    case 'visual': {
      if (b.kind !== 'card' || !widgets.has(b.what)) return ''
      const cap = b.notice ? b.notice[0].toUpperCase() + b.notice.slice(1) + (/[.!?]$/.test(b.notice) ? '' : '.') : ''
      return `<figure><figcaption>${esc(cap)} <a href="/widget/${esc(b.what)}/">${esc(openCardText(b.what))}</a></figcaption></figure>`
    }
  }
}

// ── the essay (a TSX page with live figures): its words from src/essay/text.ts, the source the page renders too ──

const mdHtml = (s: string) => spans(inline(s))
function essayBlock(b: EssayBlock): string {
  if ('steps' in b) return `<ol>${b.steps.map(x => `<li>${mdHtml(x.text)}</li>`).join('')}</ol>`
  if ('credits' in b) return `<ul>${b.credits.map(x => `<li>${mdHtml(x.text)}</li>`).join('')}</ul>`
  if ('moment' in b) return `<p><b>Signature moment ${b.moment}</b> <b>${esc(b.title)}</b> ${mdHtml(b.text)}</p>`
  if ('fig' in b) return `<figure><figcaption>${mdHtml(b.text)}</figcaption></figure>`
  return `<p>${mdHtml(b.text)}</p>`
}
/** The essay's whole text: the lede, then every section under its numbered h2 (the page's anchors), figures as their captions. */
export function essayHtml(): string {
  return `<p>${mdHtml(ESSAY_LEDE.text)}</p>` + ESSAY_SECTIONS.map(s => `<section><h2 id="${esc(s.id)}">${esc(`${s.num}. ${s.title}`)}</h2>${s.blocks.map(essayBlock).join('')}`
    + (s.id === 'credits' ? `<p>${mdHtml(essayOutro(boardIds.length, flag('make')))}</p>` : '') + '</section>').join('')
}

/** A post's page: its title and line, its whole text (a markdown post's, or the essay's from src/essay/text.ts), then the
 * boards it explains (`PostBoards`, src/blog/PostBoards.tsx) and the next read. */
export function postBody(p: PostInfo, md: string | undefined, widgets: ReadonlySet<string>): string {
  const head = `${siteNav(`<a href="${postPath()}">Blog</a>`, esc(p.title))}<article><h1>${esc(p.title)}</h1><p>${esc(p.dek)}</p><p><time datetime="${p.date}">${p.date}</time></p>`
  const text = p.kind === 'essay' ? essayHtml() : md === undefined ? '' : parse(md).map(b => block(b, widgets)).join('')
  const next = nextRead(p.slug)
  const boards = p.boards?.length ? `<h2>Boards in this post</h2>${boardList(p.boards)}` : ''
  return wrap(`${head}${text}</article>${boards}${next ? `<p>Next read: <a href="${postPath(next.slug)}">${esc(next.title)}</a></p>` : ''}<p><a href="${postPath()}">All posts</a></p>`)
}
