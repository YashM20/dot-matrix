/**
 * The TRENDING read (#690, ./trending.ts): its own chunk, loaded once the page is idle. One GET of the CDN-cached
 * list (card uids), mapped to slugs through the catalog. No cookie goes with it. Any failure (offline, the likes API
 * off or paused, a slow answer) keeps the last list.
 */
import { catalog } from '../widgets/catalog'
import { setTrending } from './trending'

export async function loadTrending(): Promise<void> {
  try {
    const res = await fetch('/api/likes/trending', { credentials: 'omit', signal: AbortSignal.timeout(3000) })
    if (!res.ok || !/json/.test(res.headers.get('content-type') ?? '')) return
    const body = await res.json() as { t?: unknown }
    if (!Array.isArray(body.t)) return
    const slugOf = new Map(catalog.map(([slug, uid]) => [uid, slug]))
    setTrending(body.t.flatMap(u => (typeof u === 'string' && slugOf.has(u) ? [slugOf.get(u)!] : [])))
  } catch { /* keep the last list */ }
}
