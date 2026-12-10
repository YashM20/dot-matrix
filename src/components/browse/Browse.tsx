/**
 * ALL (#315, was BROWSE #182): every card from every board in one grid, EXPLORE's view on `/`, under the board picker
 * (whose board chips are the board filter), with a tag filter and a name search. It opens in a curated order
 * (`ORDERED`, ./data.ts). Lazy (its own chunk with its data and styles). The filters live in the URL query, so a
 * filtered view can be shared. The grid is windowed (`./useWindow.ts`): every result has a slot (a square placeholder
 * and the card's row: OPEN →, its board, LINK, MORE), and only slots near the screen mount their card, through the
 * same `DotWidget` and `CardRow` the boards use, so the actions behave the same. The result count is announced politely.
 * The rows come in batches (#650): the first `FIRST` slots get their row at once, the rest `STEP` at a time in transitions
 * after it, so a phone's first load builds a few hundred elements per task instead of six thousand in one.
 */
import { memo, startTransition, Suspense, use, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react'
import { DotWidget } from '../DotWidget'
import { CardRow } from '../CardRow'
import { BoardTitle } from '../DotName'
import { useMinuteTick } from '../Board'
import { LoadBoundary, LoadFailed } from '../LoadBoundary'
import { boardLabel, loadBoard, prefetchBoard } from '../../widgets/manifest'
import { replaceUrl } from '../../site/safe-url'
import { WANT_TAG_EVENT, clearWantedTag, wantedTag } from '../../site/browse'
import { intent } from '../../site/prefetch'
import { ORDERED, ROWS, TAG_OPTIONS, cleanQuery, matches, readFilters, tagCountOf, tagLabel, writeFilters, type Filters, type Row } from './data'
import { useWindow } from './useWindow'
import './Browse.css'

export interface BrowseProps {
  /** Open a board (in place, a history entry). */
  onBoard: (id: string) => void
  /** Open a card's own page (in place, a history entry). */
  onOpen: (slug: string) => void
  /** A card page's path (`widgetPath`, src/site/routes.ts): passed in, so this chunk doesn't import the routes module
   * (sharing it would split it out of the first-load entry into a chunk of its own). */
  cardPath: (slug: string) => string
}

/** Search settles this long after the last key before the grid, the URL and the count follow. */
const SEARCH_MS = 180
const ENTER = { delay: 0, mask: 'bayer' } as const
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
/** ALL's own address: `/` (or `/index.html`); a widget page shown over it keeps its own. */
const home = () => /^\/(index\.html)?$/.test(location.pathname)

/** A tag asked for from outside ALL (the palette's "New cards", #498), if the cards carry it. */
const asked = () => { const t = wantedTag(); return t && tagCountOf(t) ? t : '' }

const Ghost = () => <div className="dot-card browse-ghost" aria-hidden="true" />
/** A slot whose board chunk failed (after the loader's retries): the card's square with the error state. */
const Failed = () => <LoadFailed what="This card" className="dot-card browse-ghost" />

/** One card, once its board chunk has landed (the slot suspends until then). */
function Card({ row, tick }: { row: Row; tick: number }) {
  const preset = use(loadBoard(row.board)).items.find(p => p.id === row.slug)
  return preset ? <DotWidget type={preset.id} preset={preset} tick={preset.clock ? tick : undefined} enter={ENTER} /> : <Ghost />
}

/** Slots whose row (CardRow) is built with the first render: covers above the fold on desktop and mobile. */
const FIRST = 16
/** Off-screen rows hydrated per idle slice (lightweight closed CardRows keep each slice well under the 50 ms long-task bar). */
const STEP = 32
/** How many slots have their row so far: `FIRST`, then `STEP` more on idle slices until `total`. Visible slots (`live`)
 * always get their row immediately even before background hydration reaches them. */
function useRowLimit(total: number) {
  const [limit, setLimit] = useState(FIRST)
  useEffect(() => {
    if (limit >= total) return
    const w = window as Window & { requestIdleCallback?: Window['requestIdleCallback'] }
    const bump = () => startTransition(() => setLimit(l => l + STEP))
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(bump, { timeout: 80 })
      return () => w.cancelIdleCallback(id)
    }
    const id = window.setTimeout(bump, 16)
    return () => window.clearTimeout(id)
  }, [limit, total])
  return limit
}

interface SlotProps {
  row: Row
  /** The card may mount (near the screen, `useWindow`). */
  live: boolean
  /** The row under the card is built; until then an empty row of the same height holds its place. */
  full: boolean
  /** The minute tick, for a mounted card only (0 otherwise, so the tick re-renders the mounted slots alone). */
  tick: number
  slot: (key: string) => (el: HTMLElement | null) => void
  onBoard: (id: string) => void
  onOpen: (slug: string) => void
  cardPath: (slug: string) => string
}
/** One grid slot: the card (or its ghost) over its row. Memoized, so a batch of rows or a card mounting renders only the
 * slots it changes. */
const Slot = memo(function Slot({ row: r, live, full, tick, slot, onBoard, onOpen, cardPath }: SlotProps) {
  const go = (e: MouseEvent, run: () => void) => { if (!plain(e)) return; e.preventDefault(); run() }
  return <li className="browse-item" data-slot={r.slug} ref={slot(r.slug)}>
    {live ? <LoadBoundary fallback={<Failed />}><Suspense fallback={<Ghost />}><Card row={r} tick={tick} /></Suspense></LoadBoundary> : <Ghost />}
    {full
      ? <CardRow id={r.slug} name={r.name} href={cardPath(r.slug)} onOpen={onOpen}
        meta={<a href={`/${r.board}/`} className="browse-board" tabIndex={-1} onClick={e => go(e, () => onBoard(r.board))} {...intent(() => prefetchBoard(r.board))}>
          <span className="sr-only">{r.name} is on the board </span>{boardLabel(r.board)}</a>} />
      : <div className="dot-card-row" aria-hidden="true" />}
  </li>
})

export function Browse({ onBoard, onOpen, cardPath }: BrowseProps) {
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
  const rows = useMemo(() => ORDERED.filter(r => matches(r, f)), [f])
  const { mounted, slot } = useWindow()
  const tick = useMinuteTick(), limit = useRowLimit(rows.length)
  const any = !!(f.tag || f.q)
  const clear = () => { setTyped(''); setF({ board: '', tag: '', q: '' }); search.current?.focus() }
  const tags = f.tag && !TAG_OPTIONS.some(([t]) => t === f.tag) ? [...TAG_OPTIONS, [f.tag, tagCountOf(f.tag)] as const] : TAG_OPTIONS

  return <section className="browse" aria-labelledby={titleId}>
    <BoardTitle title="ALL CARDS" id={titleId} />
    <p className="board-blurb">Every card from every board, {ROWS.length} in all.</p>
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
      ? <ul className="browse-grid" data-density="standard" aria-labelledby={titleId}>
        {rows.map((r, i) => { const live = mounted.has(r.slug)
          return <Slot key={r.slug} row={r} live={live} full={live || i < limit} tick={live ? tick : 0} slot={slot} onBoard={onBoard} onOpen={onOpen} cardPath={cardPath} /> })}
      </ul>
      : <div className="browse-empty"><p>No card matches these filters.</p><button type="button" className="browse-clear" onClick={clear}>CLEAR THE FILTERS</button></div>}
  </section>
}
