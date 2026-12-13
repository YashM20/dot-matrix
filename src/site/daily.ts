/**
 * Today's card (#667): one card a day, the same for everyone on the same local date. Pure and DOM-free, so
 * `scripts/verify/ambient.ts` checks it in Node.
 *
 * The days are cut into rounds as long as the list. Each round deals every card once, in an order shuffled from the
 * round's number, so every eligible card comes up once a round and no card shows two days running across a round's
 * edge. The list is `ambientCards` (src/widgets/ambient.ts, generated); a card added to it reshuffles the days after.
 */

/** The local calendar date as a day count from 1970-01-01, so the same date is the same day in every time zone. */
export const dayNumber = (d: Date): number => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)

/** mulberry32: a small seeded generator, the same numbers on every engine (ALL's order of the day uses it too, #689). */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** Round `r`'s order of 0..n-1: a Fisher-Yates shuffle seeded by the round. */
function deal(n: number, r: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i), rand = seeded(Math.imul(r, 0x9e3779b1) ^ 0x2f6b5a1d)
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]] }
  return order
}

/** Round `r`'s order, its first card moved one place on if the round before ended on it. */
function round(n: number, r: number): number[] {
  const order = deal(n, r)
  if (n > 2 && order[0] === deal(n, r - 1)[n - 1]) [order[0], order[1]] = [order[1], order[0]]
  return order
}

/** The card for day number `day` from `cards` (undefined for an empty list). */
export function cardOfDay<T>(cards: readonly T[], day: number): T | undefined {
  const n = cards.length
  if (!n) return undefined
  const r = Math.floor(day / n), at = day - r * n
  return cards[round(n, r)[at]]
}

/** Today's card from `cards`, by the local date of `now`. */
export const dailyCard = <T>(cards: readonly T[], now: Date = new Date()): T | undefined => cardOfDay(cards, dayNumber(now))

/** Milliseconds from `now` to the next local midnight, when today's card changes. */
export function msToMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return Math.max(1000, next.getTime() - now.getTime())
}
