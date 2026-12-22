/**
 * ALL (#315, was BROWSE #182): every card from every board in one grid, EXPLORE's view on `/`, under the board picker
 * (whose board chips are the board filter), with a tag filter and a name search. Unfiltered, it opens in the order
 * of the day (#689, ./order.ts), read once when this chunk loads, so Back from a card and a page left open past
 * midnight keep the order they showed; a search or a tag lists in the fixed order (`ORDERED`, ./data.ts), and so does
 * a probe's page, so the probes see the same grid every day. Lazy (its own chunk with its data and styles). The
 * filters live in the URL query, so a filtered view can be shared. The grid is windowed (`./useWindow.ts`): every result has a slot (a square placeholder
 * and the card's row: OPEN →, its board, LINK, MORE), and only slots near the screen mount their card, through the
 * same `DotWidget` and `CardRow` the boards use, so the actions behave the same. The result count is announced politely.
 * The rows come in batches (#650): the first `FIRST` slots get their row at once, the rest `STEP` at a time in transitions
 * after it, so a phone's first load builds a few hundred elements per task instead of six thousand in one.
 * The grid is paged (#691, ./paging.ts): a page of whole rows, then SHOW MORE adds the next, so the footer stays a few
 * screens down. A filter change starts at page one; the page count rides in ALL's history entry, so Back from a card
 * opens as many pages as were open. SHOW MORE hands focus to the first card it added.
 * The browser skips the slots off the screen (#707, ./Browse.css): every slot stays in the DOM for Tab, find-in-page and
 * screen readers, and the grid's column count (`--browse-cols`) lets the CSS size a skipped slot exactly.
 * A card opened from here leaves ALL mounted behind its page, hidden, until it unmounts in idle time (`kept`, ./kept.ts,
 * #794): nothing in it changes meanwhile, and it names no page count (a fresh ALL may be up by then, after a quick Back).
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { BoardTitle } from '../DotName'
import { replaceUrl } from '../../site/safe-url'
import { WANT_TAG_EVENT, clearWantedTag, wantedTag } from '../../site/browse'
import { ALL_LINE, ALL_TITLE, ORDERED, ROWS, TRENDING, cleanQuery, matches, readFilters, tagCountOf, tagLabel, tagOptions, writeFilters, type Filters, type Row } from './data'
import { useTrending } from '../useCardTag'
import { useHeldTick, useWindow } from './useWindow'
import { Slot } from './Slot'
import { useRowLimit } from './useRowLimit'
import { dailyOrder } from './order'
import { dayNumber } from '../../site/daily'
import { PROBE } from '../../lib/testHooks'
import { moreLabel, pageKey, pagingFor, readPages, shownCount, type Paging } from './paging'
import { entryPages, showPages } from '../../site/history'
import { ChevronDownIcon } from '../icons'
import { useHeadHold } from '../headHold'
import './Browse.css'

export interface BrowseProps {
  /** Open a board (in place, a history entry). */
  onBoard: (id: string) => void
  /** Open a card's own page (in place, a history entry). */
  onOpen: (slug: string) => void
  /** A card page's path (`widgetPath`, src/site/routes.ts): passed in, so this chunk doesn't import the routes module
   * (sharing it would split it out of the first-load entry into a chunk of its own). */
  cardPath: (slug: string) => string
  /** Left behind a card page, hidden until it unmounts (./kept.ts): nothing here changes meanwhile. */
  kept?: boolean
}

/** Search settles this long after the last key before the grid, the URL and the count follow. */
const SEARCH_MS = 180
/** ALL's own address: `/` (or `/index.html`); a widget page shown over it keeps its own. */
const home = () => /^\/(index\.html)?$/.test(location.pathname)

/** The local day ALL deals its order for, once per page load (none on a probe's page), and that order. */
const DAY = PROBE ? undefined : dayNumber(new Date())
const OPENING: readonly Row[] = DAY === undefined ? ORDERED : dailyOrder(ROWS, DAY)

/** A tag asked for from outside ALL (the palette's "New cards", #498), if the cards carry it. */
const asked = () => { const t = wantedTag(); return t && tagCountOf(t) ? t : '' }

/** The grid's column count, as laid out: its resolved tracks. */
const colsOf = (el: HTMLElement) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1
/** A screen too narrow for two standard cards, as a media query: `innerWidth` forces a layout when the page has
 * changed since the last one (37 ms traced at 4x in a category page's commit, #794), and a media query does not. */
