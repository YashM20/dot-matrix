/**
 * ALL's order of the day (#689): unfiltered ALL deals its cards in a new order each local date, the same all day. It is
 * a pure function of the day number (src/site/daily.ts `dayNumber`, the seed today's card uses too), so there is no
 * network and nothing stored. Pure and DOM-free: `scripts/verify/daily-order.ts` checks it in Node.
 *
 * The order, from the top:
 *  - the first row: `LEAD` still, light cards from `LEAD_POOL`, taking the pool's boards in turn. Each is still and
 *    draws at most 4,000 dots (scripts/verify/cards.ts), so a phone's first screen settles fast whatever the day
 *    (#315), and they come from the two boards whose chunks `/` preloads (scripts/site/preload.ts `leadBoards`);
 *  - the strong cards: every card on `STRONG_BOARDS` and the quality-bar cards (`FEATURED`, ./data.ts), shuffled so no
 *    two cards from one board sit side by side. There are more of them than the biggest first page holds (40 at five
 *    columns), so every day's first page is the strong set alone;
 *  - every other card, shuffled the same way.
 * A search or a tag keeps the fixed order (`ORDERED`), and so do the goldens, the static pages and the probes.
 */
import { seeded } from '../../site/daily'
import { FEATURED, STILL_LEAD } from './data'

interface Card { slug: string; board: string }

/** The cards the first row draws from, by board: each still and light. */
export const LEAD_POOL: Readonly<Record<string, readonly string[]>> = {
  mosaic: ['codex-usage', 'fitness-rings', 'henry-sleep', 'ai-assistant'],
  henry: ['home-clock', 'music', 'timer', 'fitness', 'camera', 'settings', 'system'],
}
/** Cards in the first row: four, as the fixed order has (`STILL_LEAD`). */
export const LEAD = STILL_LEAD.length
/** The boards the rest of the first page comes from: the owner's quality bar. */
export const STRONG_BOARDS: readonly string[] = ['components', 'mosaic', 'faces', 'levels']
/** Strong cards on other boards: the fixed order's quality-bar cards after its first row (LEVEL 03, AFTERLIGHT). */
export const STRONG_CARDS: readonly string[] = FEATURED.filter(s => !STILL_LEAD.includes(s))

const inPool = (c: Card) => !!LEAD_POOL[c.board]?.includes(c.slug)
/** A card the first page may show: on a strong board, a quality-bar card, or one from the first row's pool. */
export const isStrong = (c: Card) => STRONG_BOARDS.includes(c.board) || STRONG_CARDS.includes(c.slug) || inPool(c)

function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

/**
 * `cards` shuffled so that no two from one board sit side by side, the first not on board `prev` either. Each step
 * picks a board other than the last one, weighted by the cards it has left, and a board holding half of what is left
 * goes first so it can't pile up at the end. Two from one board meet only when nothing else is left.
 */
function mix<T extends Card>(cards: readonly T[], rand: () => number, prev = ''): T[] {
  const left = new Map<string, T[]>()
  for (const c of shuffle(cards, rand)) left.set(c.board, [...(left.get(c.board) ?? []), c])
  const out: T[] = []
  for (let n = cards.length; n > 0; n--) {
    const open = [...left].filter(([b, q]) => q.length && b !== prev)
    let board = open.find(([, q]) => 2 * q.length >= n + 1)?.[0]
    if (!board && open.length) {
      let r = rand() * open.reduce((s, [, q]) => s + q.length, 0)
      board = open.find(([, q]) => (r -= q.length) < 0)?.[0] ?? open[open.length - 1][0]
    }
    board ??= prev
    out.push(left.get(board)!.shift()!)
    prev = board
  }
  return out
}

/** ALL's order for day number `day`: every card in `cards` once. The same day gives the same order. */
export function dailyOrder<T extends Card>(cards: readonly T[], day: number): T[] {
  const rand = seeded(Math.imul(day, 0x85ebca6b) ^ 0x689a1b2c)
  const boards = shuffle(Object.keys(LEAD_POOL), rand), pools = boards.map(b => shuffle(cards.filter(c => c.board === b && inPool(c)), rand))
  const lead: T[] = []
  for (let i = 0; lead.length < LEAD && i < LEAD * boards.length; i++) { const c = pools[i % boards.length][Math.floor(i / boards.length)]; if (c) lead.push(c) }
  const taken = new Set(lead), strong = cards.filter(c => !taken.has(c) && (STRONG_BOARDS.includes(c.board) || STRONG_CARDS.includes(c.slug)))
  const head = mix(strong, rand, lead.at(-1)?.board), used = new Set([...lead, ...head])
  return [...lead, ...head, ...mix(cards.filter(c => !used.has(c)), rand, head.at(-1)?.board)]
}
