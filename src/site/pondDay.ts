/**
 * The pond's day for links (#539): split from `./pondMemory.ts` so a copied link (src/components/copyLink.ts, first
 * load) can carry the day without pulling the pond memory store into first load.
 */

/** The local calendar date as YYYY-MM-DD. */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * A pond link carries its day (owner decision: `/pond/` links carry `?day=`), so a shared pond is the one the sender
 * saw: the page's own `?day=` when it has one, else today's local date. Other links pass through.
 */
export function withPondDay(url: string, pond: boolean): string {
  if (!pond) return url
  const u = new URL(url, location.href), q = new URLSearchParams(location.search).get('day')
  u.searchParams.set('day', q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : localDay())
  return u.toString()
}
