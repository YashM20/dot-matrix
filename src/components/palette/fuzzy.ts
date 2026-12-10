/**
 * Tiny fuzzy matcher for the palette: the query's characters must appear in order (case-insensitive).
 * Score favours consecutive runs, word starts and an early first hit; returns the matched indexes
 * so the list can highlight them.
 */
export interface Match { score: number; hits: number[] }

/** Fast word-start boundary check (equivalent to /[\s\-_/·(—.]/ or camelCase boundary, without regex overhead). */
function isStart(s: string, i: number): boolean {
  if (i === 0) return true
  const p = s.charCodeAt(i - 1)
  if (p <= 32 || p === 45 || p === 95 || p === 47 || p === 183 || p === 40 || p === 8212 || p === 46) return true
  const c = s.charCodeAt(i)
  return p >= 97 && p <= 122 && c >= 65 && c <= 90
}

function matchLower(q: string, text: string, t: string): Match | null {
  // a plain substring always wins over a scattered match
  const at = t.indexOf(q)
  if (at >= 0) {
    const hits = new Array<number>(q.length)
    for (let i = 0; i < q.length; i++) hits[i] = at + i
    return { score: 1000 - at + (isStart(text, at) ? 200 : 0) - text.length * .1, hits }
  }
  const hits: number[] = []
  let score = 0, prev = -2, j = 0
  for (let i = 0; i < t.length && j < q.length; i++) {
    if (q.charCodeAt(j) === 32) { j++; i--; continue }
    if (t.charCodeAt(i) !== q.charCodeAt(j)) continue
    score += 10 + (i === prev + 1 ? 15 : 0) + (isStart(text, i) ? 12 : 0) - Math.min(8, i * .2)
    hits.push(i); prev = i; j++
  }
  while (j < q.length && q.charCodeAt(j) === 32) j++
  return j === q.length ? { score: score - text.length * .1, hits } : null
}

export function fuzzy(query: string, text: string): Match | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 0, hits: [] }
  return matchLower(q, text, text.toLowerCase())
}

const EMPTY_HITS: number[] = []

/** Rank `items` by the best match over their `text` (and optional `keywords`, matched but not highlighted).
 *  Items may supply pre-lowercased `textLow` / `keyLow` to avoid lowercasing the whole index on every keystroke. */
export function rank<T extends { text: string; keywords?: string; textLow?: string; keyLow?: string; boost?: number }>(items: readonly T[], query: string, limit = 50): { item: T; hits: number[] }[] {
  const q = query.trim().toLowerCase()
  if (!q) return items.slice(0, limit).map(item => ({ item, hits: EMPTY_HITS }))
  const out: { item: T; hits: number[]; score: number }[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const m = matchLower(q, item.text, item.textLow ?? item.text.toLowerCase())
    const k = item.keywords ? matchLower(q, item.keywords, item.keyLow ?? item.keywords.toLowerCase()) : null
    const best = m && (!k || m.score >= k.score - 50) ? m : k ? { score: k.score - 50, hits: EMPTY_HITS } : null
    if (best) out.push({ item, hits: best.hits, score: best.score + (item.boost ?? 0) })
  }
  out.sort((a, b) => b.score - a.score)
  if (out.length > limit) out.length = limit
  return out
}
