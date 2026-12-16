/**
 * Dead-end checks for `pnpm verify` (#540 part 2): each fix in the "dead ends" PR keeps its own check here.
 *  - the post tables (`src/blog/post-cards.ts`) match the posts: `SHOWN` lists each post's card notes, `NAMES` each
 *    card's name as its page says it (with its board where another card shares it), and the essay parts exist;
 *  - every card page has a Read line, in the app and the static block, and a card a post shows reads that post;
 *  - a live card in a post links its card page by name, in the app and the static HTML, never "Open the card";
 *  - a one-card board's card page links the next board and steps to no card; its stepper is gone;
 *  - the card page's MATRIX crumb goes home (ALL), never to a board;
 *  - related boards never name each other and every board is someone's pick; the board page's static block names the
 *    next board as `NextBoard` does;
 *  - posts with boards list them, the blog index links boards and ABOUT links every category (#724).
 * On its own: `node_modules/.bin/tsx scripts/verify/dead-ends.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parse } from '../../src/blog/markdown'
import { ALL_POSTS, ESSAY_SLUG, POSTS, postForBoard, postPath } from '../../src/blog/posts'
import { blogBoards, cardPath, ESSAY_PART, openCardText, readFor, SHOWN, shownName } from '../../src/blog/post-cards'
import { ESSAY_SECTIONS } from '../../src/essay/text'
import { cardNames } from '../../src/widgets/names'
import { catalog } from '../../src/widgets/catalog'
import { boards } from '../../src/widgets'
import { boardIds, boardLabel, nextBoard } from '../../src/widgets/manifest'
import { categoryIds } from '../../src/widgets/categories'
import { boardIntros } from '../../src/widgets/intros'
import { titleCase } from '../../src/site/meta'
import { widgetTitle } from '../../src/site/widget-meta'
import { widgetPath } from '../../src/site/routes'
import { CardLinks } from '../../src/components/widget/CardLinks'
import { NextBoard } from '../../src/components/BoardPicker'
import { NextCategory } from '../../src/components/browse/NextCategory'
import { nextCategory } from '../../src/components/browse/data'
import { AboutBoards } from '../../src/components/AboutBoards'
import { aboutBody, blogIndexBody, boardBody, categoryBody, postBody, widgetBody, type WidgetRow } from '../site/seo-html'
import { widgetIndex } from '../widgets/meta'
import { checker, type Assert } from '../lib/check'

// tsx builds src/*.tsx here with the classic JSX runtime (the root tsconfig.json sets no `jsx`), which calls a global React
Object.assign(globalThis, { React })

type El = { type?: unknown; props?: { href?: string; onClick?: (e: unknown) => void; children?: unknown } }
/** Every element in a rendered tree (function components are not called: CardLinks returns plain elements). */
function* elements(node: unknown): Generator<El> {
  if (Array.isArray(node)) { for (const n of node) yield* elements(n); return }
  if (!node || typeof node !== 'object') return
  const el = node as El
  yield el
  yield* elements(el.props?.children)
}

