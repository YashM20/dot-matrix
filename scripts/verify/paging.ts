/**
 * ALL's paging (#691, src/components/browse/paging.ts):
 *  - a page is whole rows at every column count, 24 cards at the default three columns, 12 at least on a phone;
 *  - pages slice the filtered cards in order and stop at the last one, and SHOW MORE's count says how many show;
 *  - the same filters keep the pages open, a new tag or search starts at page one;
 *  - a page count read back from history is a whole number in range, anything else is page one.
 * Back restoring the page count from ALL's entry is checked with the history fake browser (scripts/verify/history.ts),
 * and in a real browser by the ALL probe (scripts/site/browse-browser.ts) and nav's `back-all`.
 * On its own: `pnpm exec tsx scripts/verify/paging.ts`.
 */
import { checker, type Assert } from '../lib/check'

export async function pagingChecks(assert: Assert) {
  const { PAGE_MIN, pageSize, shownCount, readPages, pageKey, pagingFor, moreLabel } = await import('../../src/components/browse/paging')
  const { ORDERED, matches } = await import('../../src/components/browse/data')

  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 12].map(c => [c, pageSize(c)] as const)
  assert('paging: a page is whole rows at every column count', sizes.every(([c, n]) => n % c === 0 && n >= PAGE_MIN), JSON.stringify(sizes))
  assert('paging: 24 cards at the default three columns, 12 on a one-column phone', pageSize(3) === 24 && pageSize(1) === PAGE_MIN, `${pageSize(3)}, ${pageSize(1)}`)
  assert('paging: a column count that is not a whole number reads as whole', pageSize(0) === pageSize(1) && pageSize(Number.NaN) === pageSize(1) && pageSize(3.6) === pageSize(3))

  // ALL, unfiltered: page one, two, then every card, and never past the last
  const all = ORDERED.length, at3 = pageSize(3)
  assert('paging: page one shows one page of cards', shownCount(1, all, 3) === at3, `${shownCount(1, all, 3)}`)
  assert('paging: SHOW MORE adds one page', shownCount(2, all, 3) - shownCount(1, all, 3) === at3)
  const last = Math.ceil(all / at3)
  assert('paging: the last page stops at the last card', shownCount(last, all, 3) === all && shownCount(last + 5, all, 3) === all, `${shownCount(last, all, 3)} of ${all}`)
  assert('paging: page zero still shows one page', shownCount(0, all, 3) === at3)
  const page = ORDERED.slice(0, shownCount(1, all, 3))
  assert('paging: the first page is the curated order\'s start', page.every((r, i) => r === ORDERED[i]) && page.length === at3)
  assert('paging: SHOW MORE says how many of how many', moreLabel(shownCount(1, all, 3), all) === `24 OF ${all}`, moreLabel(shownCount(1, all, 3), all))

  // a filter that matches fewer cards than a page: everything shows, so no SHOW MORE
  const few = ORDERED.filter(r => matches(r, { board: '', tag: '', q: 'zzzz-no-card' })).length
  assert('paging: an empty result shows nothing', shownCount(1, few, 3) === 0)
  const small = Math.max(1, at3 - 5)
  assert('paging: fewer matches than a page show them all', shownCount(1, small, 3) === small)

  // filters: the same filters keep the pages, a new tag or search starts again at page one, the board is not ALL's
  const f = { board: '', tag: 'clock', q: '' }
  const open = { key: pageKey(f), pages: 3 }
  assert('paging: the same filters keep the pages open', pagingFor(open, pageKey({ ...f })) === open)
  assert('paging: a new tag starts at page one', pagingFor(open, pageKey({ ...f, tag: 'game' })).pages === 1)
  assert('paging: a new search starts at page one', pagingFor(open, pageKey({ ...f, q: 'ring' })).pages === 1)
  assert('paging: clearing the filters starts at page one', pagingFor(open, pageKey({ board: '', tag: '', q: '' })).pages === 1)
  assert('paging: the board filter (the picker\'s) does not page ALL', pageKey({ ...f, board: 'lock' }) === pageKey(f))

  // a page count from a history entry is hostile input
  const read = [3, 1, 0, -2, 2.5, '4', null, undefined, Number.NaN, Infinity, 1e9].map(v => readPages(v))
  assert('paging: a page count from history is a whole number from 1, capped', read.join() === '3,1,1,1,1,1,1,1,1,1,100', read.join())
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/paging.ts')) {
  const { assert, done } = checker('paging')
  await pagingChecks(assert)
  done('paging: all checks passed')
}
