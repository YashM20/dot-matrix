/**
 * Board links on the blog (#540 part 2): "Boards in this post" under a post that explains boards (its `boards` in
 * `./posts.ts`, the one map), and "Explore the boards" on the index, every board some post explains. Its own lazy chunk
 * with the manifest's names and the board blurbs, so the blog's first load carries neither. The static blocks
 * (`scripts/site/seo-html.ts`) list the same boards.
 */
import { boardLabel } from '../widgets/manifest'
import { boardBlurbs } from '../widgets/blurbs'
import { NextIcon } from '../components/icons'
import { blogBoards } from './post-cards'
import type { PostInfo } from './posts'

const blurb = (id: string) => boardBlurbs[id as keyof typeof boardBlurbs]

function List({ title, id, boards, lede }: { title: string; id: string; boards: readonly string[]; lede?: string }) {
  if (!boards.length) return null
  return (
    <nav className="more-posts post-boards" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {lede && <p className="post-boards-lede">{lede}</p>}
      <ul>{boards.map(b => <li key={b}><a href={`/${b}/`}>{boardLabel(b)}</a>{blurb(b) && <span>{blurb(b)}</span>}</li>)}</ul>
      <a className="more-posts-all" href="/">All boards<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>
    </nav>
  )
}

/** Under a post: the boards it explains. */
export function PostBoards({ post }: { post: PostInfo }) {
  return <List title="BOARDS IN THIS POST" id="post-boards-h" boards={post.boards ?? []} />
}

/** On the index: every board the posts explain. */
export function BlogBoards() {
  return <List title="EXPLORE THE BOARDS" id="blog-boards-h" boards={blogBoards()} lede="The posts explain these boards. Each one is a page of live cards." />
}
