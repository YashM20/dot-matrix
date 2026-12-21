/**
 * The static heads beyond the boards' (#780, scripts/site/board-head-html.ts) for `pnpm verify`: `/`, every category page,
 * ABOUT and the one-card boards carry a copy of their largest text, word for word what the view draws (both read it from
 * one source), named by the place App opens at that address; the rules the copy mirrors still match the page's CSS; each
 * view waits for the copy's first paint and takes it out; and a category page draws its boards' lines in its first commit,
 * so nothing lands late and moves the cards. The boards' own copy is `./board-head.ts`; the built pages are checked by
 * `scripts/site/seo-check.ts`. On its own: `node_modules/.bin/tsx scripts/verify/front-heads.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIcon } from '../../src/components/icons'
import { aboutLede, ABOUT_JUMP } from '../../src/components/aboutText'
import { ALL_LINE, boardRows, ROWS } from '../../src/components/browse/data'
import { flag } from '../../src/site/flags'
import { viewFromUrl } from '../../src/site/views'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { categories } from '../../src/widgets/categories'
import { boardIntros } from '../../src/widgets/intros'
import { boardIds, boardLabel } from '../../src/widgets/manifest'
import { ARROW, BOARD_HEAD_CSS, HEAD as H, oneCard, staticHeads } from '../site/board-head-html'
import { esc } from '../site/seo-html'
import { checker, type Assert } from '../lib/check'
import { decls } from './card-rail'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
/** CSS on one line per rule, as `decls` looks for it. */
const flat = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\}/g, '} ')
const rules = (css: string, sel: string) => decls(flat(css), sel)
/** The inside of the `@media` block(s) with this condition. */
const media = (css: string, cond: string) => {
  const s = flat(css).replace(/\s*:\s*/g, ':'), out: string[] = []
  for (let i = s.indexOf(`@media ${cond}`); i >= 0; i = s.indexOf(`@media ${cond}`, i + 1)) {
    let depth = 0, j = s.indexOf('{', i)
    const from = j + 1
    do { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++ } while (depth && j < s.length)
    out.push(s.slice(from, j - 1))
  }
  return out.join(' ')
}

