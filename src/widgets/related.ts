/**
 * A card's sideways links (#540 Phase B): the cards before and after it on its board, and up to three related cards.
 * `cardLinks` is the one pick behind the card page (`src/components/widget/CardLinks.tsx`, from the board's items and
 * `catalogCards`) and the static block (`scripts/site/seo-html.ts`, from `dist/widgets.json`);
 * `scripts/verify/card-links.ts` checks both inputs give the same cards for every card.
 *
 * Steps: the previous and next cards on the board, wrapping at the ends. None on a board with one card, and one (next)
 * on a board with two, where previous and next are the same card.
 *
 * Related: up to two more cards from the same board, then cards from other boards, each ranked by shared tags (ties
 * keep board order). A card from another board needs at least one shared tag; when none has one, the same board fills
 * the rest. The steps are left out, since the page links them already.
 */
import { catalog } from './catalog'
import { cardNames } from './names'

export interface CardRef { slug: string; board: string; tags: readonly string[] }
export interface NamedCard extends CardRef { name: string }
export type Step<T> = { rel: 'prev' | 'next'; card: T }

/** The cards before and after `slug` among `cards` (one board, in its order), wrapping at the ends. */
export function neighbours<T extends { slug: string }>(slug: string, cards: readonly T[]): { prev: T; next: T } | undefined {
  const i = cards.findIndex(c => c.slug === slug)
  if (i < 0 || cards.length < 2) return undefined
  return { prev: cards[(i - 1 + cards.length) % cards.length], next: cards[(i + 1) % cards.length] }
}

/** The previous / next links a card page shows: none with fewer than two cards, one when both are the same card. */
export function steps<T extends { slug: string }>(slug: string, cards: readonly T[]): Step<T>[] {
  const near = neighbours(slug, cards)
  if (!near) return []
  return near.prev.slug === near.next.slug ? [{ rel: 'next', card: near.next }] : [{ rel: 'prev', card: near.prev }, { rel: 'next', card: near.next }]
}

const SAME_BOARD = 2

/** Up to `n` cards related to `card`, from `all` (every card, board order); `skip` holds slugs the page links already. */
export function relatedCards<T extends CardRef>(card: CardRef, all: readonly T[], skip: readonly string[] = [], n = 3): T[] {
  const tags = new Set(card.tags), seen = new Set([card.slug, ...skip])
  const shared = (c: CardRef) => c.tags.reduce((k, t) => k + (tags.has(t) ? 1 : 0), 0)
  const ranked = (cs: T[]) => cs.map((c, i) => ({ c, i, k: shared(c) })).sort((a, b) => b.k - a.k || a.i - b.i)
  const pool = all.filter(c => !seen.has(c.slug) && (seen.add(c.slug), true))
  const same = ranked(pool.filter(c => c.board === card.board)).map(x => x.c)
  const other = ranked(pool.filter(c => c.board !== card.board)).filter(x => x.k > 0).map(x => x.c)
  const out = same.slice(0, SAME_BOARD)
  out.push(...other.slice(0, n - out.length))
  out.push(...same.slice(SAME_BOARD, SAME_BOARD + n - out.length))
  return out.slice(0, n)
}

/** A card page's links: the steps among `onBoard` (its board's cards, in order) and the related cards from `all`. */
export function cardLinks<T extends CardRef>(card: CardRef, onBoard: readonly T[], all: readonly T[]): { steps: Step<T>[]; related: T[] } {
  const s = steps(card.slug, onBoard)
  return { steps: s, related: relatedCards(card, all, s.map(x => x.card.slug)) }
}

let rows: NamedCard[] | undefined
/** Every card as the card page reads it: catalog order (board order), names and tags without the board chunks. */
export const catalogCards = (): NamedCard[] => rows ??= catalog.map(([slug, , board]) => {
  const [name = slug, tags = ''] = cardNames[slug] ?? []
  return { slug, board, name, tags: tags.split(/\s+/).filter(Boolean) }
})

/** A board's cards as `cardLinks` reads them on the card page: the board's own order (its items), each card's name as
 * the board names it. */
export function boardCards(board: string, items: readonly { id: string; name: string }[]): NamedCard[] {
  const all = catalogCards()
  return items.map(p => ({ ...(all.find(c => c.slug === p.id) ?? { slug: p.id, board, tags: [] }), name: p.name }))
}
