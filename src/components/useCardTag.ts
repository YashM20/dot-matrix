/**
 * The one tag a card shows (src/widgets/fresh.ts `shownTag`): NEW or UPDATED from the release data, else TRENDING
 * while the live list holds it (#690, src/site/trending.ts). The list can arrive after the first render, so the tag
 * follows it. A server render (none today) would see no TRENDING.
 */
import { useSyncExternalStore } from 'react'
import { shownTag, type ShownTag } from '../widgets/fresh'
import { subscribeTrending, trendingCards } from '../site/trending'

const NONE: readonly string[] = []
export const useTrending = (): readonly string[] => useSyncExternalStore(subscribeTrending, trendingCards, () => NONE)
export const useCardTag = (slug: string): ShownTag | undefined => shownTag(slug, useTrending())
