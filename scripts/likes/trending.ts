/**
 * TRENDING checks (#690): the per-day like buckets and the top-cards read, against the in-memory store (no network,
 * no secrets). One check per rule:
 *  - a like adds 1 to today's bucket, which expires 9 days after its day starts; an unlike takes 1 from today's only,
 *    never below 0; burst-held likes, program likes and likes a limit refused write nothing there;
 *  - the read sums the last 7 UTC days, keeps cards with at least 3 likes, at most 4, most liked first (ties by uid),
 *    current widgets only;
 *  - the route answers `{ t: [uid] }`, cached 10 minutes at the CDN with stale-while-revalidate, refuses a query or a
 *    write before the store, and is a 404 with likes off;
 *  - the build's own server (scripts/site/serve.ts) answers it too, so Lighthouse sees no console error (#804).
 *
 *   pnpm exec tsx scripts/likes/trending.ts     (also part of `pnpm verify`)
 */
import { K, TREND_KEEP_DAYS } from '../../api/_lib/ledger'
import { topTrending, TREND_MIN, TREND_TOP } from '../../api/_lib/trending'
import { EXAMPLES } from '../../src/components/dwitter/examples'
import { checker, type Assert } from '../lib/check'
import { READS } from '../site/serve'
import { Browser, call, jsonOf, T0, world, type World } from './harness'

const DAY0 = Math.floor(T0 / 864e5)
const bucket = async (w: World, d: number) => {
  const [h] = await w.store.read([['HGETALL', K.trend(d)]]) as string[][]
  const o: Record<string, number> = {}
  for (let i = 0; i + 1 < h.length; i += 2) o[h[i]] = Number(h[i + 1])
  return o
}
/** `n` Once likes on `item` from `n` networks (a Once like is one per network per item). */
const likes = async (w: World, item: string, n: number, net = 0) => { for (let i = 0; i < n; i++) await new Browser(w, `10.${net}.${i}.1`).like(item) }
const read = async (w: World) => (await jsonOf(await call(w, 'trending'))).t as string[] | undefined

