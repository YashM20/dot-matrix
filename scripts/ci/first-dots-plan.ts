/**
 * Which boards the first-dots probe times (#919, scripts/site/first-dots.ts) and how CI splits them. A list names
 * boards (CARD_BOARDS: a dispatch's `boards`, or the boards a PR reaches); `all` is every board, `none` no board (card
 * pages only); an empty list is WORLD TREE's board alone, the one #919 was reported on. More than `PER_SLICE` boards run as parallel slices, so no slice outlasts a
 * probe shard's step limit (8 minutes).
 */
import { boardIds } from '../../src/widgets/manifest'

export const DEFAULT_BOARDS = ['tree']
/** Boards per slice: each takes about 15 s a CPU rate (two rates), so seven fit a shard with room to spare. */
export const PER_SLICE = 7
/** Seconds per board, both CPU rates, on a runner; and the sign's checks (four loads at 20x, two at 1x). */
export const BOARD_SECS = 30, SIGN_SECS = 90

export function firstDotsBoards(asked: readonly string[]): string[] {
  if (asked.includes('all')) return [...boardIds]
  if (asked.includes('none')) return []
  const known = asked.filter(b => boardIds.includes(b))
  return known.length ? known : DEFAULT_BOARDS
}

export function firstDotsSlices(list = process.env.CARD_BOARDS ?? ''): number {
  const n = firstDotsBoards(list.split(',').map(s => s.trim()).filter(Boolean)).length
  return Math.max(1, Math.ceil(n / PER_SLICE))
}
