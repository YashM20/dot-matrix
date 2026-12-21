/**
 * Cold-load route boot (#794): resolves the initial view once, handles static-page handoffs (`?tab=essay`, `/privacy`,
 * `/terms`), and starts the page's lazy chunks right before React mounts (`src/main.tsx`), outside module evaluation.
 */
import { startBoard } from '../components/boardChunk'
import { startBrowse } from '../components/browse/chunk'
import { prefetchBoard } from '../widgets/manifest'
import { flag } from './flags'
import { prefetchCardPage } from './prefetch'
import { replace } from './safe-url'
import { holdSettle } from './settle'
import { viewFromUrl, type Mode, type ViewState } from './views'

/** Deep links resolved through `viewFromUrl`, with MAKE gated behind its release flag. */
export const urlView = (mode?: Mode): ViewState => {
  const v = viewFromUrl(location.search, location.pathname, mode)
  return v.view === 'MAKE' && !flag('make') ? { ...v, view: 'EXPLORE' as const } : v
}

let retired: Promise<typeof import('../widgets/removed') | null> | undefined
let bootAt = '', bootView: ViewState | undefined

/** The view resolved during `bootApp()` when the URL still matches, else a fresh `urlView()`. */
export const readBootView = (): ViewState => (bootView && bootAt === location.pathname + location.search ? bootView : urlView())

/** The pending retired-card lookup started by `bootApp()`, if any. */
export const retiredLookup = () => retired
export const clearRetired = () => { retired = undefined }

/**
 * Starts the current route's lazy chunks and holds idle work on a prebuilt card page (#617). Returns true when a
 * static-page handoff redirected away and React should not mount.
 */
export function bootApp(): boolean {
  const v = (bootView = urlView())
  bootAt = location.pathname + location.search
  // ?tab=essay, /privacy, /terms: those are their own pages (blog.html, privacy.html, terms.html); keep theme params
  if (v.essay || v.legal) {
    const keep = location.search.match(/\b(theme|scheme|accent)=[^&]*/g)
    replace(`${v.legal ? `/${v.legal}.html` : '/blog/dot-matrix-essay/'}${keep ? `?${keep.join('&')}` : ''}${location.hash}`)
    return true
  }
  const hint = document.querySelector<HTMLMetaElement>('meta[name="dot480:widget"]')?.dataset.board
  if (v.widget) {
    if (hint) { prefetchBoard(hint); holdSettle() } else { retired = import('../widgets/removed').catch(() => null); void prefetchCardPage() }
  } else if (v.view === 'EXPLORE') {
    // ALL's chunk starts with the page on `/`, beside the entry, so the grid renders as soon as it lands (#650), and a
    // board's page starts the board view, the board and its parts (#785); the view shows a chunk that fails
    if (v.all) startBrowse(); else if (!v.category) startBoard(v.board).catch(() => {})
  }
  return false
}
