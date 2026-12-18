/**
 * Typed key copies between a card spec and its preset (`build.ts`, `export.ts`). The checker sees each value's type, so
 * a key whose type differs on the two sides fails to compile instead of slipping through a cast.
 */

/** The flags a spec and its preset carry under the same name and type. */
export const CARRIED_KEYS = ['live', 'clock', 'burst', 'chrome', 'label', 'bleed', 'media'] as const

/** The keys of `o` in `keys` order, skipping undefined ones, so the result never holds `key: undefined`. */
export function pickDefined<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {}
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k]
  return out
}