export function deadEndChecks(assert: Assert) {
  // ── the post tables against the posts ──
  const notes = new Map(readdirSync('docs/blog').filter(f => f.endsWith('.md') && f !== 'README.md').map(f => {
    const ids = parse(readFileSync(`docs/blog/${f}`, 'utf8')).flatMap(b => (b.t === 'visual' && b.kind === 'card' ? [b.what] : []))
    return [f.slice(0, -3), [...new Set(ids)]] as const
  }).filter(([, ids]) => ids.length))
  const shownOff = [...new Set([...notes.keys(), ...Object.keys(SHOWN)])].filter(s => (notes.get(s) ?? []).join() !== (SHOWN[s] ?? []).join())
  assert('dead ends: SHOWN (src/blog/post-cards.ts) lists each markdown post\'s card notes in order', !shownOff.length, shownOff.map(s => `${s}: post ${notes.get(s)?.join(' ')}; table ${SHOWN[s]?.join(' ')}`).join('; '))
  const board = (id: string) => catalog.find(c => c[0] === id)?.[2] ?? ''
  const title = (id: string) => titleCase(widgetTitle(cardNames[id]?.[0] ?? id))
  const badName = [...new Set([...notes.values()].flat())].flatMap(id => {
    const twin = Object.keys(cardNames).some(o => o !== id && title(o) === title(id))
    const want = twin ? `${title(id)} (${titleCase(boardLabel(board(id)))})` : title(id)
    return shownName(id) === want ? [] : [`${id}: "${shownName(id)}", want "${want}"`]
  })
  assert('dead ends: each card a post shows has its card page name in NAMES, with its board where another card shares the name', !badName.length, badName.join('; '))
  const parts = Object.entries(ESSAY_PART).filter(([, [id, toc]]) => ESSAY_SECTIONS.find(s => s.id === id)?.toc !== toc).map(([b, [id]]) => `${b} → ${id}`)
  const noPart = boardIds.filter(id => !postForBoard(id, ALL_POSTS.filter(p => !p.flag)) && !ESSAY_PART[id])
  assert('dead ends: every board no post explains has an essay part, and each part is a real essay section under its contents name', !parts.length && !noPart.length, [...parts, ...noPart.map(b => `${b}: no part`)].join(', '))

  // ── the Read line, every card, app and static block ──
  const index = widgetIndex(), items = new Map(boards.map(b => [b.id, b.items.filter((p, i) => b.items.findIndex(q => q.id === p.id) === i)]))
  const noRead: string[] = [], wrongPost: string[] = []
  for (const w of index) {
    const read = readFor(w.slug, w.board)
    const page = renderToStaticMarkup(React.createElement(CardLinks, { slug: w.slug, board: w.board, name: w.name, items: items.get(w.board) ?? [], onOpen: () => {}, onBoard: () => {} }))
    if (!read || !page.includes(`<dt>Read</dt><dd><a class="wp-link" href="${read.href}">`) || !widgetBody(w, index).includes(`<li>Read: <a href="${read.href}">`)) noRead.push(w.slug)
    const shows = POSTS.filter(p => SHOWN[p.slug]?.includes(w.slug))
    if (shows.length && !shows.some(p => read?.href === postPath(p.slug))) wrongPost.push(`${w.slug} reads ${read?.href}`)
  }
  assert(`dead ends: all ${index.length} card pages have a Read line, the same in the app and the static block`, index.length > 100 && !noRead.length, noRead.slice(0, 6).join(', '))
  assert('dead ends: a card a post shows reads that post', !wrongPost.length, wrongPost.slice(0, 4).join('; '))
  const plain = index.find(w => w.board === 'pond' && !Object.values(SHOWN).flat().includes(w.slug))
  const essayRead = readFor('tree-timelines', 'tree'), boardRead = plain && readFor(plain.slug, 'pond'), koi = readFor('pond-koi', 'pond')
  assert('dead ends: the Read line falls back from the post that shows the card to its board\'s post to the essay\'s part',
    koi?.href === postPath('behind-the-boards') && boardRead?.via === 'board' && boardRead.href === postPath('behind-the-boards') && essayRead?.href === `${postPath(ESSAY_SLUG)}#pipeline`, JSON.stringify([koi, boardRead, essayRead]))

  // ── a live card in a post links its card page by name ──
  const rows = new Set(index.map(w => w.slug)), unnamed: string[] = []
  for (const p of POSTS.filter(x => x.kind === 'md' && notes.has(x.slug))) {
    const html = postBody(p, readFileSync(`docs/blog/${p.slug}.md`, 'utf8'), rows)
    if (html.includes('Open the card')) unnamed.push(`${p.slug}: "Open the card"`)
    for (const id of notes.get(p.slug) ?? []) if (!html.includes(`<a href="/widget/${id}/">${openCardText(id)}</a>`)) unnamed.push(`${p.slug}: no named link to ${id}`)
  }
  const doc = readFileSync('src/blog/Doc.tsx', 'utf8')
  const offPath = catalog.map(([slug]) => slug).filter(s => cardPath(s) !== widgetPath(s))
  assert('dead ends: a post links a card by the same path as the site (cardPath = widgetPath)', !offPath.length, offPath.slice(0, 4).join(', '))
  assert('dead ends: every live card in a post links its card page by name, in the static HTML and in the app (Doc.tsx)',
    !unnamed.length && /caption=\{<>\{sentence\(b\.notice\)\} <a href=\{cardPath\(b\.what\)\}>\{openCardText\(b\.what\)\}<\/a><\/>\}/.test(doc), unnamed.slice(0, 4).join('; ') || (/openCardText/.test(doc) ? '' : 'Doc.tsx caption has no card link'))

  // ── one-card boards: the next board, no step to itself, no stepper ──
  const solo = [...items].filter(([, cs]) => cs.length === 1)
  const soloBad = solo.flatMap(([b, [card]]) => {
    const page = renderToStaticMarkup(React.createElement(CardLinks, { slug: card.id, board: b, name: card.name, items: [card], onOpen: () => {}, onBoard: () => {} }))
    const w = index.find(x => x.slug === card.id) as WidgetRow | undefined, block = w ? widgetBody(w, index) : ''
    const want = `href="/${nextBoard(b)}/"`
    return page.includes('<dt>Next board</dt>') && page.includes(want) && !page.includes(`href="/widget/${card.id}/"`) && block.includes(`<li>Next board: <a ${want}`) && !block.includes('<li>Next:') ? [] : [b]
  })
  const wp = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8')
  assert(`dead ends: a one-card board's card page (${solo.map(([b]) => b).join(', ') || 'none today'}) links the next board, steps to no card and hides its 1/1 stepper`,
    !soloBad.length && /\{items\.length > 1 && <Pill className="wp-step">/.test(wp) && /if \(items\.length < 2 \|\|/.test(wp), soloBad.join(', '))

  // ── the MATRIX crumb goes home ──
  const calls: string[] = [], first = index[0]
  const tree = (CardLinks as (p: object) => unknown)({ slug: first.slug, board: first.board, name: first.name, items: items.get(first.board) ?? [], onOpen: () => calls.push('open'), onBoard: () => calls.push('board'), onHome: () => calls.push('home') })
  const crumb = [...elements(tree)].find(e => e.props?.href === '/')
  crumb?.props?.onClick?.({ button: 0, preventDefault() {} })
  assert('dead ends: the card page\'s MATRIX crumb links / and a click there goes home (ALL), not to a board', calls.join() === 'home', calls.join() || 'no click handler')

  // ── board to board ──
  const rel = Object.entries(boardIntros) as [string, { related: string }][]
  const loops = rel.filter(([id, r]) => boardIntros[r.related as keyof typeof boardIntros]?.related === id).map(([id, r]) => `${id}↔${r.related}`)
  const picked = new Set(rel.map(([, r]) => r.related)), orphans = boardIds.filter(id => !picked.has(id))
  assert('dead ends: no two boards name each other as related, and every board is some other board\'s related pick', !loops.length && !orphans.length, [...loops, ...orphans.map(o => `${o}: no way in`)].join(', '))
  const nextBad = boardIds.filter(id => {
    const page = renderToStaticMarkup(React.createElement(NextBoard, { board: id, onPick: () => {} }))
    return !page.includes(`href="/${nextBoard(id)}/"`) || !boardBody(id, []).includes(`Next board: <a href="/${nextBoard(id)}/">`) || nextBoard(id) === id
  })
  assert('dead ends: every board page\'s static block names the next board NextBoard links, never itself', !nextBad.length, nextBad.join(', '))

  // ── category to category ── (#804)
  const walked = new Set<string>(), catBad = categoryIds.filter(id => {
    const to = nextCategory(id), page = renderToStaticMarkup(React.createElement(NextCategory, { id, onPick: () => {} })), essay = `href="${postPath(ESSAY_SLUG)}"`
    walked.add(to.id)
    return to.id === id || !page.includes(`href="/${to.id}/"`) || !page.includes(`<b>${to.label}</b>`) || !page.includes(essay) || !categoryBody(id, []).includes(`${essay}>`) || !categoryBody(id, []).includes(`Next category: <a href="/${to.id}/">${to.label}</a>`)
  })
  assert('dead ends: every category page ends with the next category and HOW IT WORKS, in the app and the static block, and the walk visits them all (#804)',
    !catBad.length && walked.size === categoryIds.length && readFileSync('src/components/browse/Category.tsx', 'utf8').includes('</section><NextCategory id={c.id} onPick={onCategory} />'), catBad.join(', '))

  // ── posts, the blog index and ABOUT link boards ──
  const noFoot = POSTS.filter(p => p.boards?.length).filter(p => {
    const html = postBody(p, p.kind === 'md' ? readFileSync(`docs/blog/${p.slug}.md`, 'utf8') : undefined, rows)
    return !html.includes('<h2>Boards in this post</h2>') || p.boards!.some(b => !html.includes(`href="/${b}/"`))
  }).map(p => p.slug)
  assert('dead ends: every post with boards lists them under "Boards in this post" in its static block', !noFoot.length, noFoot.join(', '))
  const blogIdx = blogIndexBody(), about = aboutBody(), aboutApp = renderToStaticMarkup(React.createElement(AboutBoards))
  const missBlog = blogBoards().filter(b => !blogIdx.includes(`href="/${b}/"`)), missAbout = categoryIds.filter(c => !about.includes(`href="/${c}/"`) || !aboutApp.includes(`href="/${c}/"`))
  assert('dead ends: the blog index links every board a post explains, and ABOUT (app and static block) every category (#724)',
    blogBoards().length > 5 && !missBlog.length && categoryIds.length > 3 && !missAbout.length, [...missBlog, ...missAbout].join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  deadEndChecks(assert)
  done('dead-end checks passed')
}
