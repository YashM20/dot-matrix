/**
 * The end of a category's page (#804): the next category in the picker's order, wrapping, so nobody has to go back up to
 * move on. The same two toolbar groups as a board's end (`NextBoard`), HOW IT WORKS first. A real link; a plain click
 * opens the category in place. The page's static block names the same one (scripts/site/seo-html.ts).
 */
import { scrollBehavior } from '../../site/motion'
import { inPlace } from '../../site/inPlace'
import { NextIcon, OpenIcon } from '../icons'
import { nextCategory } from './data'

export function NextCategory({ id, onPick }: { id: string; onPick: (id: string) => void }) {
  const next = nextCategory(id)
  return <div className="next-board"><div className="pill">
    <a className="pill-btn" href="/blog/dot-matrix-essay/">HOW IT WORKS<OpenIcon /></a>
  </div><div className="pill">
    <a className="pill-btn" href={`/${next.id}/`} onClick={inPlace(() => { window.scrollTo({ top: 0, behavior: scrollBehavior() }); onPick(next.id) })}>
      <span className="pill-label">NEXT CATEGORY</span><b>{next.label}</b><NextIcon />
    </a>
  </div></div>
}
