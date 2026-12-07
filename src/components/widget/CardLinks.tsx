/**
 * The card page's sideways links (#540 Phase B): a breadcrumb (MATRIX / board / card, the trail the page's
 * BreadcrumbList names), the previous and next cards by name, up to three related cards (`src/widgets/related.ts`) and
 * the post that explains the board. Loads with the card page, never in the first load. `scripts/site/seo-html.ts`
 * mirrors the same facts into the static block.
 */
import type { MouseEvent } from 'react'
import { catalog } from '../../widgets/catalog'
import { cardNames } from '../../widgets/names'
import { boardLabel } from '../../widgets/manifest'
import { relatedCards, type CardRef } from '../../widgets/related'
import { postForBoard, postPath } from '../../blog/posts'
import { widgetPath } from '../../site/routes'
import { SITE_NAME, widgetTitle } from '../../site/meta'

interface Named extends CardRef { name: string }
let rows: Named[] | undefined
/** Every card as the related pick reads it: catalog order (board order), names and tags without the board chunks. */
const allCards = (): Named[] => rows ??= catalog.map(([slug, , board]) => {
  const [name = slug, tags = ''] = cardNames[slug] ?? []
  return { slug, board, name, tags: tags.split(/\s+/).filter(Boolean) }
})

/** A plain left click stays in the app; any other click (new tab, modifier) is the browser's. */
const inApp = (go: () => void) => (e: MouseEvent) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); go() } }

export interface CardLinksProps {
  slug: string; board: string; name: string
  prev: { id: string; name: string }; next: { id: string; name: string }
  onOpen: (slug: string) => void; onBoard: (board: string, slug?: string) => void
}

export function CardLinks({ slug, board, name, prev, next, onOpen, onBoard }: CardLinksProps) {
  const self = allCards().find(c => c.slug === slug) ?? { slug, board, name, tags: [] }
  const related = relatedCards(self, allCards(), [prev.id, next.id])
  const post = postForBoard(board)
  const card = (id: string, label: string) => <a className="wp-link" href={widgetPath(id)} onClick={inApp(() => onOpen(id))}>{widgetTitle(label)}</a>
  return <>
    <nav className="wp-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><a className="wp-link" href="/">{SITE_NAME}</a></li>
        <li><a className="wp-link" href={`/${board}/`} onClick={inApp(() => onBoard(board, slug))}>{boardLabel(board)}</a></li>
        <li aria-current="page">{widgetTitle(name)}</li>
      </ol>
    </nav>
    <dl className="wp-facts wp-related">
      <div><dt>Previous</dt><dd>{card(prev.id, prev.name)}</dd></div>
      <div><dt>Next</dt><dd>{card(next.id, next.name)}</dd></div>
      {related.length > 0 && <div><dt>Related</dt><dd><ul className="wp-related-list">{related.map(c => <li key={c.slug}>{card(c.slug, c.name)}{c.board !== board && <span className="wp-related-board"> · {boardLabel(c.board)}</span>}</li>)}</ul></dd></div>}
      {post && <div><dt>Read</dt><dd><a className="wp-link" href={postPath(post.slug)}>{post.title}</a></dd></div>}
    </dl>
  </>
}