const NARROW = '(max-width: 519.98px)'
/** The columns to build the first page at, before the grid is laid out: a phone too narrow for two standard cards
 * shows one (two at COMPACT, `data-cards="s"`), anything wider starts at LARGE's three. A phone's first page is then
 * built once at its 12 cards, where it was built at 24, laid out and cut back in the same task (#650). A wrong guess
 * is put right before paint, as every guess was. */
const firstCols = () => (matchMedia(NARROW).matches ? (document.documentElement.dataset.cards === 's' ? 2 : 1) : 3)
/**
 * Columns ALL's grid has (`firstCols` until it is measured). Read before paint, and again when the grid or its first
 * slot resizes: CARD SIZE changes the columns without changing the grid's width.
 * The grid is read in its ResizeObserver's callback only (#794): that runs after the browser's own layout and before
 * the paint, so the read forces no layout. Read in a layout effect, it forced the page's layout inside ALL's commit
 * (31 ms traced at 4x on a phone). A count that differs renders at once (`flushSync`), before the paint, with the grid
 * unwatched for that render: the new count changes the grid's height, which would be a ResizeObserver loop.
 */
function useCols(grid: RefObject<HTMLUListElement | null>, first: string | undefined, kept: boolean) {
  const [cols, setCols] = useState(firstCols)
  const seen = useRef(cols), hidden = useRef(kept)
  useLayoutEffect(() => { seen.current = cols; hidden.current = kept })
  useLayoutEffect(() => {
    const el = grid.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const watch = () => { ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild) }
    const ro = new ResizeObserver(() => {
      // left behind a card page, the grid keeps its count (a browser without content-visibility hides it with
      // display: none, which reads as one column)
      if (hidden.current) return
      const n = colsOf(el)
      if (n === seen.current) return
      ro.disconnect()
      flushSync(() => setCols(n))
      frame = requestAnimationFrame(watch)
    })
    watch()
    return () => { ro.disconnect(); cancelAnimationFrame(frame) }
  }, [grid, first])
  return cols
}

/** ALL. On a cold phone load the page's static head paints its words first (#780), so ALL keeps `BrowseView`'s
 * placeholder until it has. */
export function Browse(props: BrowseProps) {
  return useHeadHold() ? <section className="view-loading browse-loading" aria-busy="true" /> : <AllCards {...props} />
}

