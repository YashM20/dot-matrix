/**
 * The site's page paths: which board or category a path names, and the address bar. First-load code, so it holds no
 * titles or descriptions: those are in ./meta.ts and ./place-meta.ts, which load when a visitor moves (./show-meta.ts, #785).
 */
import { boardIds, boardMeta, resolveBoardId } from '../widgets/manifest'
import { categoryIds, resolveCategoryId } from '../widgets/categories'
import { replaceUrl } from './safe-url'
import { push as pushEntry } from './history'

/** ABOUT's own page (`/about/`; `/about` and the old `/?about` redirect there). */
export const ABOUT_PATH = '/about/'

/** A board's page path; an unknown id is the home page's. */
export const boardPath = (id: string): string => (boardMeta(id) ? `/${id}/` : '/')

/** The board a path like `/light/` names, if any. */
export function boardFromPath(path: string): string | undefined {
  const seg = path.split('/').filter(Boolean)[0], id = seg && resolveBoardId(seg)
  return id && boardIds.includes(id) ? id : undefined
}

/** The category a path like `/ui-kit/` names (#724), if any; an old category id resolves. */
export function categoryFromPath(path: string): string | undefined {
  const seg = path.split('/').filter(Boolean), id = seg.length === 1 ? resolveCategoryId(seg[0]) : undefined
  return id && categoryIds.includes(id) ? id : undefined
}

/**
 * Keep the address bar on the view, so a copied link opens it and Back / Forward walk the views
 * (docs/UX-PLAN.md U0, U3). `pathAndQuery` is the view's canonical URL (`urlForView` in `./views`: the
 * board path, `?make=<mode>`, `/about/`; other params stay). `push` adds a history entry; otherwise it
 * only replaces (the first render, or an older URL form of the same view).
 */
export function syncUrl(pathAndQuery: string, push: boolean) {
  const next = pathAndQuery + location.hash
  if (next === location.pathname + location.search + location.hash) return
  if (push) pushEntry(next); else replaceUrl(next)
}
