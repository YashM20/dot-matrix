/**
 * BROWSE's data (#182): one row per widget from the generated catalog (`[slug, uid, board]`) and names
 * (`src/widgets/names.ts`: name and tags). No board chunk is needed to list, filter or search;
 * a card's chunk loads only when its slot comes near the screen. The filters live in the URL query
 * (`?in=<board>&tag=<tag>&q=<words>`, `BROWSE_PARAMS`), and the query is hostile input: a board must be a real
 * id (aliases resolve), a tag must be one the cards carry, the words are stripped of control characters and capped.
 * A card's NEW or UPDATED tag (#498, src/widgets/fresh.ts) joins its tags, so `?tag=new` and `?tag=updated` filter by
 * it and the TAG menu lists both first. TRENDING (#690, src/site/trending.ts) is live, so it isn't in a row's tags: the
 * view passes the current list to `matches` and `tagOptions`, `?tag=trending` filters by it, and the menu lists it
 * after NEW and UPDATED while the list holds a card. Pure and DOM-free.
 */
import { catalog } from '../../widgets/catalog'
import { cardNames } from '../../widgets/names'
import { boardIds, boardLabel, resolveBoardId, tourBoards } from '../../widgets/manifest'
import { cardTag } from '../../widgets/fresh'
import { categories, type Category } from '../../widgets/categories'

export interface Row { slug: string; board: string; name: string; tags: readonly string[] }
/** `''` means any. */
export interface Filters { board: string; tag: string; q: string }

/** Longest search kept from the URL or the box. */
export const MAX_QUERY = 60
/** A tag shows in the TAG menu when at least this many cards carry it (rarer ones are still found by search). */
const TAG_MIN = 3

/** The tag filters for NEW and UPDATED cards: first in the TAG menu, listed while any card carries them. */
const FRESH: readonly string[] = ['new', 'updated']
/** The live tag filter (#690): every card on the trending list, whatever tag it shows. */
export const TRENDING = 'trending'
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')

/** One row per card, its NEW or UPDATED tag taken at release floor `since` (the build's by default; the checks pass others). */
export const rowsAt = (since?: string): Row[] => catalog.map(([slug, , board]) => {
  const [name, tagText] = cardNames[slug] ?? [slug, ''], fresh = cardTag(slug, since)
  const tags = [...tagText.split(/\s+/).filter(Boolean), ...(fresh ? [fresh] : [])]
  return { slug, board, name, tags }
})
/** A row's lowercase search text (name, slug words, tags, board), made on its first search: folding every name as ALL's
 * chunk loads held up the grid's first render on a phone (#650). */
const hays = new WeakMap<Row, string>()
const hayOf = (r: Row) => {
  let h = hays.get(r)
  if (h === undefined) hays.set(r, (h = fold(`${r.name} ${r.slug.replace(/-/g, ' ')} ${r.tags.join(' ')} ${r.board} ${boardLabel(r.board)}`)))
  return h
}
export const ROWS: readonly Row[] = rowsAt()

/** ALL's title and line, and a category page's title (#724): what the views draw, and what the built pages' static head
 * (scripts/site/board-head-html.ts, #780) paints before them. The line gives no number: the count over the grid does, and
 * follows the filters (#804). */
export const ALL_TITLE = 'ALL CARDS', ALL_LINE = 'Every card from every board, in one grid.'
export const boardRows = (board: string): readonly Row[] => ROWS.filter(r => r.board === board)
export const categoryTitle = (c: Category) => `${c.label}: ${c.boards.reduce((n, b) => n + boardRows(b).length, 0)} CARDS ON ${c.boards.length} BOARDS`
/** The category after `id`, wrapping: NEXT CATEGORY at the end of a category's page, and its static block's (#804). */
export const nextCategory = (id: string): Category => categories[(categories.findIndex(c => c.id === id) + 1) % categories.length]
/** "13 CARDS", beside a board's heading on its category's page. */
export const cardCount = (n: number) => `${n} ${n === 1 ? 'CARD' : 'CARDS'}`

/**
 * ALL's opening order (#315): a first row of still, light cards (`STILL_LEAD`), then the quality-bar cards (LEVEL 03,
 * AFTERLIGHT), then the tour boards (`tourBoards`, the old START HERE tab) in order, then the components board, then every other card in catalog
 * (board) order. Stable: ties keep catalog order.
 *
 * The first row holds still and costs little to draw (each a few thousand dots at most, none `animated`), so the first
 * screen settles fast on a phone: LEVEL 03 alone is 20,000 dots, and leading with it tripled the phone's Total Blocking
 * Time (832 → 2,634 ms). Four, so LEVEL 03 and AFTERLIGHT open the second row at three and four columns, and on a
 * phone they sit past the window ALL mounts at load (`useWindow`), drawn only once they scroll near.
 * `scripts/verify/cards.ts` checks the first row stays still and light.
 */