function AllCards({ onBoard, onOpen, cardPath, kept = false }: BrowseProps) {
  // the board filter is the picker's board chips now: ALL filters by tag and name only
  // a tag asked for from outside wins over the address
  const [f, setF] = useState<Filters>(() => { const t = asked(); return t ? { board: '', tag: t, q: '' } : { ...readFilters(location.search), board: '' } })
  const [typed, setTyped] = useState(f.q)
  const search = useRef<HTMLInputElement>(null)
  const ids = useId(), titleId = `${ids}t`, countId = `${ids}c`
  useEffect(() => {
    clearWantedTag()
    const take = () => { const t = asked(); clearWantedTag(); if (t) { setTyped(''); setF({ board: '', tag: t, q: '' }) } }
    window.addEventListener(WANT_TAG_EVENT, take)
    return () => window.removeEventListener(WANT_TAG_EVENT, take)
  }, [])
  // the box answers each key; the grid, URL and count follow once typing pauses
  useEffect(() => {
    const t = window.setTimeout(() => setF(x => (x.q === typed.trim() ? x : { ...x, q: typed.trim() })), SEARCH_MS)
    return () => window.clearTimeout(t)
  }, [typed])
  // the address bar carries the filters (other params stay); only while the page is ALL's own
  useEffect(() => {
    if (!home()) return
    const want = location.pathname + writeFilters(f, location.search) + location.hash
    if (want !== location.pathname + location.search + location.hash) replaceUrl(want)
  }, [f])
  const any = !!(f.tag || f.q), trending = useTrending()
  const rows = useMemo(() => (any ? ORDERED.filter(r => matches(r, f, trending)) : OPENING), [any, f, trending])
  // the pages open: this entry's own on a return (Back from a card, a reload); page one again once the filters change
  const [paging, setPaging] = useState<Paging>(() => ({ key: pageKey(f), pages: readPages(entryPages()) }))
  const pg = pagingFor(paging, pageKey(f))
  if (pg !== paging) setPaging(pg) // adjust during render (no effect)
  const grid = useRef<HTMLUListElement>(null), cols = useCols(grid, rows[0]?.slug, kept)
  const shown = shownCount(pg.pages, rows.length, cols), page = rows.slice(0, shown)
  // the entry keeps the page count (src/site/history.ts); a change after the first is written at once (a reload keeps it)
  // ALL left behind a card page names no pages: they belong to ALL's own entry, which the card's push already wrote,
  // and a fresh ALL (Back before this one unmounts) names its own, which this one's unmount must not clear
  const named = useRef(false)
  useLayoutEffect(() => {
    if (kept) return
    showPages(pg.pages, named.current && pg.pages !== entryPages()); named.current = true
    return () => showPages()
  }, [pg.pages, kept])
  const { mounted, slot } = useWindow(kept)
  const tick = useHeldTick(kept), [limit, raise] = useRowLimit(shown)
  // SHOW MORE: the next page, and focus on its first card's OPEN (the row's tab stop). A key press scrolls it into view;
  // a pointer leaves the page where it is (the new card opens where the button was)
  const focusAt = useRef<{ i: number; scroll: boolean } | null>(null)
  const more = (e: MouseEvent) => {
    focusAt.current = { i: shown, scroll: e.detail === 0 }
    raise(shownCount(pg.pages + 1, rows.length, cols))
    setPaging({ key: pg.key, pages: pg.pages + 1 })
  }
  useEffect(() => {
    const at = focusAt.current
    if (!at) return
    focusAt.current = null
    grid.current?.children[at.i]?.querySelector<HTMLElement>('.dot-card-row-open')?.focus({ preventScroll: !at.scroll })
  }, [shown])
  const clear = () => { setTyped(''); setF({ board: '', tag: '', q: '' }); search.current?.focus() }
  const options = tagOptions(trending)
  const tags = f.tag && !options.some(([t]) => t === f.tag) ? [...options, [f.tag, f.tag === TRENDING ? 0 : tagCountOf(f.tag)] as const] : options

  return <section className="browse" aria-labelledby={titleId}>
    <BoardTitle title={ALL_TITLE} id={titleId} />
    <p className="board-blurb">{ALL_LINE}</p>
    {/* role="search" too: browsers before <search> (Chrome and Firefox 118, Safari 17) still get the landmark */}
    <search className="browse-tools" role="search" aria-label="Filter the cards">
      <label className="browse-field browse-field--q"><span>SEARCH</span>
        <input ref={search} className="field" type="search" value={typed} maxLength={60} placeholder="clock, ring, game…" autoComplete="off" spellCheck={false}
          aria-describedby={countId} onChange={e => setTyped(cleanQuery(e.target.value))} />
      </label>
      <label className="browse-field"><span>TAG</span>
        <select className="field" value={f.tag} onChange={e => { const tag = e.target.value; setF(x => ({ ...x, tag })) }}>
          <option value="">All tags</option>
          {tags.map(([t, n]) => <option key={t} value={t}>{tagLabel(t)} ({n})</option>)}
        </select>
      </label>
      <button type="button" className="browse-clear" onClick={clear} disabled={!any}>CLEAR</button>
      <p className="browse-count" id={countId} role="status">{rows.length === ROWS.length ? `${rows.length} cards` : `${rows.length} of ${ROWS.length} cards`}</p>
    </search>
    {rows.length
      ? <ul ref={grid} className="browse-grid" data-density="standard" data-day={any ? undefined : DAY} aria-labelledby={titleId} style={{ '--browse-cols': cols } as CSSProperties}>
        {page.map((r, i) => { const live = mounted.has(r.slug)
          return <Slot key={r.slug} row={r} order={i} live={live} full={live || i < limit} tick={live ? tick : 0} slot={slot} onBoard={onBoard} onOpen={onOpen} cardPath={cardPath} /> })}
      </ul>
      : <div className="browse-empty"><p>No card matches these filters.</p><button type="button" className="browse-clear" onClick={clear}>CLEAR THE FILTERS</button></div>}
    {shown < rows.length && <div className="browse-more"><div className="pill">
      {/* the visible words are the name (WCAG 2.5.3): "SHOW MORE 24 OF 282", the dot between them left out */}
      <button type="button" className="pill-btn" onClick={more}>
        SHOW MORE <span className="browse-more-count"><span aria-hidden="true">· </span>{moreLabel(shown, rows.length)}</span><ChevronDownIcon />
      </button>
    </div></div>}
  </section>
}
