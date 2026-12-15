/**
 * The card page's chunk (./WidgetPage.tsx) as `WidgetPageView` loads it (#752), the way ALL's loads (../browse/chunk.ts):
 * one import, kept, and the component once it has landed. A failed import is forgotten, so the next try fetches
 * again. First-load code (src/site/prefetch.ts starts it on intent): it imports nothing of the page's but types.
 */
import type { WidgetPage } from './WidgetPage'

let loaded: typeof WidgetPage | null = null, loading: Promise<typeof WidgetPage> | null = null

/** The card page's component, or null until its chunk has landed. */
export const widgetPageLoaded = () => loaded
/** Load the card page's chunk (once). */
export const loadWidgetPage = () => (loading ??= import('./WidgetPage').then(m => (loaded = m.WidgetPage), (e: unknown) => { loading = null; throw e }))
