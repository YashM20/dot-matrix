import { boardLabel, nextBoard, prefetchBoard } from '../widgets/manifest'
import { intent } from '../site/prefetch'
import { NextIcon, OpenIcon } from './icons'
import { scrollBehavior } from '../site/motion'
import { inPlace } from '../site/inPlace'

/**
 * The end of a board, at every width: the next one in its category, so nobody has to go back up to move on. A real link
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
