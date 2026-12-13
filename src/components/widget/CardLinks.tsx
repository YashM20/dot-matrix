/**
 * The card page's sideways links (#540 Phase B): a breadcrumb (MATRIX / category / board / card, the trail the page's
 * BreadcrumbList names, #724; MATRIX goes home, to ALL), the previous and next cards by name (on a one-card board, the next
 * board instead), up to three related cards, picked by `cardLinks` (`src/widgets/related.ts`), and a Read line: the post
 * that shows the card, else the one that explains its board, else the essay's part for it (`readFor`,
 * `src/blog/post-cards.ts`). Loads with the card page, never in the first load.
 * `scripts/site/seo-html.ts` mirrors the same picks into the static block (`scripts/verify/card-links.ts` checks).
 */
import type { MouseEvent } from 'react'
import { boardLabel, nextBoard } from '../../widgets/manifest'
import { categoryOf } from '../../widgets/categories'
import { boardCards, cardLinks, catalogCards } from '../../widgets/related'
import { readFor } from '../../blog/post-cards'
import { widgetPath } from '../../site/routes'
import { SITE_NAME } from '../../site/meta'
import { widgetTitle } from '../../site/widget-meta'

/** A plain left click stays in the app; any other click (new tab, modifier) is the browser's. */
const inApp = (go: () => void) => (e: MouseEvent) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); go() } }

export interface CardLinksProps {
  slug: string; board: string; name: string
  /** The board's cards in order (its items, without repeats). */
  items: readonly { id: string; name: string }[]
  onOpen: (slug: string) => void; onBoard: (board: string, slug?: string) => void
  /** Home (ALL); without it the MATRIX link loads `/`. */
  onHome?: () => void
  /** A category's page (#724); without it the category link loads it. */
  onCategory?: (id: string) => void
}

const STEP = { prev: 'Previous', next: 'Next' } as const

export function CardLinks({ slug, board, name, items, onOpen, onBoard, onHome, onCategory }: CardLinksProps) {
  const all = catalogCards()
  const self = all.find(c => c.slug === slug) ?? { slug, board, name, tags: [] }
  const { steps, related } = cardLinks(self, boardCards(board, items), all)
  const read = readFor(slug, board), next = steps.length ? undefined : nextBoard(board)
  const card = (id: string, label: string) => <a className="wp-link" href={widgetPath(id)} onClick={inApp(() => onOpen(id))}>{widgetTitle(label)}</a>
  const cat = categoryOf(board)
  return <>
    <nav className="wp-crumbs" aria-label="Breadcrumb">
      <ol>
        <li><a className="wp-link" href="/" onClick={onHome && inApp(onHome)}>{SITE_NAME}</a></li>
        <li><a className="wp-link" href={`/${cat.id}/`} onClick={onCategory && inApp(() => onCategory(cat.id))}>{cat.label}</a></li>
        <li><a className="wp-link" href={`/${board}/`} onClick={inApp(() => onBoard(board, slug))}>{boardLabel(board)}</a></li>
        <li aria-current="page">{widgetTitle(name)}</li>
      </ol>
    </nav>
    <dl className="wp-facts wp-related">
      {steps.map(s => <div key={s.rel}><dt>{STEP[s.rel]}</dt><dd>{card(s.card.slug, s.card.name)}</dd></div>)}
      {related.length > 0 && <div><dt>Related</dt><dd><ul className="wp-related-list">{related.map(c => <li key={c.slug}>{card(c.slug, c.name)}{c.board !== board && <span className="wp-related-board"> · {boardLabel(c.board)}</span>}</li>)}</ul></dd></div>}
      {next && <div><dt>Next board</dt><dd><a className="wp-link" href={`/${next}/`} onClick={inApp(() => onBoard(next))}>{boardLabel(next)}</a></dd></div>}
      {read && <div><dt>Read</dt><dd><a className="wp-link" href={read.href}>{read.title}</a></dd></div>}
    </dl>
  </>
}
