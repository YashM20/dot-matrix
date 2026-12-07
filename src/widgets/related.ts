/**
 * A card's sideways links (#540 Phase B): the cards before and after it on its board, and up to three related cards.
 * Pure, so the card page (`src/components/widget/CardLinks.tsx`, from `catalog` and `cardNames`) and the static block
 * (`scripts/site/seo-html.ts`, from `dist/widgets.json`) pick the same cards.
 *
 * Related: up to two more cards from the same board, then cards from other boards, each ranked by shared tags (ties
 * keep board order). A card from another board needs at least one shared tag; when none has one, the same board fills
 * the rest. The previous and next cards are left out, since the page links them already.
 */
export interface CardRef { slug: string; board: string; tags: readonly string[] }

/** The cards before and after `slug` among `cards` (one board, in its order), wrapping at the ends. */
export function neighbours<T extends { slug: string }>(slug: string, cards: readonly T[]): { prev: T; next: T } | undefined {
  const i = cards.findIndex(c => c.slug === slug)
  if (i < 0 || cards.length < 2) return undefined
  return { prev: cards[(i - 1 + cards.length) % cards.length], next: cards[(i + 1) % cards.length] }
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
