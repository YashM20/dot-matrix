/**
 * TRENDING (#690): the few cards with the most likes over the last 7 days, from `GET /api/likes/trending`
 * (api/_lib/trending.ts). The site chrome tags them like NEW and UPDATED (one tag per card, NEW and UPDATED first),
 * never the cards' pixels, so goldens and builds never see a live count.
 *
 * The list is card slugs, at most 4. `localStorage['dot480:trending']` keeps the last one (`{ at, t }`) for up to
 * `MAX_AGE_MS`, so a page shows it at once and offline; with nothing kept, or a list too old, no card is tagged.
 * The read runs once per page load, after the page has settled and gone idle (`startTrending`), from its own small
 * chunk (./trendingLoad.ts), so it is never in the first load's way. A failed read keeps the last list.
 * Probes seed the list the same way a visit keeps it: `localStorage` before the page loads (never the URL).
 * First-load code, kept tiny and DOM-light (the Node checks import it).
 */
import { onSettled } from './settle'

export const TRENDING_KEY = 'dot480:trending'
/** How long a kept list is shown without a fresh read. */
export const MAX_AGE_MS = 36 * 3600_000
const MAX = 4, SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/
const EMPTY: readonly string[] = []

/** The kept list from its stored text at `now`; empty when missing, broken, too old or from the future. */
export function parseTrending(raw: string | null, now: number): readonly string[] {
  try {
    const o = JSON.parse(raw ?? 'null') as { at?: unknown; t?: unknown } | null
    if (!o || typeof o.at !== 'number' || !Array.isArray(o.t) || now - o.at > MAX_AGE_MS || o.at > now + 60_000) return EMPTY
    const t = o.t.filter((s): s is string => typeof s === 'string' && SLUG.test(s)).slice(0, MAX)
    return t.length ? t : EMPTY
  } catch { return EMPTY }
}

const stored = () => { try { return localStorage.getItem(TRENDING_KEY) } catch { return null } }
let list: readonly string[] | undefined
const current = (): readonly string[] => (list ??= typeof localStorage === 'undefined' ? EMPTY : parseTrending(stored(), Date.now()))
const listeners = new Set<() => void>()
const show = (next: readonly string[]) => {
  const cur = current()
  if (next.length === cur.length && next.every((s, i) => s === cur[i])) return
  list = next
  listeners.forEach(l => l())
}

/** The trending card slugs now (a stable array between changes, for `useSyncExternalStore`). */
export const trendingCards = (): readonly string[] => current()
export const subscribeTrending = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** A fresh list from the API: kept with the time, and shown. */
export function setTrending(slugs: readonly string[], now = Date.now()) {
  const t = slugs.filter(s => SLUG.test(s)).slice(0, MAX)
  try { localStorage.setItem(TRENDING_KEY, JSON.stringify({ at: now, t })) } catch { /* private mode: this page only */ }
  show(t.length ? t : EMPTY)
}

/** Read the list once the page has settled and gone idle, while `enabled()` (the likes flag); returns the cleanup. */
export function startTrending(enabled: () => boolean): () => void {
  let id: number | undefined, t: number | undefined
  const go = () => {
    if (!enabled()) return show(EMPTY)
    void import('./trendingLoad').then(m => m.loadTrending(), () => {})
  }
  const off = onSettled(() => {
    const w = window as Window & { requestIdleCallback?: Window['requestIdleCallback'] }
    if (w.requestIdleCallback) id = w.requestIdleCallback(go, { timeout: 4000 }); else t = window.setTimeout(go, 1500)
  })
  // another tab read a newer list
  const sync = (e: StorageEvent) => { if (e.key === TRENDING_KEY || e.key === null) show(parseTrending(stored(), Date.now())) }
  window.addEventListener('storage', sync)
  return () => { off(); if (id !== undefined) window.cancelIdleCallback(id); window.clearTimeout(t); window.removeEventListener('storage', sync) }
}
