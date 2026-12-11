/**
 * ABOUT's board links (#540 part 2): the START HERE boards by name, each a real link that opens in place, then the home
 * page with every board. The about page's static block lists the same boards (`aboutBody`, scripts/site/seo-html.ts).
 */
import { boardGroups, boardLabel, prefetchBoard } from '../widgets/manifest'
import { useBlurbs } from './useBlurbs'
import { intent } from '../site/prefetch'
import { inPlace } from '../site/inPlace'
import { NextIcon } from './icons'

/** The boards ABOUT names: the START HERE tour (`startBoards` in the static block). */
const tour: readonly string[] = boardGroups.find(g => g.id === 'start')?.boards ?? []

/** `onGo` opens a board in place (App's view state), as the changelog's links do. */
export function AboutBoards({ onGo }: { onGo?: (href: string) => void }) {
  const b = useBlurbs()
  const go = (href: string) => onGo && inPlace(() => { window.scrollTo(0, 0); onGo(href) })
  return <div className="about-credits" id="boards">
    <h3>START WITH A BOARD</h3>
    <p className="about-links">
      {tour.map(id => <a key={id} href={`/${id}/`} title={b?.boardBlurbs[id as keyof typeof b.boardBlurbs]} onClick={go(`/${id}/`)} {...intent(() => prefetchBoard(id))}>{boardLabel(id)}</a>)}
      <a href="/" onClick={go('/')}>ALL BOARDS<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>
    </p>
  </div>
}
