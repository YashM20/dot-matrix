import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { useRoving } from '../hooks/useRoving'
import { boardLabel, type BoardId } from '../widgets/manifest'
import { categories, categoryById, categoryOf } from '../widgets/categories'
import { useBlurbs } from './useBlurbs'
import { intent, prefetchBoardPage, prefetchBrowse, prefetchCategory } from '../site/prefetch'
import { ChevronDownIcon } from './icons'
import { scrollBehavior } from '../site/motion'
import { inPlace } from '../site/inPlace'

/** Scrolls each open tab or board to the middle of its strip, where the strip scrolls. Reads layout: call it only where
 * layout is already clean (a ResizeObserver callback). */
function centre(picked: HTMLElement[], behavior: ScrollBehavior) {
  for (const el of picked) {
    const strip = el.closest<HTMLElement>('.board-groups, .board-tabs')
    if (!strip || strip.scrollWidth <= strip.clientWidth) continue
    strip.scrollTo({ left: el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2, behavior })
  }
}

/**
 * Board picker (docs/UX-PLAN.md §4.2, #724): one row of tabs, ALL (every card, the home view, #315) and the seven
 * categories (`src/widgets/categories.ts`), then, inside a category, a quieter row of its boards (its subcategories).
 * Each tab is a real link to its page (`/`, `/<category>/`: crawlable, and a modifier click opens a new tab), opened in
 * place on a plain click. The tabs keep the tab pattern (#352): ← → Home End move along the row and the open one is the
 * tab stop; Enter or Space opens the focused one (manual activation: each tab is a page, so an arrow never navigates or
 * leaves a history entry). The boards row is the open category's panel; its boards are links too, the open one
 * `aria-current="page"`. On a board page its category stays open, so the two rows read as a breadcrumb. On phones both
 * rows are thumb strips that scroll sideways (the open tab and board slide into view), and BOARDS opens a sheet with
 * every board.
 */
export function BoardPicker({ board, all, category, onPick, onPickAll, onPickCategory, onSheet }: {
  board: string; all: boolean; category?: string
  onPick: (id: string) => void; onPickAll: () => void; onPickCategory: (id: string) => void; onSheet?: () => void
}) {
  // first-load code: no compiler memo slots (it renders on a move and once as the blurbs land, #785)
  'use no memo'
  // the category on screen: none on ALL, the page's own, or the board's parent
  const open = all ? undefined : category ? categoryById(category) : categoryOf(board)
  const b = useBlurbs()
  const root = useRef<HTMLDivElement>(null), ids = useId()
  const move = useRoving({ items: '[role=tab]' })
  const tabKey = (e: KeyboardEvent<HTMLElement>) => {
    // a link opens on Enter by itself; a tab opens on Space too
    if (e.key === ' ' && (e.target as HTMLElement).getAttribute('role') === 'tab') { e.preventDefault(); (e.target as HTMLElement).click(); return }
    move(e)
  }
  // phones: bring the open tab and board into the strips (a no-op where the rows wrap). The first time, they jump into
  // place before the first paint. A smooth scroll runs on the compositor, and Chrome stops looking for the page's
  // largest paint at the first compositor scroll: on a page load that one often came before the first paint, so the
  // page had no LCP until much later (#644). Later moves still slide.
  // The strips are read in a ResizeObserver's first callback, never in this commit (#794): it runs after the browser's
  // own layout and before the paint, so the read forces no layout of its own (on a cold board page that forced layout
  // was the whole page's first layout, inside React's first commit) and the strips still paint in place.
  const placed = useRef(false)
  useLayoutEffect(() => {
    const behavior: ScrollBehavior = placed.current ? scrollBehavior() : 'instant'
    placed.current = true
    const picked = [...root.current?.querySelectorAll<HTMLElement>('.selected') ?? []]
    if (!picked.length || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { ro.disconnect(); centre(picked, behavior) })
    for (const el of picked) ro.observe(el)
    return () => ro.disconnect()
  }, [board, category, all])
  const tab = (id: string, on: boolean, page: boolean) => ({
    role: 'tab', id: `${ids}-${id}`, 'aria-selected': on, 'aria-controls': on && !all ? `${ids}-boards` : undefined,
    'aria-current': page ? 'page' as const : undefined, tabIndex: on ? 0 : -1, className: on ? 'selected' : '',
  })
  return <div className="board-picker" ref={root}>
    <div className="board-groups">
      {onSheet && <button type="button" className="board-all" aria-haspopup="dialog" onClick={onSheet}>BOARDS <span className="glyph-mark" aria-hidden="true"><ChevronDownIcon /></span></button>}
      <div className="board-group-tabs" role="tablist" aria-label="Categories" onKeyDown={tabKey}>
        <a href="/" data-board="all" title="Every card from every board" {...tab('all', all, all)} onClick={inPlace(onPickAll)} {...intent(prefetchBrowse)}>ALL</a>
        {categories.map(c => <a key={c.id} href={`/${c.id}/`} data-category={c.id} title={c.blurb} {...tab(c.id, open?.id === c.id, category === c.id)}
          onClick={inPlace(() => onPickCategory(c.id))} {...intent(prefetchCategory)}>{c.label}</a>)}
      </div>
      {open && !category && <span className="board-group-blurb">{open.blurb}</span>}
    </div>
    {open && <div className="board-tabs" role="tabpanel" id={`${ids}-boards`} aria-labelledby={`${ids}-${open.id}`}>
      {open.boards.map(id => { const on = !category && board === id
        return <a key={id} href={`/${id}/`} data-board={id} className={on ? 'selected' : ''} aria-current={on ? 'page' : undefined} title={b?.boardBlurbs[id as BoardId]}
          onClick={inPlace(() => onPick(id))} {...intent(() => prefetchBoardPage(id))}>{boardLabel(id)}</a> })}
    </div>}
  </div>
}
