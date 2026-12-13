import { boardLabel, prefetchBoard } from '../widgets/manifest'
import { categories } from '../widgets/categories'
import { intent, prefetchCategory } from '../site/prefetch'
import { Sheet } from './Sheet'
import { useBlurbs } from './useBlurbs'
import { NextIcon } from './icons'

/**
 * Every board in a bottom sheet (phones), by category (#724): each category's heading opens its page, and its boards
 * follow, one row each (#41, N10). The current board (or category) is marked; picking one closes the sheet.
 */
export function BoardSheet({ board, category, onPick, onCategory, onClose }: {
  board?: string; category?: string; onPick: (id: string) => void; onCategory: (id: string) => void; onClose: () => void
}) {
  const b = useBlurbs()
  const pick = (id: string) => () => { onClose(); onPick(id) }
  return <Sheet label="BOARDS" onClose={onClose} className="board-sheet">
    {categories.map(c => <section key={c.id} aria-labelledby={`bs-${c.id}`}>
      <h3 id={`bs-${c.id}`}>
        <button type="button" className={`bs-category${category === c.id ? ' selected' : ''}`} aria-current={category === c.id ? 'true' : undefined} data-sheet-focus={category === c.id || undefined}
          onClick={() => { onClose(); onCategory(c.id) }} {...intent(prefetchCategory)}>{c.label}<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></button>
        <small>{c.blurb}</small>
      </h3>
      <ul>{c.boards.map(id => <li key={id}><button type="button" aria-current={board === id ? 'true' : undefined} data-sheet-focus={board === id || undefined} className={board === id ? 'selected' : ''}
        onClick={pick(id)} {...intent(() => prefetchBoard(id))}>
        <i aria-hidden="true" /><b>{boardLabel(id)}</b>{b && <span>{b.boardBlurbs[id]}</span>}
      </button></li>)}</ul>
    </section>)}
  </Sheet>
}
