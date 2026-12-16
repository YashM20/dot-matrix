/**
 * Marks a promise as done the way React's own `use()` does (`status`, `value`), so a first `use()` of one that has
 * already settled reads it at once. Unmarked, `use()` suspends for it anyway, and React holds the reveal until 300 ms
 * after the fallback showed (#785). Calling `use()` only while a promise is pending is no way round that: React logs an
 * error when a render that suspended resumes without it. First-load code, kept tiny.
 */
export function marked<T>(p: Promise<T>): Promise<T> {
  p.then(value => { Object.assign(p, { status: 'fulfilled', value }) }, () => {})
  return p
}
