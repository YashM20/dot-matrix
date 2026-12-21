/**
 * Card tags (#498): NEW for a card a recent release added, UPDATED for one it reworked. The site chrome shows them (a
 * board's card rows, ALL and its NEW and UPDATED filters, the card page's eyebrow, the palette), never the card's own
 * pixels, so goldens don't see them.
 *
 * Data: ./freshReleases.ts, the release that added each card and the release of its last visible rework, by card slug.
 * Releases before 0.19 have no lines: their cards get no tag.
 *
 * Rule: a tag shows while its release is the current release, the one before it, or newer than both (cards on main
 * that a release hasn't published yet). The floor is worked out at build time from the release list in
 * src/changelog.ts (vite.config.ts defines `__TAG_SINCE__`), so tags expire on their own: no dates in the client and
 * nothing to clean up. NEW wins over UPDATED. The build ships only the releases that still tag (`liveReleases`).
 */
import { ADDED, UPDATED } from './freshReleases.ts'

export type CardTag = 'new' | 'updated'
/** Every tag a card can show: NEW and UPDATED from here, TRENDING from likes (#690, src/site/trending.ts). */
export type ShownTag = CardTag | 'trending'
/** What a tag says on screen, and to a screen reader after the card's name ("Crest, new"). */
export const TAG_TEXT: Readonly<Record<ShownTag, string>> = { new: 'NEW', updated: 'UPDATED', trending: 'TRENDING' }
/** The one tag a card shows: NEW, then UPDATED, then TRENDING when `trending` (the live list) holds it. */
export const shownTag = (slug: string, trending: readonly string[], since?: string): ShownTag | undefined =>
  cardTag(slug, since) ?? (trending.includes(slug) ? 'trending' : undefined)

/** `'0.19'` → `[0, 19]`, so 0.9 sorts before 0.19. */
const parts = (v: string) => v.split('.').map(Number)
/** < 0 when release `a` is older than `b`. */
export function compareVersions(a: string, b: string): number {
  const x = parts(a), y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d }
  return 0
}
/** The oldest release whose cards still carry a tag: the one before the current release (newest first in `versions`). */
export const tagSince = (versions: readonly string[]): string => versions[1] ?? versions[0] ?? '0'

declare const __TAG_SINCE__: string | undefined
/** The build's floor; outside a Vite build (Node checks) every listed release counts. */
export const TAG_SINCE: string = typeof __TAG_SINCE__ === 'string' ? __TAG_SINCE__ : '0'

type Lists = Readonly<Record<string, readonly string[]>>
/** The lists a build at floor `since` can still show a tag from: older releases' tags have expired (vite.config.ts `freshData`). */
export const liveReleases = (lists: Lists, since: string): Lists => Object.fromEntries(Object.entries(lists).filter(([v]) => compareVersions(v, since) >= 0))

const releaseOf = (lists: Lists) => {
  const out = new Map<string, string>()
  for (const [v, slugs] of Object.entries(lists)) for (const s of slugs) if (!out.has(s) || compareVersions(v, out.get(s)!) > 0) out.set(s, v)
  return out
}
let added: Map<string, string> | undefined, updated: Map<string, string> | undefined
const addedMap = () => (added ??= releaseOf(ADDED))
const updatedMap = () => (updated ??= releaseOf(UPDATED))
/** The release that added `slug`, and the release of its last rework (the checks read these). */
export const addedIn = (slug: string) => addedMap().get(slug)
export const updatedIn = (slug: string) => updatedMap().get(slug)
/** Every slug with a release line (the checks hold each to a real card). */
export const taggedSlugs = (): string[] => [...new Set([...addedMap().keys(), ...updatedMap().keys()])]

/** The card's tag at floor `since` (the build's by default), or undefined. NEW wins over UPDATED. */
export function cardTag(slug: string, since: string = TAG_SINCE): CardTag | undefined {
  const a = addedMap().get(slug), u = updatedMap().get(slug)
  if (a && compareVersions(a, since) >= 0) return 'new'
  if (u && compareVersions(u, since) >= 0) return 'updated'
}
