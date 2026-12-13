/**
 * One slot of a windowed card grid: ALL's (`./Browse.tsx`) and a category page's (`./Category.tsx`, #724). The slot
 * is a square placeholder and the card's row; the card itself mounts only while the slot is near the screen
 * (`./useWindow.ts`), through the same `DotWidget` and `CardRow` the boards use, so the actions behave the same.
 */
import { memo, startTransition, Suspense, use, useEffect, useState, type MouseEvent } from 'react'
import { DotWidget } from '../DotWidget'
import { CardRow } from '../CardRow'
import { LoadBoundary, LoadFailed } from '../LoadBoundary'
import { boardLabel, loadBoard, prefetchBoard } from '../../widgets/manifest'
import { intent } from '../../site/prefetch'
import type { Row } from './data'

const ENTER = { delay: 0, mask: 'bayer' } as const
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

const Ghost = () => <div className="dot-card browse-ghost" aria-hidden="true" />
/** A slot whose board chunk failed (after the loader's retries): the card's square with the error state. */
const Failed = () => <LoadFailed what="This card" className="dot-card browse-ghost" />

/** One card, once its board chunk has landed (the slot suspends until then). */
function Card({ row, tick }: { row: Row; tick: number }) {
  const preset = use(loadBoard(row.board)).items.find(p => p.id === row.slug)
  return preset ? <DotWidget type={preset.id} preset={preset} tick={preset.clock ? tick : undefined} enter={ENTER} /> : <Ghost />
}

/** Slots whose row (CardRow) is built with the first render: more than any screen shows above the fold. */
const FIRST = 24
/** Rows added per batch after that, one transition each, until every slot has its row. */
const STEP = 24
/** How many slots have their row so far: `FIRST`, then `STEP` more after each commit until `total`. A transition
 * yields to the browser while it renders, and the next batch waits for a new task, so no batch blocks input for long.
 * `raise(n)`: the first `n` get their row in the next render (SHOW MORE's page, so focus has a row to land in). */
export function useRowLimit(total: number) {
  const [limit, setLimit] = useState(FIRST)
  useEffect(() => {
    if (limit >= total) return
    const id = window.setTimeout(() => startTransition(() => setLimit(l => l + STEP)), 0)
    return () => window.clearTimeout(id)
  }, [limit, total])
  return [limit, (n: number) => setLimit(l => Math.max(l, n))] as const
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
  /** Open a board (the board link in the card's row); none on a category page, whose headings name the boards. */
  onBoard?: (id: string) => void
  onOpen: (slug: string) => void
  cardPath: (slug: string) => string
}
/** One grid slot: the card (or its ghost) over its row. Memoized, so a batch of rows or a card mounting renders only the
 * slots it changes. */
export const Slot = memo(function Slot({ row: r, live, full, tick, slot, onBoard, onOpen, cardPath }: SlotProps) {
  const go = (e: MouseEvent, run: () => void) => { if (!plain(e)) return; e.preventDefault(); run() }
  return <li className="browse-item" data-slot={r.slug} ref={slot(r.slug)}>
    {live ? <LoadBoundary fallback={<Failed />}><Suspense fallback={<Ghost />}><Card row={r} tick={tick} /></Suspense></LoadBoundary> : <Ghost />}
    {full
      ? <CardRow id={r.slug} name={r.name} href={cardPath(r.slug)} onOpen={onOpen}
        meta={onBoard && <a href={`/${r.board}/`} className="browse-board" tabIndex={-1} onClick={e => go(e, () => onBoard(r.board))} {...intent(() => prefetchBoard(r.board))}>
          <span className="sr-only">{r.name} is on the board </span>{boardLabel(r.board)}</a>} />
      : <div className="dot-card-row" aria-hidden="true" />}
  </li>
})
