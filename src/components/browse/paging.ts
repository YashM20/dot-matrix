/**
 * ALL's paging (#691): the grid shows a page of cards, then SHOW MORE adds the next, so the footer stays a few screens
 * down instead of past every card. A page is whole rows: `PAGE_ROWS` rows at the grid's column count, `PAGE_MIN` cards
 * at least (one column on a phone). That is 24 at the default three columns, 32 at four, 12 on a phone, and the last
 * row of a page is always full. A filter change starts at page one. The page count rides in ALL's history entry
 * (src/site/history.ts `showPages`), so Back from a card opens as many pages as were open. Pure and DOM-free.
 */
import type { Filters } from './data'

/** Rows in a page, and the fewest cards a page holds. */
export const PAGE_ROWS = 8, PAGE_MIN = 12
/** The most pages kept from a history entry: enough for every card at one column, and a cap on hostile state. */
const MAX_PAGES = 100

/** Cards in one page at `cols` columns: whole rows. */
export const pageSize = (cols: number) => { const c = Math.max(1, Math.floor(cols) || 1); return Math.ceil(Math.max(PAGE_MIN, c * PAGE_ROWS) / c) * c }
/** How many of `total` cards `pages` pages show at `cols` columns. */
export const shownCount = (pages: number, total: number, cols: number) => Math.min(total, Math.max(1, pages) * pageSize(cols))
/** A page count read back from a history entry: a whole number from 1 to `MAX_PAGES`, else 1. */
export const readPages = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? Math.min(v, MAX_PAGES) : 1)

/** The filters that page ALL: the board filter is the picker's, so only the tag and the search count. */
export const pageKey = (f: Filters) => `${f.tag}\n${f.q}`
export interface Paging { key: string; pages: number }
/** The paging for filters `key`: the same pages while the filters stay, page one once they change. */
export const pagingFor = (p: Paging, key: string): Paging => (p.key === key ? p : { key, pages: 1 })
/** SHOW MORE's label: `24 OF 282`. */
export const moreLabel = (shown: number, total: number) => `${shown} OF ${total}`
