/**
 * Tiny fuzzy matcher for the palette: the query's characters must appear in order (case-insensitive).
 * Score favours consecutive runs, word starts and an early first hit; returns the matched indexes
 * so the list can highlight them.
 */
export interface Match { score: number; hits: number[] }

const isStart = (s: string, i: number) => i === 0 || /[\s\-_/·(—.]/.test(s[i - 1]) || (s[i - 1] === s[i - 1].toLowerCase() && s[i] !== s[i].toLowerCase())

export function fuzzy(query: string, text: string): Match | null {
  const q = query.trim().toLowerCase()
  if (!q) return { score: 0, hits: [] }
  const t = text.toLowerCase()
  // a plain substring always wins over a scattered match
  const at = t.indexOf(q)
  if (at >= 0) return { score: 1000 - at + (isStart(text, at) ? 200 : 0) - text.length * .1, hits: Array.from({ length: q.length }, (_, i) => at + i) }
  const hits: number[] = []
  let score = 0, prev = -2, j = 0
  for (let i = 0; i < t.length && j < q.length; i++) {
    if (q[j] === ' ') { j++; i--; continue }
    if (t[i] !== q[j]) continue
    score += 10 + (i === prev + 1 ? 15 : 0) + (isStart(text, i) ? 12 : 0) - Math.min(8, i * .2)
    hits.push(i); prev = i; j++
  }
  while (j < q.length && q[j] === ' ') j++
  return j === q.length ? { score: score - text.length * .1, hits } : null
}

/**
 * Rank `items` by the best match over their `text`, an optional `alias` (scored like the text but never shown, so not
 * highlighted: a board's internal title, #682) and optional `keywords` (matched, a step lower, not highlighted).
 */
export function rank<T extends { text: string; alias?: string; keywords?: string; boost?: number }>(items: T[], query: string, limit = 50): { item: T; hits: number[] }[] {
  if (!query.trim()) return items.slice(0, limit).map(item => ({ item, hits: [] }))
  const out: { item: T; hits: number[]; score: number }[] = []
  for (const item of items) {
    const m = fuzzy(query, item.text), a = item.alias ? fuzzy(query, item.alias) : null, k = item.keywords ? fuzzy(query, item.keywords) : null
    const hidden = Math.max(a?.score ?? -Infinity, k ? k.score - 50 : -Infinity)
    const best = m && m.score >= hidden ? m : hidden > -Infinity ? { score: hidden, hits: [] } : null
    if (best) out.push({ item, hits: best.hits, score: best.score + (item.boost ?? 0) })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

/**
 * Ranked rows gathered under their group heading (#682): a group sits where its best row ranked, and rows keep their
 * rank order inside it. The top hit stays first, so Enter still runs what it ran before.
 */
export function byGroup<T extends { item: { group: string } }>(rows: T[]): T[] {
  const groups = new Map<string, T[]>()
  for (const r of rows) {
    const g = groups.get(r.item.group)
    if (g) g.push(r); else groups.set(r.item.group, [r])
  }
  return [...groups.values()].flat()
}
