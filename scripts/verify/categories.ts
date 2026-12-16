/**
 * The categories (#724, src/widgets/categories.ts): the one list the picker, the category pages and the SEO pages read.
 *  - every board is in exactly one category, no category is empty, and no board is named twice;
 *  - each category has a label, a line, a search title of 30 to 65 characters with the site's suffix, in title case,
 *    and a description no other page has, with no shouted words;
 *  - a category id is a URL slug that clashes with nothing: not a board id or alias, not a reserved path, not a file or
 *    folder in `public/` (the Lab lives at `/lab/`), not uid-shaped; an alias points at a real category;
 *  - every old URL still opens what it did: each board path and `?board=` link, board aliases, a card page; a category
 *    path opens its page and round-trips through its canonical URL; the board a category page names is its first;
 *  - NEXT BOARD stays inside the category and walks all of it;
 *  - vercel.json rewrites every category path to its built page.
 * Built pages, the sitemap and the JSON-LD are checked after the build by scripts/site/seo-check.ts.
 * On its own: `pnpm exec tsx scripts/verify/categories.ts`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { boardAliases, boardIds, nextBoard } from '../../src/widgets/manifest'
import { categories, categoryAliases, categoryById, categoryIds, categoryOf, resolveCategoryId } from '../../src/widgets/categories'
import { deShout, pageMeta, titleCase } from '../../src/site/meta'
import { categoryMeta } from '../../src/site/place-meta'
import { boardFromPath, categoryFromPath } from '../../src/site/paths'
import { categoryText } from '../../src/widgets/categoryText'
import { isReservedSegment, isUid, SLUG_RE } from '../../src/site/routes'
import { urlForView, viewFromUrl } from '../../src/site/views'
import { catalog } from '../../src/widgets/catalog'
import { boardBlurbs } from '../../src/widgets/blurbs'

export function categoryChecks(assert: Assert) {
  const named = categories.flatMap(c => c.boards as readonly string[])
  const homes = boardIds.map(id => [id, named.filter(b => b === id).length] as const)
  assert(`categories: every one of the ${boardIds.length} boards sits in exactly one category`, homes.every(([, n]) => n === 1), homes.filter(([, n]) => n !== 1).map(([id, n]) => `${id} in ${n}`).join(', '))
  assert('categories: every category lists only real boards, and none is empty', categories.every(c => c.boards.length > 0 && c.boards.every(b => boardIds.includes(b))), categories.filter(c => !c.boards.length).map(c => c.id).join(', '))
  assert('categories: each board\'s category is the one that lists it', boardIds.every(id => (categoryOf(id).boards as readonly string[]).includes(id)))

  // the words
  const words = categories.filter(c => !c.label || c.label !== c.label.toUpperCase() || c.blurb.length < 20 || categoryText[c.id].description.length < 50 || categoryText[c.id].description.length > 160)
  assert('categories: each has a label in caps, a line, and a description of 50 to 160 characters', !words.length, words.map(c => c.id).join(', '))
  const titles = categories.map(c => categoryMeta(c.id).title), badTitle = titles.filter(t => t.length < 30 || t.length > 65 || titleCase(t) !== t)
  assert('categories: each search title is 30 to 65 characters, in title case', !badTitle.length, badTitle.join('; '))
  const others = new Set([pageMeta().title, ...boardIds.map(id => pageMeta(id, boardBlurbs).title)]), otherDesc = new Set([pageMeta().description, ...boardIds.map(id => pageMeta(id, boardBlurbs).description)])
  assert('categories: no title or description is another page\'s, or another category\'s', new Set(titles).size === titles.length && titles.every(t => !others.has(t))
    && new Set(categories.map(c => categoryText[c.id].description)).size === categories.length && categories.every(c => !otherDesc.has(categoryText[c.id].description)))
  const shouted = categories.filter(c => deShout(categoryText[c.id].description) !== categoryText[c.id].description)
  assert('categories: no description has shouted words (acronyms aside)', !shouted.length, shouted.map(c => categoryText[c.id].description).join('; '))

  // the ids: URL slugs that clash with nothing
  const publicNames = (id: string) => existsSync(`public/${id}`) || existsSync(`public/${id}.html`) || existsSync(`${id}.html`)
  const clash = [...categoryIds, ...Object.keys(categoryAliases)].filter(id => !SLUG_RE.test(id) || isUid(id) || boardIds.includes(id) || id in boardAliases || isReservedSegment(id) || publicNames(id))
  assert('categories: every id and alias is a slug that is no board, board alias, reserved path, page or uid (/live/ is a board, /lab/ the Lab)', !clash.length, clash.join(', '))
  assert('categories: ids are unique and every alias names a real category', new Set(categoryIds).size === categoryIds.length && Object.values(categoryAliases).every(to => categoryIds.includes(to)))
  assert('categories: an old id resolves through the aliases, and a current one stays itself', categoryIds.every(id => resolveCategoryId(id) === id && categoryById(id)?.id === id) && !categoryById('nope'))

  // every old URL still opens what it did, and a category path opens its page
  const at = (url: string) => { const u = new URL(url, 'https://x'); return viewFromUrl(u.search, u.pathname) }
  const boardsBad = boardIds.filter(id => { const a = at(`/${id}/`), b = at(`/?board=${id}`); return a.all || a.category || a.board !== id || b.all || b.category || b.board !== id || boardFromPath(`/${id}/`) !== id })
  assert('categories: every board path and ?board= link still opens its board, never a category', !boardsBad.length, boardsBad.join(', '))
  const aliasBad = Object.entries(boardAliases).filter(([a, to]) => at(`/${a}/`).board !== to || at(`/${a}/`).category)
  assert('categories: board aliases (/glyph/, /materials/) still open their board', !aliasBad.length, aliasBad.map(([a]) => a).join(', '))
  const card = catalog[0][0]
  assert('categories: a card page still opens as a card', at(`/widget/${card}/`).widget?.key === card && !at(`/widget/${card}/`).category)
  const catBad = categoryIds.filter(id => {
    const v = at(`/${id}/`), c = categoryById(id)!
    const back = urlForView(v, '?skin=crt', `/${id}/`)
    return v.view !== 'EXPLORE' || v.all || v.category !== id || v.board !== c.boards[0] || categoryFromPath(`/${id}`) !== id || back !== `/${id}/?skin=crt` || at(`/${id}/?tag=x`).category !== id
  })
  assert('categories: each category path opens its page (its first board behind it) and round-trips through its canonical URL', !catBad.length, catBad.join(', '))
  assert('categories: a category path is never read as a board, and a board path never as a category', categoryIds.every(id => boardFromPath(`/${id}/`) === undefined) && boardIds.every(id => categoryFromPath(`/${id}/`) === undefined))
  assert('categories: a deeper path under a category is not the category (/ui-kit/x falls to ALL)', at(`/${categoryIds[0]}/x`).category === undefined)
  assert('categories: urlForView drops a board\'s own params on a category page (?day, ?word)', urlForView({ view: 'EXPLORE', mode: 'TUNE', board: 'pond', all: false, category: categoryOf('pond').id }, '?day=3&word=x', '/pond/') === `/${categoryOf('pond').id}/`)

  // NEXT BOARD: inside the category, walking all of it
  const walkBad = categories.filter(c => {
    const seen = new Set<string>()
    let b: string = c.boards[0]
    for (let i = 0; i < c.boards.length; i++) { seen.add(b); b = nextBoard(b) }
    return b !== c.boards[0] || seen.size !== c.boards.length || [...seen].some(x => categoryOf(x).id !== c.id)
  })
  assert('categories: NEXT BOARD walks every board of a category and comes back to the first', !walkBad.length, walkBad.map(c => c.id).join(', '))

  // vercel.json: `/ui-kit` (no slash) reaches the built page; seo-check plays it against a real build
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
  const rule = vercel.rewrites.find(r => r.source.startsWith('/:category('))
  assert('categories: vercel.json rewrites every category path to its built page', rule?.source === `/:category(${categoryIds.join('|')})` && rule.destination === '/:category/index.html', rule?.source)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  categoryChecks(assert)
  done('category checks passed')
}
