import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMenuButton } from '../hooks/useMenuButton'
import { boardGroups, boardLabel, groupOf, nextBoard, prefetchBoard, type BoardGroupId } from '../widgets/manifest'
import { useBlurbs } from './useBlurbs'
import { intent, prefetchBrowse } from '../site/prefetch'
import { ChevronDownIcon, NextIcon, OpenIcon } from './icons'
import { scrollBehavior } from '../site/motion'
import { inPlace } from '../site/inPlace'
import { entryGroup, showGroup } from '../site/history'

/** A group by id (every `BoardGroupId` names one; the fallback only satisfies the type). */
const groupById = (g: BoardGroupId) => boardGroups.find(x => x.id === g) ?? boardGroups[0]
const inGroup = (g: BoardGroupId, id: string) => (groupById(g).boards as readonly string[]).includes(id)
const homeGroup = (id: string): BoardGroupId => inGroup('start', id) ? 'start' : groupOf(id)

/**
 * Board picker (docs/UX-PLAN.md §4.2, #688): one row. First the section (START HERE ▾), then ALL (every card, the home
 * view, #315) and the open section's boards. The section is the site's menu button (`useMenuButton`, #352) with a
 * `menuitemradio` per section, each with its one-line description: Enter, Space or ↓ open it on the open section, ↑ on
 * the last; arrows, Home, End and a letter move; Enter, Space or a click pick it and swap the boards, with focus back on
 * the button; Escape closes. A board is a real link to its page (`/<board>/`, #540: crawlable, and a modifier click
 * opens a new tab), opened in place on a plain click, the open one `aria-current="page"`. On phones the boards are a
 * thumb strip that scrolls sideways beside the section (the open board slides into view); the top bar's place name
 * opens the sheet with every board. A board opened elsewhere (palette, shell, Back) opens its section.
 */
export function BoardPicker({ board, all, onPick, onPickAll }: { board: string; all: boolean; onPick: (id: string) => void; onPickAll: () => void }) {
  // the section this history entry had open (Back from a card, #693), else the board's own
  const [view, setView] = useState<{ board: string; group: BoardGroupId }>(() => { const g = entryGroup() as BoardGroupId; return { board, group: boardGroups.some(x => x.id === g) ? g : homeGroup(board) } })
  let group = view.group
  if (view.board !== board) { // adjust during render (no effect): keep the open section if it has the board
    group = inGroup(group, board) ? group : groupOf(board)
    setView({ board, group })
  }
  const m = useMenuButton({ start: true })
  const pickGroup = (g: BoardGroupId) => { setView({ board, group: g }); m.close() }
  const b = useBlurbs()
  const open = groupById(group)
  const root = useRef<HTMLDivElement>(null)
  // the history entry keeps the open section (src/site/history.ts); before App's effects, so a push carries the new one
  useLayoutEffect(() => { showGroup(group); return () => showGroup() }, [group])
  // phones: bring the selected board into the strip (a no-op where the row wraps)
  useEffect(() => {
    const strip = root.current?.querySelector<HTMLElement>('.board-tabs'), el = strip?.querySelector<HTMLElement>('.selected')
    if (!strip || !el || strip.scrollWidth <= strip.clientWidth) return
    const at = strip.scrollLeft + el.getBoundingClientRect().left - strip.getBoundingClientRect().left
    strip.scrollTo({ left: at - (strip.clientWidth - el.offsetWidth) / 2, behavior: scrollBehavior() })
  }, [board, group, all])
  return <div className="board-picker" ref={root}>
    <div className="board-row">
      <div className="board-section">
        <button {...m.button} type="button" className="board-section-btn" data-group={group} aria-label={`Section: ${open.label}`} onClick={m.toggle}>
          {open.label}<span className="glyph-mark" aria-hidden="true"><ChevronDownIcon /></span>
        </button>
        {m.open && <div {...m.menu} className="board-section-menu" aria-label="Sections">
          {boardGroups.map(g => <button key={g.id} type="button" role="menuitemradio" aria-checked={g.id === group} tabIndex={-1}
            data-group={g.id} className="menu-row" onClick={() => pickGroup(g.id)}><i aria-hidden="true" /><b>{g.label}</b>{b && <span>{b.groupBlurbs[g.id]}</span>}</button>)}
        </div>}
      </div>
      <div className="board-tabs" role="group" aria-label={`${open.label} boards`}>
        <a href="/" data-board="all" className={all ? 'selected' : ''} aria-current={all ? 'page' : undefined} title="Every card from every board" onClick={inPlace(onPickAll)} {...intent(prefetchBrowse)}>ALL</a>
        {open.boards.map(id => <a key={id} href={`/${id}/`} data-board={id} className={!all && board === id ? 'selected' : ''} aria-current={!all && board === id ? 'page' : undefined} title={b?.boardBlurbs[id]}
          onClick={inPlace(() => onPick(id))} {...intent(() => prefetchBoard(id))}>{boardLabel(id)}</a>)}
      </div>
    </div>
  </div>
}

/**
 * The end of a board, at every width: the next one in its group, so nobody has to go back up to move on. A real link
 * (`/<board>/`, so it opens in a new tab too) in the site's toolbar group (src/site/app/pills.css), like the widget page's
 * PREV / NEXT; a plain click switches the board in place. The board's static block names the same one (`nextBoard`). Beside it, HOW IT WORKS: the blog's post on the engine, so the
 * way in stays on every board once the intro is dismissed (#39).
 */
export function NextBoard({ board, onPick }: { board: string; onPick: (id: string) => void }) {
  const next = nextBoard(board)
  return <div className="next-board"><div className="pill">
    <a className="pill-btn" href="/blog/dot-matrix-essay/">HOW IT WORKS<OpenIcon /></a>
  </div><div className="pill">
    <a className="pill-btn" href={`/${next}/`} {...intent(() => prefetchBoard(next))}
      onClick={inPlace(() => { window.scrollTo({ top: 0, behavior: scrollBehavior() }); onPick(next) })}>
      <span className="pill-label">NEXT BOARD</span><b>{boardLabel(next)}</b><NextIcon />
    </a>
  </div></div>
}
