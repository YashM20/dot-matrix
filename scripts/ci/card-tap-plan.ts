/**
 * What the card-tap probe does with a CARD_BOARDS list (#522), shared by the probe (scripts/site/card-tap.ts) and the
 * shard packer (scripts/ci/probe-list.ts), so both read the same plan:
 *  - no list (a full run): every board, its first animated card clicked;
 *  - up to MAX_BOARDS boards (a card PR): those boards, and each of their animated cards on its own page;
 *  - more (a bulk PR, e.g. a shared kit that reaches eleven boards): those boards, one card each, so the probe stays
 *    inside its timeout.
 * An id that names no board is an error (a misspelled dispatch must not pass on an empty list).
 */
import { boardIds } from '../../src/widgets/manifest'

export const MAX_BOARDS = 6
/** Seconds on a runner (#522 runs): Chrome's start, a board opened and clicked, a card opened, clicked and timed. */
const START_S = 8, BOARD_S = 4, CARD_S = 3.5

export interface CardTapPlan { boards: string[]; unknown: string[]; perCard: boolean }
export function cardTapPlan(list = process.env.CARD_BOARDS ?? ''): CardTapPlan {
  const asked = list.split(',').map(s => s.trim()).filter(Boolean)
  const boards = asked.length ? boardIds.filter(id => asked.includes(id)) : boardIds
  return { boards, unknown: asked.filter(id => !boardIds.includes(id)), perCard: asked.length > 0 && boards.length <= MAX_BOARDS }
}

/** The plan's usual time on a runner; per-card plans count the boards' animated cards (loads those boards' modules). */
export async function cardTapSecs(plan = cardTapPlan()): Promise<number> {
  if (!plan.perCard) return Math.round(START_S + BOARD_S * plan.boards.length)
  const { boards } = await import('../../src/widgets')
  const cards = boards.filter(b => plan.boards.includes(b.id)).reduce((n, b) => n + b.items.filter(c => c.animated).length, 0)
  return Math.round(START_S + BOARD_S * plan.boards.length + CARD_S * cards)
}
