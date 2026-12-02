import { boardGroups, boardLabel, prefetchBoard } from '../widgets/manifest'
import { intent } from '../site/prefetch'
import { Sheet } from './Sheet'
import { useBlurbs } from './useBlurbs'

const [start, ...groups] = boardGroups

/**
 * Every board, grouped, in a bottom sheet (phones): START HERE is a row of chips on top, then each group lists its
 * boards, so every board has one row (#41, N10). The current one is marked; picking one closes the sheet.
 */
export function BoardSheet({ board, onPick, onClose }: { board: string; onPick: (id: string) => void; onClose: () => void }) {
  const b = useBlurbs()
  const pick = (id: string) => () => { onClose(); onPick(id) }
  return <Sheet label="BOARDS" onClose={onClose} className="board-sheet">
    <section aria-labelledby={`bs-${start.id}`}>
      <h3 id={`bs-${start.id}`}>{start.label}{b && <small>{b.groupBlurbs[start.id]}</small>}</h3>
      <ul className="bs-chips">{start.boards.map(id => <li key={id}><button type="button" onClick={pick(id)} {...intent(() => prefetchBoard(id))}>{boardLabel(id)}</button></li>)}</ul>
    </section>
    {groups.map(g => <section key={g.id} aria-labelledby={`bs-${g.id}`}>
      <h3 id={`bs-${g.id}`}>{g.label}{b && <small>{b.groupBlurbs[g.id]}</small>}</h3>
      <ul>{g.boards.map(id => <li key={id}><button type="button" aria-current={board === id ? 'true' : undefined} data-sheet-focus={board === id || undefined} className={board === id ? 'selected' : ''}
        onClick={pick(id)} {...intent(() => prefetchBoard(id))}>
        <i aria-hidden="true" /><b>{boardLabel(id)}</b>{b && <span>{b.boardBlurbs[id]}</span>}
      </button></li>)}</ul>
    </section>)}
  </Sheet>
}
