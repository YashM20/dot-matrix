/**
 * ALL's chunk (./Browse.tsx) as `BrowseView` loads it (#650): one import, kept, and the component once it has landed.
 * A failed import is forgotten, so the next try fetches again. First-load code: it imports nothing of ALL's but types.
 */
import type { Browse } from './Browse'

let loaded: typeof Browse | null = null, loading: Promise<typeof Browse> | null = null

/** ALL's component, or null until its chunk has landed. */
export const browseLoaded = () => loaded
/** Load ALL's chunk (once). */
export const loadBrowse = () => (loading ??= import('./Browse').then(m => (loaded = m.Browse), (e: unknown) => { loading = null; throw e }))
/** Start ALL's chunk now (App calls it at load when the address is ALL's). Quiet: the view itself reports a failure. */
export const startBrowse = () => { loadBrowse().catch(() => {}) }
