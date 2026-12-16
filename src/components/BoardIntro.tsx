/**
 * A board's intro under its grid (#540 Phase B item 9): what is on the board, what to try and what it is built from,
 * then a related board and the post that explains it. Text and picks come from `src/widgets/intros.ts`, the data the
 * board's static block reads too (`scripts/site/seo-html.ts`). Its own chunk with the words: `Board.tsx` loads it
 * lazily, so no other view and no first load fetches it. The related board opens in place on a plain click.
 */
import { use } from 'react'
import { boardIntros, introPost } from '../widgets/intros'
import { boardLabel, prefetchBoard, type BoardId } from '../widgets/manifest'
import { postPath } from '../blog/posts'
import { inPlace } from '../site/inPlace'
import { intent } from '../site/prefetch'
import { scrollBehavior } from '../site/motion'
import { headPainted } from './headHold'

/** A cold board page's static head paints its words before the board draws over them (#780): the board waits for this
 * chunk, so waiting here holds the whole board. Undefined when no copy shows. */
const painted = headPainted()
let shown = !painted
/** Settles once the intro can render without suspending (./boardParts.ts waits for it). */
export const introReady: Promise<void> = Promise.resolve(painted).then(() => { shown = true })

export function BoardIntro({ id, onPick }: { id: string; onPick?: (id: string) => void }) {
  if (painted && !shown) use(painted)
  const intro = boardIntros[id as BoardId]
  if (!intro) return null
  const post = introPost(id), rel = intro.related
  const open = onPick && inPlace(() => { window.scrollTo({ top: 0, behavior: scrollBehavior() }); onPick(rel) })
  return <div className="board-intro">
    <p>{intro.text}</p>
    <p className="board-intro-links">
      <span>Related board: <a href={`/${rel}/`} onClick={open} {...intent(() => prefetchBoard(rel))}>{boardLabel(rel)}</a></span>
      {post && <span>Read: <a href={postPath(post.slug)}>{post.title}</a></span>}
    </p>
  </div>
}