export async function trendingChecks(assert: Assert) {
  const uids = [...(await import('../../api/_lib/gen/site.mjs')).WIDGET_UIDS], [A, B, C, D, E] = uids, item = (u: string) => `w:${u}`

  // the bucket: a like adds 1 today, with the key set to expire 9 days after its day starts
  {
    const w = world(), b = new Browser(w)
    await b.remember(); await b.like(item(A))
    const [ttl] = await w.store.read([['TTL', K.trend(DAY0)]]) as number[]
    const want = (DAY0 + TREND_KEEP_DAYS) * 86400 - T0 / 1000
    assert('trending: a like adds 1 to today\'s bucket, which expires 9 days after its UTC day starts', (await bucket(w, DAY0))[item(A)] === 1 && ttl === want, `ttl ${ttl} want ${want}`)
    await b.like(item(A))
    assert('trending: a repeat like ("already liked") adds nothing', (await bucket(w, DAY0))[item(A)] === 1)
    await b.like(item(A), false)
    assert('trending: an unlike takes 1 from today\'s bucket (the field goes, never 0 or below)', !(item(A) in (await bucket(w, DAY0))))
  }

  // the unlike floor: a like yesterday, an unlike today, leaves yesterday alone and today at nothing
  {
    const w = world(), b = new Browser(w)
    await b.remember(); await b.like(item(A)); await likes(w, item(B), 1)
    w.advance(24)
    await b.like(item(A), false)
    const y = await bucket(w, DAY0), t = await bucket(w, DAY0 + 1)
    assert('trending: an unlike takes from today only and never goes below 0 (yesterday keeps its like)', y[item(A)] === 1 && !(item(A) in t) && !Object.values(t).some(n => n < 0), `${JSON.stringify(y)} / ${JSON.stringify(t)}`)
    // like again inside the restore window: back on today's bucket
    await b.like(item(A))
    assert('trending: liking again after an unlike adds to today', (await bucket(w, DAY0 + 1))[item(A)] === 1)
  }

  // what never counts: burst-held likes, programs, likes a limit refused
  {
    const w = world()
    await likes(w, item(A), 20)
    const late = new Browser(w, '192.0.2.200'); await late.like(item(A))
    assert('trending: a like held as part of a burst never reaches the bucket (20 counted, the 21st not)', (await bucket(w, DAY0))[item(A)] === 20)
    await late.like(item(A), false)
    assert('trending: unliking a burst-held like takes nothing from the bucket', (await bucket(w, DAY0))[item(A)] === 20)
    await new Browser(w, '192.0.2.201').likeProgram(EXAMPLES[0])
    assert('trending: a program like writes no bucket field (TRENDING is cards only)', Object.keys(await bucket(w, DAY0)).every(k => k.startsWith('w:')))
    const site = world({ LIKE_LIMITS: 'site=3' }), codes: number[] = []
    for (let i = 0; i < 4; i++) codes.push((await new Browser(site, `172.16.${i}.1`).like(item(B))).status)
    assert('trending: the bucket holds only likes past every limit (site cap 3: the 4th like is refused and adds nothing)', codes.join(',') === '200,200,200,503' && (await bucket(site, DAY0))[item(B)] === 3, codes.join(','))
  }

  // the read: window, threshold, top 4, order
  {
    const w = world()
    await likes(w, item(E), 9, 1) // 8 days before the read: outside the window
    w.advance(24 * 2)
    await likes(w, item(A), 3, 2) // 6 days before the read: inside
    w.advance(24 * 6)
    await likes(w, item(B), 5, 3); await likes(w, item(C), 4, 4); await likes(w, item(D), 2, 5)
    const t = await read(w)
    assert('trending: the read sums the last 7 UTC days (a card liked 8 days ago drops out) and keeps cards with at least 3 likes', JSON.stringify(t) === JSON.stringify([B, C, A]), JSON.stringify(t))
    w.advance(24 * 2)
    const gone = await w.store.read([['EXISTS', K.trend(DAY0)]]) as number[]
    assert('trending: a day\'s bucket is gone 9 days after its day starts', gone[0] === 0)
  }
  {
    const set = new Set(uids.slice(0, 6)), days = [{ [item(uids[0])]: '2', [item(uids[1])]: '9', 'p:abc': '50' }, { [item(uids[0])]: '2', [item(uids[2])]: '5', [item(uids[3])]: '5', [item(uids[4])]: '3', [item(uids[5])]: '3' }, { 'w:zzzzzzz9': '40', [item(uids[1])]: '-3' }]
    const top = topTrending(days, set), tie = [uids[2], uids[3]].sort()
    assert(`trending: at most ${TREND_TOP} cards, most liked first, ties by uid; programs, unknown cards and junk counts are ignored`, JSON.stringify(top) === JSON.stringify([uids[1], ...tie, uids[0]]), JSON.stringify(top))
    assert(`trending: a card needs at least ${TREND_MIN} likes in the window`, topTrending([{ [item(A)]: '2' }], new Set([A])).length === 0 && topTrending([{ [item(A)]: '1' }, { [item(A)]: '2' }], new Set([A]))[0] === A)
  }

  // the route
  {
    const w = world()
    const r = await call(w, 'trending'), body = await jsonOf(r), cc = r.headers.get('cache-control') ?? ''
    assert('trending: the route answers { t: [] } with nothing liked, cached 10 minutes at the CDN with stale-while-revalidate, no cookie', r.status === 200 && Array.isArray(body.t) && !(body.t as unknown[]).length && /s-maxage=600/.test(cc) && /stale-while-revalidate/.test(cc) && !r.headers.get('set-cookie'), cc)
    assert('trending: the server Lighthouse audits a build on answers the read as the route does with nothing liked (#804)', READS['/api/likes/trending'] === JSON.stringify({ t: body.t }), READS['/api/likes/trending'])
    const before = w.store.calls
    const bad = [await call(w, 'trending', { path: '/api/likes/trending?x=1' }), await call(w, 'trending', { method: 'POST', body: {} })]
    assert('trending: a query string or a write is refused before the store', bad.every(x => x.status >= 400) && w.store.calls === before, bad.map(x => x.status).join(','))
    assert('trending: with likes off the route is a 404', (await call(null, 'trending')).status === 404)
    const cost = w.store.calls; await read(w)
    assert('trending: an uncached read costs 10 store commands (budget, due likes, 7 days, the charge)', w.store.calls - cost === 10, String(w.store.calls - cost))
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/likes/trending.ts')) {
  const { assert, done } = checker('trending')
  await trendingChecks(assert)
  done('all trending checks passed')
}