export function frontHeadChecks(assert: Assert) {
  const heads = new Map(staticHeads())
  const para = (part: string, text: string) => `<p class="${H}-${part}"${part === 'blurb' || part === 'lede' ? ` elementtiming="${H}"` : ''}>${esc(text)}</p>`
  const single = boardIds.filter(oneCard)
  const want: [path: string, ...parts: string[]][] = [
    ['/', para('blurb', ALL_LINE)], ['/about/', para('lede', aboutLede(flag('make'))), ...ABOUT_JUMP.map(([, l]) => `<span>${l}</span>`)],
    ...categories.map(c => [`/${c.id}/`, para('blurb', c.blurb), `<span class="${H}-link">${esc(boardLabel(c.boards[0]))}<`, para('line', boardBlurbs[c.boards[0]])] as [string, ...string[]]),
    ...single.map(id => [`/${id}/`, para('intro-text', boardIntros[id as keyof typeof boardIntros].text)] as [string, ...string[]]),
  ]
  const lost = want.flatMap(([path, ...parts]) => { const b = heads.get(path)?.body ?? ''; return parts.filter(x => !b.includes(x)).map(x => `${path}: ${x.slice(0, 60)}`) })
  assert(`front heads: /, ${categories.length} category pages, /about/ and the one-card boards (${single.join(', ')}) carry a copy of their largest text (#780)`, single.length > 0 && !lost.length, lost.slice(0, 4).join('; '))
  const focus = [...heads].filter(([, h]) => /<a\b|href=|tabindex|<h\d/.test(h.body) || !/^<div class="[^"]+" data-at="[^"]+" aria-hidden="true">/.test(h.body)).map(([p]) => p)
  assert('front heads: every copy is aria-hidden, with no link and no heading', !focus.length, focus.join(', '))

  // the place each copy names is the one App opens at its address: another name would take the copy out in App's first commit
  const wrongAt = [...heads].filter(([path, h]) => {
    const v = viewFromUrl('', path), at = `${v.view}|${v.all ? '*' : v.category ? `@${v.category}` : v.board}`
    return !h.body.includes(`data-at="${at}"`)
  }).map(([p]) => p)
  const app = read('src/App.tsx')
  assert('front heads: each copy names the place App opens at its address, and App keeps only that one', !wrongAt.length && app.includes("const at = `${place}|${all ? '*' : category ? `@${category}` : board}`") && app.includes("dropHead(widget ? '' : at)"), wrongAt.join(', '))

  // the views draw the same words, from the same source
  const browse = read('src/components/browse/Browse.tsx'), category = read('src/components/browse/Category.tsx'), about = read('src/components/About.tsx')
  assert('front heads: ALL, the category page and ABOUT draw the words the copy has', browse.includes('<p className="board-blurb">{ALL_LINE}</p>') && browse.includes('title={ALL_TITLE}')
    && category.includes('title={categoryTitle(c)}') && category.includes('<p className="board-blurb">{c.blurb}</p>') && category.includes('{cardCount(s.rows.length)}')
    && about.includes('<p className="about-lede">{aboutLede(make)}</p>') && about.includes('title={ABOUT_TITLE}') && about.includes('ABOUT_JUMP.map('))
  assert('front heads: the card counts in the copy are the pages\' (each card on one board)', ROWS.length === boardIds.reduce((n, id) => n + boardRows(id).length, 0))
  assert('front heads: the copy\'s arrow is NextIcon', ARROW === renderToStaticMarkup(NextIcon()))
  // a line that comes with its own later chunk pushes the first board's cards down (CLS 0.028)
  assert('front heads: a category page draws its boards\' lines in its first commit (no useBlurbs)', /import \{ boardBlurbs \} from '\.\.\/\.\.\/widgets\/blurbs'/.test(category) && category.includes('<p className="category-blurb">{boardBlurbs[') && !category.includes('useBlurbs'))
  // ABOUT's credit came from a later chunk and pushed the key tables down on a desktop (CLS 0.024, #804)
  assert('front heads: ABOUT draws its whole text in its first commit (no useBlurbs)', /import \{ conceptCredit \} from '\.\.\/widgets\/blurbs'/.test(about) && about.includes('\n        <ConceptCredit credit={conceptCredit} full />') && !about.includes('useBlurbs'))
  // ALL says how many cards once: the count over the grid, which follows the filters (#804)
  assert('front heads: ALL gives its card count once, over the grid', !/\d/.test(ALL_LINE) && browse.split('className="browse-count"').length === 2 && !/ROWS\.length/.test(browse.replace(/<p className="browse-count".*/, '')))
  // a name in a card's row is as wide as its word: an icon's 44 px touch width left a gap after HOME (#804)
  assert('front heads: a card row\'s name is as wide as its word and its board starts at the left, so the gap between is the same on every row', rules(read('src/components/CardRow.css'), '.dot-card-row-meta a').has('justify-content:flex-start') && rules(read('src/components/CardRow.css'), '.dot-card-row a.dot-card-row-name').has('min-width:var(--tap-min)') && !rules(media(read('src/components/CardRow.css'), '(hover:none), (pointer:coarse)'), '.dot-card-row a.dot-card-row-name').has('min-width:var(--tap)'))
  const hold = [[browse, 'Browse'], [category, 'Category'], [about, 'About']].filter(([src, name]) => !new RegExp(`export function ${name}\\(props: [^\\n]*\\n  return useHeadHold\\(\\) \\?`).test(src)).map(([, n]) => n)
  const intro = read('src/components/BoardIntro.tsx'), holder = read('src/components/headHold.ts')
  assert('front heads: each view waits for the copy\'s first paint, then takes it out', !hold.length && /introReady: Promise<void> = headPainted\(\)/.test(intro) && read('src/components/boardParts.ts').includes('m.introReady.then(') && /if \(!held\) dropHead\(\)/.test(holder), hold.join(', '))
  // a board mounted before its parts are in suspends a second time, and React holds it 300 ms past that fallback (#785: LCP 748 to 1044 ms on a slow CPU)
  const boardView = read('src/components/BoardView.tsx'), boardPage = read('src/components/Board.tsx')
  assert('front heads: a cold board page mounts its board once every part is in, and parts that are in never suspend', /^  use\(startBoard\(first\)\)/m.test(boardView) && /loaded\.set\(entry\.id, p = marked\(q\)\)/.test(read('src/widgets/manifest.ts'))
    && !/\blazy\(/.test(boardPage) && /const LiveBand = warmComponent\(/.test(app))

  // the rules the copies mirror
  const css = flat(BOARD_HEAD_CSS.replaceAll('var(--rail-sans)', 'var(--sans)'))
  const of = { browse: read('src/components/browse/Browse.css'), cat: read('src/components/browse/Category.css'), views: read('src/site/app/views.css'), about: read('src/components/About.css'), explore: read('src/site/app/explore.css'), grid: read('src/components/Board.css'), row: read('src/components/CardRow.css'), phone: read('src/site/mobile/phone.css') }
  const base = (src: string) => flat(src).split('@media')[0]
  const diff = (name: string, a: Set<string>, b: Set<string>, skip: readonly string[] = []) => {
    const ignore = new Set(skip), x = [...a].filter(d => !b.has(d) && !ignore.has(d)), y = [...b].filter(d => !a.has(d) && !ignore.has(d))
    return !a.size || x.length || y.length ? [`${name}: page ${x.join(' ') || '-'} / copy ${y.join(' ') || '-'}`] : []
  }
  const drift = [
    ...diff('.browse .board-blurb', rules(of.browse, '.browse .board-blurb'), rules(css, `.${H}-blurb`), ['min-height:1.5em', 'display:none']),
    ...diff('.category-head', rules(of.cat, '.category-head'), rules(css, `.${H}-head`)),
    ...diff('.category-blurb', rules(of.cat, '.category-blurb'), rules(css, `.${H}-line`)),
    ...diff('.category-sub:first-of-type', rules(base(of.cat), '.category-sub:first-of-type'), rules(css.split('@media (max-width:359px)')[0], `.${H}-first`)),
    ...diff('.about-jump', rules(of.about, '.about-jump'), rules(css, `.${H}-jump`)), ...diff('.about-jump a', rules(base(of.about), '.about-jump a'), rules(css.split('@media (max-width:760px) and')[0], `.${H}-jump span`)),
    ...diff('.about-lede', rules(of.about, '.about-lede'), rules(css, `.${H}-lede`)),
  ]
  assert('front heads: the copies mirror the pages\' rules (Browse.css, Category.css, About.css)', !drift.length, drift.join('; '))
  const has = (where: string, got: Set<string>, ...ds: string[]) => ds.filter(d => !got.has(d.replace(/\s+/g, ''))).map(d => `${where} ${d}`)
  const OVERHANG = 'margin-block:calc((var(--tap-min) - var(--tap)) / 2)'
  const coarse = '(pointer:coarse)', narrow = '(max-width:359px)', touchRow = '(hover:none), (pointer:coarse)'
  const lean = [
    ...has('.browse', rules(of.browse, '.browse'), 'margin-top: var(--gap-group)'), ...has('.about-view', rules(of.views, '.about-view'), 'padding-top: var(--gap-action)'),
    ...has('.category-head a', rules(of.cat, '.category-head a'), 'min-height: var(--tap-min)', 'font-weight: 600', 'color: var(--value)'), ...has('touch .category-head a', rules(media(of.cat, coarse), '.category-head a'), 'min-height:var(--tap)', OVERHANG),
    ...has('touch copy link', rules(media(css, '(max-width:760px) and (pointer:coarse)'), `.${H}-link`), OVERHANG),
    ...has('touch .about-jump a', rules(media(of.about, coarse), '.about-jump a'), 'min-height:var(--tap)'),
    ...has('narrow .browse title and line', rules(media(of.browse, narrow), '.browse > .board-title, .browse > .board-blurb'), 'display:none'),
    ...has('narrow first board', rules(media(of.cat, narrow), '.category > .category-sub:first-of-type'), 'margin-top:0'),
    // the one card and its row, then the intro
    ...has('.board-grid', rules(of.grid, '.board-grid'), 'margin-top: var(--gap-group)'), ...has('.board-grid > .dot-slot', rules(of.grid, '.board-grid > .dot-slot'), 'max-width: var(--card-max)', 'justify-self: center'),
    ...has('.dot-card-row', rules(of.row, '.dot-card-row'), 'height: 16px', 'margin-top: var(--space-1)'), ...has('touch .dot-card-row', rules(media(of.row, touchRow), '.dot-card-row'), 'height:28px', 'margin-top:0'),
    ...has('.board-intro', rules(of.explore, '.board-intro'), 'margin-top: var(--gap-action)', 'max-width: var(--measure)', 'font: 400 var(--fs-copy-14)/var(--lh-body) var(--sans)', 'color: var(--label)', 'text-wrap: pretty'),
    ...has('copy card', rules(css, `.${H}-card`), 'max-width: var(--card-max)', 'margin: var(--gap-group) auto 0', 'aspect-ratio: 1'), ...has('copy row', rules(css, `.${H}-row`), 'height: 16px', 'margin-top: var(--space-1)'),
    ...has('copy intro', rules(css, `.${H}-intro-text`), 'margin: var(--gap-action) 0 0', 'font: 400 var(--fs-copy-14)/var(--lh-body) var(--sans)', 'max-width: var(--measure)'),
    ...has('copy about', rules(css, `.${H}-about`), 'padding-top: calc(var(--app-top) + var(--gap-action))'), ...has('copy ALL picker', rules(css, `.${H}-picker--one`), 'height: var(--tap)'),
  ]
  assert('front heads: the boxes round the copied words (picker, card, row, steps, touch and narrow sizes) are the pages\'', !lean.length, lean.join('; '))
  const seo = read('scripts/site/seo.ts')
  assert('front heads: seo.ts puts the copy after the root of /, the category pages and /about/', /fill\('index\.html', 'root', [^\n]*home\.head\], home\.body\)/.test(seo) && /fill\(join\(c\.id, 'index\.html'\), 'root', [^\n]*head\.head\], head\.body\)/.test(seo) && /fill\(join\('about', 'index\.html'\), 'root', [^\n]*about\.head\], about\.body\)/.test(seo))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  frontHeadChecks(assert)
  done('front head checks passed')
}
