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

export interface Ranked<T> { item: T; hits: number[]; score: number }

/**
 * Rank `items` by the best match over their `text`, an optional `alias` (scored like the text but never shown, so not
 * highlighted: a board's internal title, #682) and optional `keywords` (matched, a step lower, not highlighted).
 */
export function rank<T extends { text: string; alias?: string; keywords?: string; boost?: number }>(items: T[], query: string, limit = 50): Ranked<T>[] {
  if (!query.trim()) return items.slice(0, limit).map(item => ({ item, hits: [], score: 0 }))
  const out: { item: T; hits: number[]; score: number }[] = []
  for (const item of items) {
    const m = fuzzy(query, item.text), a = item.alias ? fuzzy(query, item.alias) : null, k = item.keywords ? fuzzy(query, item.keywords) : null
    const hidden = Math.max(a?.score ?? -Infinity, k ? k.score - 50 : -Infinity)
    const best = m && m.score >= hidden ? m : hidden > -Infinity ? { score: hidden, hits: [] } : null
    if (best) out.push({ item, hits: best.hits, score: best.score + (item.boost ?? 0) })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** The trailing section for weak matches (#682). */
export const WEAK = 'More'
/** A match under this share of the top hit's score is weak: a scattered subsequence (tens of points) next to a
 * substring hit (a thousand and more), e.g. "dash" spread over the card names in a board's keywords. */
export const WEAK_SHARE = .5

/**
 * Ranked rows gathered under their group heading (#682): a group sits where its best row ranked, and rows keep their
 * rank order inside it. Weak matches (under `WEAK_SHARE` of the top score) leave their groups for one trailing
 * section, `WEAK`, in rank order, so they never sit above a strong row of another group. The top hit stays first, so
 * Enter still runs what it ran before; every ranked row is still listed.
 */
export function byGroup<T extends { item: { group: string } }>(rows: (T & { score: number })[]): (T & { score: number; section: string })[] {
  const top = rows[0]?.score ?? 0, groups = new Map<string, (T & { score: number; section: string })[]>(), weak: (T & { score: number; section: string })[] = []
  for (const r of rows) {
    if (top > 0 && r.score < top * WEAK_SHARE) { weak.push({ ...r, section: WEAK }); continue }
    const g = groups.get(r.item.group), row = { ...r, section: r.item.group }
    if (g) g.push(row); else groups.set(r.item.group, [row])
  }
  return [...[...groups.values()].flat(), ...weak]
}
