/**
 * TRENDING (#690): the cards with the most likes over the last `TREND_DAYS` UTC days, read from the per-day hashes a
 * like writes (`lk:t:<day>`, `./ledger.ts`). At most `TREND_TOP` cards, each with at least `TREND_MIN` likes in the
 * window, most liked first (ties by uid, so the list is stable). Only current widgets: a removed card drops out.
 * The counts never leave the server; the route answers the uids only.
 */
import { day, K, TREND_DAYS } from './ledger.js'
import { countRead, type Deps } from './likes.js'
import { hashOf, int } from './store.js'

export const TREND_TOP = 4, TREND_MIN = 3

/** The top uids from the day hashes (`w:<uid>` → likes that day), in any order of days. */
export function topTrending(days: readonly Record<string, string>[], uids: ReadonlySet<string>, top = TREND_TOP, min = TREND_MIN): string[] {
  const sum = new Map<string, number>()
  for (const h of days) for (const [item, n] of Object.entries(h)) {
    const uid = item.startsWith('w:') ? item.slice(2) : ''
    if (uids.has(uid) && int(n) > 0) sum.set(uid, (sum.get(uid) ?? 0) + int(n))
  }
  return [...sum].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, top).map(([uid]) => uid)
}

/** The trending uids now: one cached count read of the window's day hashes. */
export async function trending(d: Deps): Promise<string[] | 'paused'> {
  const today = day(Math.floor(d.now() / 1000))
  const r = await countRead(d, Array.from({ length: TREND_DAYS }, (_, i) => ['HGETALL', K.trend(today - i)]))
  return r === 'paused' ? r : topTrending(r.map(hashOf), d.site.widgetUids)
}
