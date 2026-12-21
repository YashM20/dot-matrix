/**
 * A whole number with its thousands grouped by commas, as `n.toLocaleString('en')` writes it (12,345). Not through
 * `toLocaleString`: its first call on a page loads Chrome's number-format data, a ~10 ms task (about 40 ms at 4x CPU)
 * that sat inside the card page's facts table render (#794, as for workshop-frost's months, #781).
 */
export function grouped(n: number): string {
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return n < 0 && Math.round(n) !== 0 ? `-${s}` : s
}
