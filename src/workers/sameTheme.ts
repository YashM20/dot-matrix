import type { ThemeTokens } from '../engine/types'

/**
 * Each worker message brings a fresh copy of the theme, and the sampler's caches (palette, repeat frames) key on the
 * theme object: hand back the last copy while every value matches, so those caches hit from one frame to the next.
 */
let lastTheme: ThemeTokens | undefined
export function sameTheme(t: ThemeTokens): ThemeTokens {
  // a structured clone carries own enumerable keys only, so these are the theme's keys
  const l = lastTheme, keys = Object.keys(t) as (keyof ThemeTokens)[]
  if (l && keys.length === Object.keys(l).length && keys.every(k => l[k] === t[k])) return l
  return (lastTheme = t)
}
