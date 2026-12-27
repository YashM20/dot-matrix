/**
 * One slot of a windowed card grid: ALL's (`./Browse.tsx`) and a category page's (`./Category.tsx`, #724). The slot
 * is a square placeholder and the card's row; the card itself mounts only while the slot is near the screen
 * (`./useWindow.ts`), through the same `DotWidget` and `CardRow` the boards use, so the actions behave the same.
 */
import { memo, Suspense, use, type MouseEvent } from 'react'
import { DotWidget } from '../DotWidget'
import { CardRow } from '../CardRow'
import { LoadBoundary, LoadFailed } from '../LoadBoundary'
import { boardLabel, loadBoard, prefetchBoard } from '../../widgets/manifest'
import { intent } from '../../site/prefetch'
import type { Row } from './data'
import { watchGhost } from '../waitSign'

const ENTER = { delay: 0, mask: 'bayer' } as const
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

/** The empty slot shows the loading sign once it has waited on screen a moment (../waitSign.ts, #919). */
const Ghost = () => <div className="dot-card browse-ghost" aria-hidden="true" data-sign="" ref={watchGhost} />
/** A slot whose board chunk failed (after the loader's retries): the card's square with the error state. */
const Failed = () => <LoadFailed what="This card" className="dot-card browse-ghost" />

/** One card, once its board chunk has landed (the slot suspends until then). `order` is its place in the grid, so the
 * cards drawing together take turns as a board's do (#794: entering together, each frame redrew all of them). */
function Card({ row, tick, order }: { row: Row; tick: number; order: number }) {
  const preset = use(loadBoard(row.board)).items.find(p => p.id === row.slug)
  return preset ? <DotWidget type={preset.id} preset={preset} tick={preset.clock ? tick : undefined} enter={ENTER} boardOrder={order} /> : <Ghost />
}

interface SlotProps {
  row: Row
  /** The slot's place in the grid (a board's `boardOrder`): cards drawing together take turns by it (src/engine/clock.ts). */
  order: number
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
export const Slot = memo(function Slot({ row: r, order, live, full, tick, slot, onBoard, onOpen, cardPath }: SlotProps) {
  const go = (e: MouseEvent, run: () => void) => { if (!plain(e)) return; e.preventDefault(); run() }
  return <li className="browse-item" data-slot={r.slug} data-card-board={r.board} ref={slot(r.slug)}>
    {live ? <LoadBoundary fallback={<Failed />}><Suspense fallback={<Ghost />}><Card row={r} tick={tick} order={order} /></Suspense></LoadBoundary> : <Ghost />}
    {full
      ? <CardRow id={r.slug} name={r.name} href={cardPath(r.slug)} onOpen={onOpen}
        meta={onBoard && <a href={`/${r.board}/`} className="browse-board" tabIndex={-1} onClick={e => go(e, () => onBoard(r.board))} {...intent(() => prefetchBoard(r.board))}>
          <span className="sr-only">{r.name} is on the board </span>{boardLabel(r.board)}</a>} />
      : <div className="dot-card-row" aria-hidden="true" />}
  </li>
})
