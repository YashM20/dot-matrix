/**
 * The board view's chunk (./Board.tsx) as `BoardView` loads it (#785), the way ALL's and the card page's load
 * (./browse/chunk.ts, ./widget/chunk.ts): one import, kept, and the module once it has landed. A failed import is
 * forgotten, so the next try fetches again. First-load code: it imports nothing of the board's but types.
 */
import { FAILED_HOLD_MS, loadBoard } from '../widgets/manifest'
import { marked } from '../site/settled'
import { reloadForStaleChunk } from '../site/stale-deploy'

/** Total exit window for a view of cards: the last card on the diagonal finishes by then. */
export const VIEW_EXIT_MS = 420

type BoardChunk = typeof import('./Board')
let loaded: BoardChunk | null = null, loading: Promise<BoardChunk> | null = null

/** The board view's module, or null until its chunk has landed. */
export const boardChunk = () => loaded
/** Load the board view's chunk (once). */
export const loadBoardPage = () => (loading ??= import('./Board').then(m => (loaded = m), (e: unknown) => { loading = null; throw e }))
const starts = new Map<string, Promise<unknown>>()
/** A start with nothing left to wait for: the view and the board's parts came in on intent. */
const IN = Object.assign(Promise.resolve(), { status: 'fulfilled', value: undefined })
/**
 * Everything board `id`'s page draws its first frame with: the view's chunk and the board's side by side, then the
 * view's other parts. One promise a board, so `BoardView` can suspend on it and App can start it at load. It rejects
 * only when the view's own chunk fails: a stale tab reloads once, and the failure is held as a board's is, so a
 * re-render fetches nothing.
 */
export function startBoard(id: string): Promise<unknown> {
  let p = starts.get(id)
  if (!p && loaded?.boardIn(id)) starts.set(id, p = IN)
  if (!p) {
    void loadBoard(id).catch(() => {})
    p = marked(loadBoardPage().then(m => m.boardReady(id)))
    p.catch(() => { reloadForStaleChunk(); setTimeout(() => starts.delete(id), FAILED_HOLD_MS) })
    starts.set(id, p)
  }
  return p
}
