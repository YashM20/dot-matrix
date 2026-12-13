/**
 * A category's page (#724, `/<category>/`): every card in the category in one grid, under a heading per board (its
 * subcategories, `src/widgets/categories.ts`), each heading a link to that board's own page. The cards come from the
 * static catalog in board order, so the page lists without any board chunk; it is windowed like ALL (`./useWindow.ts`,
 * one window for every section) and its rows come in batches (`useRowLimit`), so a category of 61 cards mounts only
 * the few near the screen. Lazy: its own chunk, loaded when a category opens.
 */
import { useId, useMemo } from 'react'
import { BoardTitle } from '../DotName'
import { useMinuteTick } from '../Board'
import { useBlurbs } from '../useBlurbs'
import { boardLabel, prefetchBoard, type BoardId } from '../../widgets/manifest'
import { categoryById } from '../../widgets/categories'
import { intent } from '../../site/prefetch'
import { inPlace } from '../../site/inPlace'
import { NextIcon } from '../icons'
import { ROWS } from './data'
import { useWindow } from './useWindow'
import { Slot } from './Slot'
import { useRowLimit } from './useRowLimit'
import './Browse.css'
import './Category.css'

export interface CategoryProps {
  id: string
  /** Open a board (a heading's link: in place, a history entry). */
  onBoard: (id: string) => void
  /** Open a card's own page (in place, a history entry; its back pill comes back here). */
  onOpen: (slug: string) => void
  /** A card page's path (`widgetPath`), passed in as ALL's is. */
  cardPath: (slug: string) => string
}

export function Category({ id, onBoard, onOpen, cardPath }: CategoryProps) {
  const c = categoryById(id)
  // each board's cards, and where its first sits in the page's order (the row batches count across sections)
  const sections = useMemo(() => (c?.boards ?? []).reduce<{ board: string; rows: typeof ROWS; start: number }[]>((out, board) => {
    const last = out.at(-1)
    return [...out, { board, rows: ROWS.filter(r => r.board === board), start: last ? last.start + last.rows.length : 0 }]
  }, []), [c])
  const total = sections.reduce((n, s) => n + s.rows.length, 0)
  const ids = useId(), titleId = `${ids}t`
  const b = useBlurbs()
  const { mounted, slot } = useWindow()
  const tick = useMinuteTick(), [limit] = useRowLimit(total)
  if (!c) return null
  return <section className="browse category" aria-labelledby={titleId}>
    <BoardTitle title={`${c.label}: ${total} CARDS ON ${c.boards.length} BOARDS`} id={titleId} />
    <p className="board-blurb">{c.blurb}</p>
    {sections.map(s => {
      const head = `${ids}-${s.board}`
      return <section key={s.board} className="category-sub" aria-labelledby={head}>
        <h3 className="category-head" id={head}>
          <a href={`/${s.board}/`} onClick={inPlace(() => onBoard(s.board))} {...intent(() => prefetchBoard(s.board))}>
            {boardLabel(s.board)}<span className="glyph-mark" aria-hidden="true"><NextIcon /></span>
          </a>
          <span className="category-count">{s.rows.length} {s.rows.length === 1 ? 'CARD' : 'CARDS'}</span>
        </h3>
        {b && <p className="category-blurb">{b.boardBlurbs[s.board as BoardId]}</p>}
        <ul className="browse-grid" data-density="standard" aria-labelledby={head}>
          {s.rows.map((r, k) => {
            const i = s.start + k, live = mounted.has(r.slug)
            return <Slot key={r.slug} row={r} live={live} full={live || i < limit} tick={live ? tick : 0} slot={slot} onOpen={onOpen} cardPath={cardPath} />
          })}
        </ul>
      </section>
    })}
  </section>
}
