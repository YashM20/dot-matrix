/**
 * The board view's chunk (`BoardPage`, ./Board.tsx) as `BoardView` loads it (#785), the way ALL's and the card page's
 * load (./browse/chunk.ts, ./widget/chunk.ts): one import, kept, and the component once it has landed. A failed import
 * is forgotten, so the next try fetches again. First-load code: it imports nothing of the board's but types.
 */
import type { BoardPage } from './Board'

/** Total exit window for a view of cards: the last card on the diagonal finishes by then. */
export const VIEW_EXIT_MS = 420

let loaded: typeof BoardPage | null = null, loading: Promise<typeof BoardPage> | null = null

/** The board view, or null until its chunk has landed. */
export const boardPageLoaded = () => loaded
/** Load the board view's chunk (once). */
export const loadBoardPage = () => (loading ??= import('./Board').then(m => (loaded = m.BoardPage), (e: unknown) => { loading = null; throw e }))
