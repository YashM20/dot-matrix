/**
 * The board view's chunk (./Board.tsx) as `BoardView` loads it (#785), the way ALL's and the card page's load
 * (./browse/chunk.ts, ./widget/chunk.ts): one import, kept, and the module once it has landed. A failed import is
 * forgotten, so the next try fetches again. First-load code: it imports nothing of the board's but types.
 */
import { loadBoard } from '../widgets/manifest'

/** Total exit window for a view of cards: the last card on the diagonal finishes by then. */
export const VIEW_EXIT_MS = 420

type BoardChunk = typeof import('./Board')
let loaded: BoardChunk | null = null, loading: Promise<BoardChunk> | null = null

/** The board view's module, or null until its chunk has landed. */
export const boardChunk = () => loaded
/** Load the board view's chunk (once). */
export const loadBoardPage = () => (loading ??= import('./Board').then(m => (loaded = m), (e: unknown) => { loading = null; throw e }))
/**
 * Everything board `id`'s page draws its first frame with: the view's chunk and the board's side by side, then the
 * view's other parts. One set of requests however often it is called (`loadBoard` keeps its promise, a failed one too).
 * Rejects only when the view's own chunk fails.
 */
export const startBoard = (id: string): Promise<unknown> => {
  void loadBoard(id).catch(() => {})
  return loadBoardPage().then(m => m.boardReady(id))
}
