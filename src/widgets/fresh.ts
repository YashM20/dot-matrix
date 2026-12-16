/**
 * Card tags (#498): NEW for a card a recent release added, UPDATED for one it reworked. The site chrome shows them (a
 * board's card rows, ALL and its NEW and UPDATED filters, the card page's eyebrow, the palette), never the card's own
 * pixels, so goldens don't see them.
 *
 * Data: the release that added each card and the release of its last visible rework, by card slug. Every release adds
 * a line here for the cards it touches (changes/README.md, docs/CHECKPOINTS.md).
 * Releases before 0.19 have no lines: their cards get no tag.
 *
 * Rule: a tag shows while its release is the current release, the one before it, or newer than both (cards on main
 * that a release hasn't published yet). The floor is worked out at build time from the release list in
 * src/changelog.ts (vite.config.ts defines `__TAG_SINCE__`), so tags expire on their own: no dates in the client and
 * nothing to clean up. NEW wins over UPDATED. Small and in the first load (a few bytes per card), no chunk of its own.
 */

/** Cards each release added. */
const ADDED: Readonly<Record<string, readonly string[]>> = {
  '0.20': ['arc-knock', 'arc-hopline', 'arc-poise', 'lv-crest', 'world-iss', 'world-quakes', 'world-daynight', 'tree-timelines', 'frames-rain', 'frames-city'],
  '0.21': ['frames-crossing', 'xray-belt', 'optics-finder', 'kt-crowd', 'world-trail', 'arc-pinball'],
  '0.22': ['desk-printer', 'lv-lock', 'lift', 'chart-galton', 'phys-tunnel', 'light-sector', 'live-aurora'],
  '0.23': ['desk-calc', 'desk-label', 'pond-waterfall', 'mirror-pond', 'ui-range', 'ui-select', 'ui-date', 'face-grump', 'face-bobble', 'mo-voice', 'lv-stack', 'lv-lander', 'chart-sankey', 'pond-maple', 'pond-maple-mono', 'desk-typewriter'],
}
/** Cards each release reworked on screen (their goldens moved in a board refinement PR). */
const UPDATED: Readonly<Record<string, readonly string[]>> = {
  '0.19': [
    'camera', 'departures', 'line-map', 'service', 'ev-charge', 'codex-usage', 'mini-game', 'vision-camera',
    'ride', 'henry-bear', 'design-review', 'memo', 'system-menu', 'notifications', 'apps', 'ir-ripple', 'ir-dial',
    'cinema-sundown', 'light-torch', 'light-orb', 'light-on-air', 'light-gloss', 'light-emissive', 'light-metal', 'light-fabric',
    'lv-scores', 'lock-notify', 'lock-idle', 'mirror-shadow', 'gpu-plasma', 'gpu-starfield', 'phys-splash', 'phys-flag',
    'phys-jelly', 'phys-pit', 'scope-wave', 'scope-spectrum', 'scope-mic', 'heal-xray', 'pond-koi', 'pond-fireflies',
    'pond-murmur', 'pond-marble', 'fr-julia', 'fr-trap', 'fr-flame', 'sc-twist', 'sc-posts', 'sc-chain', 'kt-flap',
    'kt-melt', 'kt-scramble', 'kt-wave', 'kt-magnet', 'kt-shatter', 'face-calm', 'face-curious', 'face-sleepy', 'mo-pull', 'mo-send',
  ],
  '0.22': ['lv-crest', 'xray-belt', 'kt-crowd', 'phys-flag', 'kt-flap'],
  '0.23': ['light-on-air', 'sq-ascii', 'watch-steps', 'watch-faces'],
}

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

const releaseOf = (lists: Readonly<Record<string, readonly string[]>>) => {
  const out = new Map<string, string>()
  for (const [v, slugs] of Object.entries(lists)) for (const s of slugs) if (!out.has(s) || compareVersions(v, out.get(s)!) > 0) out.set(s, v)
  return out
}
const added = releaseOf(ADDED), updated = releaseOf(UPDATED)
/** The release that added `slug`, and the release of its last rework (the checks read these). */
export const addedIn = (slug: string) => added.get(slug)
export const updatedIn = (slug: string) => updated.get(slug)
/** Every slug with a release line (the checks hold each to a real card). */
export const taggedSlugs = (): string[] => [...new Set([...added.keys(), ...updated.keys()])]

/** The card's tag at floor `since` (the build's by default), or undefined. NEW wins over UPDATED. */
export function cardTag(slug: string, since: string = TAG_SINCE): CardTag | undefined {
  const a = added.get(slug), u = updated.get(slug)
  if (a && compareVersions(a, since) >= 0) return 'new'
  if (u && compareVersions(u, since) >= 0) return 'updated'
}
