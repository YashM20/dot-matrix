/**
 * Board sources a card page subscribes to as well (X1): the pond's day (`?day=`, the opt-in age), the light hub and the
 * world feeds. Plain module: the card page (src/components/widget/WidgetPage.tsx) and the build's first frame
 * (scripts/site/built-frame.ts, #794) read the same list.
 */
import type { Source } from './source'

const PAGE_SOURCES = new Set(['pond-day', 'light', 'iss', 'quakes'])

/** The sources of a board that its card pages subscribe to. */
export const pageSources = (sources: readonly Source[] | undefined): Source[] => sources?.filter(s => PAGE_SOURCES.has(s.id)) ?? []
