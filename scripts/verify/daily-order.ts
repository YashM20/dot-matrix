/**
 * ALL's order of the day (#689, src/components/browse/order.ts):
 *  - the same local date gives the same order all day, the next date a different one, and every card comes once;
 *  - the first row is the pool's still, light cards, on the boards `/` preloads (scripts/site/preload.ts `leadBoards`);
 *  - over 60 days, every first page at one to five columns holds strong cards only, and no two cards from one board
 *    sit side by side in it; over ten years the strong part of the order never puts two from one board together;
 *  - a search or a tag lists in the fixed order, which stays as it was.
 * The pool's cards being still and light is checked with the card drawing (scripts/verify/cards.ts).
 * On its own: `pnpm exec tsx scripts/verify/daily-order.ts`.
 */
import { checker, type Assert } from '../lib/check'

export async function dailyOrderChecks(assert: Assert) {
  const { dailyOrder, isStrong, LEAD, LEAD_POOL, STRONG_BOARDS, STRONG_CARDS } = await import('../../src/components/browse/order')
  const { ROWS, ORDERED, FEATURED } = await import('../../src/components/browse/data')
  const { dayNumber } = await import('../../src/site/daily')
  const { pageSize } = await import('../../src/components/browse/paging')
  const { leadBoards } = await import('../site/preload')
  const slugs = (rows: readonly { slug: string }[]) => rows.map(r => r.slug).join()

  const morning = new Date(2026, 11, 13, 0, 0, 1), night = new Date(2026, 11, 13, 23, 59, 59), next = new Date(2026, 11, 14, 0, 0, 1)
  const today = dailyOrder(ROWS, dayNumber(morning))
  assert('daily-order: the same local date gives the same order all day', slugs(today) === slugs(dailyOrder(ROWS, dayNumber(night))))
  assert('daily-order: the next date gives a different order', slugs(today) !== slugs(dailyOrder(ROWS, dayNumber(next))))

  const days = Array.from({ length: 60 }, (_, i) => dayNumber(morning) + i), orders = days.map(d => dailyOrder(ROWS, d))
  const whole = orders.filter(o => o.length !== ROWS.length || new Set(o).size !== ROWS.length || o.some(r => !ROWS.includes(r)))
  assert('daily-order: every card appears exactly once, every day', !whole.length, `${whole.length} of 60 days`)
  assert('daily-order: 60 days open on more than 20 different first rows', new Set(orders.map(o => slugs(o.slice(0, LEAD)))).size > 20)

  // the first row: still, light pool cards, from the preloaded boards
  const pool = new Set(Object.values(LEAD_POOL).flat()), preload = leadBoards()
  const badLead = orders.flatMap((o, i) => o.slice(0, LEAD).filter(r => !pool.has(r.slug) || !preload.includes(r.board)).map(r => `day ${days[i]}: ${r.slug}`))
  assert('daily-order: the first row comes from the still, light pool, on the boards / preloads', LEAD >= 4 && !badLead.length, badLead.slice(0, 4).join(', '))
  const ghosts = [...pool, ...STRONG_CARDS].filter(s => !ROWS.some(r => r.slug === s)), boards = new Set(ROWS.map(r => r.board))
  assert('daily-order: every pool card and strong card is a real card, every strong board a real board', !ghosts.length && STRONG_BOARDS.every(b => boards.has(b)), ghosts.join(', '))
  assert('daily-order: the quality-bar cards are strong', FEATURED.every(s => isStrong(ROWS.find(r => r.slug === s)!)))

  // the first page at one to five columns: strong cards only, no two from one board side by side
  const weak: string[] = [], clumps: string[] = []
  for (const [i, o] of orders.entries()) for (let cols = 1; cols <= 5; cols++) {
    const page = o.slice(0, pageSize(cols))
    for (const r of page) if (!isStrong(r)) weak.push(`day ${days[i]} @${cols}: ${r.slug}`)
    for (let k = 1; k < page.length; k++) if (page[k].board === page[k - 1].board) clumps.push(`day ${days[i]} @${cols}: ${page[k - 1].slug}, ${page[k].slug}`)
  }
  assert('daily-order: 60 days of first pages at 1 to 5 columns hold strong cards only', !weak.length, weak.slice(0, 4).join(' | '))
  assert('daily-order: 60 days of first pages at 1 to 5 columns put no two cards from one board side by side', !clumps.length, clumps.slice(0, 4).join(' | '))
  const strong = ROWS.filter(isStrong).length
  assert('daily-order: the strong set fills the biggest first page', strong >= pageSize(5), `${strong} strong cards, ${pageSize(5)} in a page at 5 columns`)

  // ten years: the strong part never clumps, and the rest stays mixed (a pair only where nothing else was left)
  let strongPairs = 0, restPairs = 0
  for (let d = dayNumber(morning); d < dayNumber(morning) + 3650; d++) {
    const o = dailyOrder(ROWS, d), cut = o.findIndex((r, k) => k >= LEAD && !isStrong(r))
    for (let k = 1; k < o.length; k++) if (o[k].board === o[k - 1].board) { if (k < cut) strongPairs++; else restPairs++ }
  }
  assert('daily-order: over ten years the strong part of the order never puts two from one board together', !strongPairs, `${strongPairs} pairs`)
  assert('daily-order: over ten years the rest of the order never puts two from one board together', !restPairs, `${restPairs} pairs`)

  // pinned, so a change to the deal (which moves everyone's order) is a decision, not an accident
  const pinned = slugs(dailyOrder(ROWS, 20800).slice(0, 6))
  assert('daily-order: the deal is pinned (day 20800 opens on these six)', pinned === 'fitness-rings,fitness,henry-sleep,settings,lv-crest,ui-select', pinned)
  // the whole deal, card for card, on a made-up deck that card changes don't touch: the faster deal (#650) deals exactly
  // what the first one did. A change to LEAD_POOL or the strong lists moves it too; then repin it on purpose
  const counts: Record<string, number> = { components: 9, mosaic: 3, faces: 6, levels: 4, henry: 2, motion: 40, desk: 12, pond: 5, lock: 1 }
  const deck = [...Object.entries(LEAD_POOL).flatMap(([board, s]) => s.map(slug => ({ slug, board }))), ...Object.entries(counts).flatMap(([board, n]) => Array.from({ length: n }, (_, i) => ({ slug: `${board}-${i}`, board })))]
  const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16) }
  const dealt = fnv(Array.from({ length: 30 }, (_, d) => slugs(dailyOrder(deck, d))).join('\n'))
  assert('daily-order: 30 days of a fixed deck deal the pinned order, card for card', dealt === 'b0f066c1', dealt)

  // the fixed order is what a search, a tag, a probe and the build see
  assert('daily-order: the fixed order still opens on the still row and the quality-bar cards', slugs(ORDERED.slice(0, FEATURED.length)) === FEATURED.join())
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/daily-order.ts')) {
  const { assert, done } = checker('daily-order')
  await dailyOrderChecks(assert)
  done('daily-order: all checks passed')
}