export const STILL_LEAD: readonly string[] = ['fitness-rings', 'codex-usage', 'home-clock', 'music']
export const FEATURED: readonly string[] = [...STILL_LEAD, 'level-03', 'afterlight']
export const LEAD_BOARDS: readonly string[] = [...tourBoards, 'components']
const rank = (r: Row) => { const f = FEATURED.indexOf(r.slug), b = LEAD_BOARDS.indexOf(r.board); return f >= 0 ? f : b >= 0 ? FEATURED.length + b : FEATURED.length + LEAD_BOARDS.length }
export const ORDERED: readonly Row[] = ROWS.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([r]) => r)

const countTags = (rows: readonly Row[]) => {
  const n = new Map<string, number>()
  for (const r of rows) for (const t of r.tags) n.set(t, (n.get(t) ?? 0) + 1)
  return n
}
const tagCount = countTags(ROWS)
/**
 * The TAG menu for `rows`: NEW and UPDATED first while any card carries them (UPDATED leaves the menu while no card in
 * the window is UPDATED and comes back with the next rework, #524), then common tags A to Z, with their counts.
 */
export function tagMenu(rows: readonly Row[]): (readonly [tag: string, count: number])[] {
  const n = rows === ROWS ? tagCount : countTags(rows)
  return [
    ...FRESH.filter(t => n.has(t)).map(t => [t, n.get(t)!] as const),
    ...[...n].filter(([t, k]) => k >= TAG_MIN && !FRESH.includes(t)).sort(([a], [b]) => a.localeCompare(b)),
  ]
}
export const TAG_OPTIONS: readonly (readonly [tag: string, count: number])[] = tagMenu(ROWS)
/** The TAG menu with TRENDING after NEW and UPDATED while `trending` (the live list) holds a card. */
export function tagOptions(trending: readonly string[], options = TAG_OPTIONS): readonly (readonly [tag: string, count: number])[] {
  if (!trending.length) return options
  const at = options.findIndex(([t]) => !FRESH.includes(t))
  const i = at < 0 ? options.length : at
  return [...options.slice(0, i), [TRENDING, trending.length] as const, ...options.slice(i)]
}
export const tagCountOf = (t: string) => tagCount.get(t) ?? 0
/** How the TAG menu names a tag: NEW, UPDATED and TRENDING as the cards show them, the rest as they are. */
export const tagLabel = (t: string) => (FRESH.includes(t) || t === TRENDING ? t.toUpperCase() : t)

/** Search text as typed: control characters become spaces, runs of space collapse, capped at `MAX_QUERY`. */
export const cleanQuery = (s: string) => [...s].map(c => { const n = c.charCodeAt(0); return n < 32 || (n >= 127 && n < 160) ? ' ' : c }).join('').replace(/\s+/g, ' ').trimStart().slice(0, MAX_QUERY)

/** The filters a query string names; anything unknown or malformed is dropped. */
export function readFilters(search: string): Filters {
  let p: URLSearchParams
  try { p = new URLSearchParams(search) } catch { return { board: '', tag: '', q: '' } }
  const board = resolveBoardId((p.get('in') ?? '').trim().toLowerCase()), tag = (p.get('tag') ?? '').trim().toLowerCase()
  return { board: boardIds.includes(board) ? board : '', tag: tagCount.has(tag) || tag === TRENDING ? tag : '', q: cleanQuery(p.get('q') ?? '').trim() }
}

/** `search` with the filters written in (empty ones removed) and every other param kept: `?…`, or '' when none is left. */
export function writeFilters(f: Filters, search: string): string {
  const p = new URLSearchParams(search)
  for (const [k, v] of [['in', f.board], ['tag', f.tag], ['q', f.q.trim()]] as const) if (v) p.set(k, v); else p.delete(k)
  const s = p.toString()
  return s ? `?${s}` : ''
}

/** True when the row passes every filter; every search word must appear somewhere in its search text. `trending`: the
 * live list, for `?tag=trending`. */
export function matches(r: Row, f: Filters, trending: readonly string[] = []): boolean {
  if (f.board && r.board !== f.board) return false
  if (f.tag && !(f.tag === TRENDING ? trending.includes(r.slug) : r.tags.includes(f.tag))) return false
  return fold(f.q).split(' ').every(w => !w || hayOf(r).includes(w))
}
