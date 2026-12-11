import type { ThemeTokens } from '../engine/types'

/**
 * Each worker message brings a fresh copy of the theme, and the sampler's caches (palette, repeat frames) key on the
 * theme object: hand back the last copy while every value matches, so those caches hit from one frame to the next.
 */
let lastTheme: ThemeTokens | undefined
export function sameTheme(t: ThemeTokens): ThemeTokens {
  const l = lastTheme as Record<string, unknown> | undefined, n = t as unknown as Record<string, unknown>, keys = Object.keys(n)
  if (l && keys.length === Object.keys(l).length && keys.every(k => l[k] === n[k])) return lastTheme!
  return (lastTheme = t)
}
