/**
 * A category's page (#724, `/<category>/`): every card in the category in one grid, under a heading per board (its
 * subcategories, `src/widgets/categories.ts`), each heading a link to that board's own page. The cards come from the
 * static catalog in board order, so the page lists without any board chunk; it is windowed like ALL (`./useWindow.ts`,
 * one window for every section) and its rows come in batches (`useRowLimit`), so a category of 61 cards mounts only
 * the few near the screen. Lazy: its own chunk, loaded when a category opens. The boards' lines come with it
 * (`widgets/blurbs` as a static import, preloaded with the page), so no line lands late and pushes the cards down (#780).
 * It ends as a board's page does (`NextBoard`): HOW IT WORKS, then the next category (#804). The browser skips the
 * slots far from the screen, as on ALL (./Browse.css, `categoryCols` shares the column count that sizes them, #794).
 * A card opened from here leaves the page behind it, hidden, until it unmounts in idle time, as ALL does (./kept.ts).
 */
import { useId, useMemo } from 'react'
import { BoardTitle } from '../DotName'
import { boardLabel, prefetchBoard, type BoardId } from '../../widgets/manifest'
import { categoryById } from '../../widgets/categories'
import { boardBlurbs } from '../../widgets/blurbs'
import { intent } from '../../site/prefetch'
import { inPlace } from '../../site/inPlace'
import { NextIcon } from '../icons'
import { NextCategory } from './NextCategory'
import { boardRows, cardCount, categoryTitle, type Row } from './data'
import { useHeldTick, useWindow } from './useWindow'
import { Slot } from './Slot'
import { useRowLimit } from './useRowLimit'
import { categoryCols } from './categoryCols'
import { useHeadHold } from '../headHold'
import './Browse.css'
import './Category.css'

export interface CategoryProps {
  id: string
  /** Open a board (a heading's link: in place, a history entry). */
  onBoard: (id: string) => void
  /** Open another category (NEXT CATEGORY: in place, a history entry). */
  onCategory: (id: string) => void
  /** Open a card's own page (in place, a history entry; its back pill comes back here). */
  onOpen: (slug: string) => void
  /** A card page's path (`widgetPath`), passed in as ALL's is. */
  cardPath: (slug: string) => string
  /** Left behind a card page opened from here (./kept.ts, #794): its window and clock cards hold until it unmounts. */
  kept?: boolean
}

/** A category's page. On a cold phone load the page's static head paints its words first (#780). */
export function Category(props: CategoryProps) {
  return useHeadHold() ? <section className="view-loading" aria-busy="true" /> : <CategoryPage {...props} />
}

function CategoryPage({ id, onBoard, onCategory, onOpen, cardPath, kept = false }: CategoryProps) {
  const c = categoryById(id)
  // each board's cards, and where its first sits in the page's order (the row batches count across sections)
  const sections = useMemo(() => (c?.boards ?? []).reduce<{ board: string; rows: readonly Row[]; start: number }[]>((out, board) => {
    const last = out.at(-1)
    return [...out, { board, rows: boardRows(board), start: last ? last.start + last.rows.length : 0 }]
  }, []), [c])
  const total = sections.reduce((n, s) => n + s.rows.length, 0)
  const ids = useId(), titleId = `${ids}t`
  const { mounted, slot } = useWindow(kept)
  const tick = useHeldTick(kept), [limit] = useRowLimit(total)
  if (!c) return null
  return <><section ref={categoryCols} className="browse category" aria-labelledby={titleId}>
    <BoardTitle title={categoryTitle(c)} id={titleId} />
    <p className="board-blurb">{c.blurb}</p>
    {sections.map(s => {
      const head = `${ids}-${s.board}`
      return <section key={s.board} className="category-sub" aria-labelledby={head}>
        <h3 className="category-head" id={head}>
          <a href={`/${s.board}/`} onClick={inPlace(() => onBoard(s.board))} {...intent(() => prefetchBoard(s.board))}>
            {boardLabel(s.board)}<span className="glyph-mark" aria-hidden="true"><NextIcon /></span>
          </a>
          <span className="category-count">{cardCount(s.rows.length)}</span>
        </h3>
        <p className="category-blurb">{boardBlurbs[s.board as BoardId]}</p>
        <ul className="browse-grid" data-density="standard" aria-labelledby={head}>
          {s.rows.map((r, k) => {
            const i = s.start + k, live = mounted.has(r.slug)
            return <Slot key={r.slug} row={r} order={i} live={live} full={live || i < limit} tick={live ? tick : 0} slot={slot} onOpen={onOpen} cardPath={cardPath} />
          })}
        </ul>
      </section>
    })}
  </section><NextCategory id={c.id} onPick={onCategory} /></>
}
