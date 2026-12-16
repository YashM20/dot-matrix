/**
 * The site's three views and MAKE's four modes, and their URLs (docs/UX-PLAN.md §4.1). Pure and DOM-free,
 * so `scripts/verify.ts` checks every old link in Node. Canonical: EXPLORE is `/` for ALL, every card in one grid
 * (its filters ride along as `?tag=&q=`, #315; it was BROWSE at `/browse/`, #182), and the board path for one board
 * (`/light/`, the first board too), and a category's path for its page (`/ui-kit/`, #724); MAKE is `?make` (the editor; `=compose|code|draw` open it on that tool, a DOTS
 * program keeps `&p=`, a frame or document link `&d=`), ABOUT is `/about/`. Old links (`?about` among them) resolve
 * through `TAB_ALIASES`, `?board=`, `boardAliases`, a bare `?p=`, and `/browse/` (ALL; its old `?in=<board>` opens that board).
 */
import { boardIds, resolveBoardId } from '../widgets/manifest'
import { ABOUT_PATH, boardFromPath, boardPath, categoryFromPath } from './paths'
import { categoryById } from '../widgets/categories'
import { widgetRoute, type WidgetRoute } from './routes'
import { flag } from './flags'
import { BROWSE_PARAMS } from './browse'

export const VIEWS = ['EXPLORE', 'MAKE', 'ABOUT'] as const
export type View = typeof VIEWS[number]
export const MODES = ['TUNE', 'COMPOSE', 'CODE', 'DRAW'] as const
export type Mode = typeof MODES[number]
/**
 * MAKE is one editor (docs/EDITOR-PLAN.md); a mode is only where it opens: TUNE = assets + design,
 * COMPOSE = layers, CODE = the code tool (a `&p=` program imported), DRAW = the draw tool.
 */
export const MODE_LINES: Record<Mode, string> = { TUNE: 'the editor: presets and their look', COMPOSE: 'the editor: layers and animation', CODE: 'the editor: write a field program', DRAW: 'the editor: paint dots' }
/** A view, or a MAKE mode (which means MAKE in that mode): what the palette, shell and command layer navigate to. */
export type Place = View | Mode
export const PLACES = ['EXPLORE', ...MODES, 'ABOUT'] as const

/** Every name a view has had: the old `?tab=` values (GALLERY was the henry board, LOG the changelog, BROWSE is ALL). */
export const TAB_ALIASES: Readonly<Record<string, Place>> = {
  boards: 'EXPLORE', gallery: 'EXPLORE', workspace: 'TUNE', studio: 'COMPOSE', dots: 'CODE', draw: 'DRAW', log: 'ABOUT',
  explore: 'EXPLORE', browse: 'EXPLORE', all: 'EXPLORE', make: 'MAKE', about: 'ABOUT', tune: 'TUNE', compose: 'COMPOSE', code: 'CODE',
}
/** Names that mean EXPLORE's ALL (every card) rather than a board. */
export const ALL_NAMES: readonly string[] = ['browse', 'all']
/** The board GALLERY repeated. */
export const GALLERY_BOARD = 'henry'
/** A place by any of its names, old or new, any case. */
export const placeFromName = (name: string): Place | undefined => TAB_ALIASES[name.trim().toLowerCase()]

/**
 * `all`: EXPLORE shows every card (ALL, on `/`) instead of `board`, which then keeps the board the picker opens on.
 * `widget`: the single-widget page (`/widget/<key>/`, `/<uid>`, the old `?card=`; src/site/routes.ts), shown over EXPLORE.
 * `category`: EXPLORE shows that category's page (`/<category>/`, #724) instead of `board`, which is then its first board.
 */
export interface ViewState { view: View; mode: Mode; board: string; all: boolean; category?: string; card?: string; widget?: WidgetRoute; essay?: boolean; legal?: 'privacy' | 'terms' }
export const isMode = (s: string): s is Mode => (MODES as readonly string[]).includes(s)
/** False for MAKE and its modes while the `make` flag is off (src/site/flags.ts): nothing offers them then. */
export const placeOpen = (p: Place): boolean => (p !== 'MAKE' && !isMode(p)) || flag('make')
/** A place as view + mode (a mode means MAKE in it; any other place keeps `mode`). */
export const placeView = (p: Place, mode: Mode = 'TUNE'): { view: View; mode: Mode } => isMode(p) ? { view: 'MAKE', mode: p } : { view: p, mode }

/** The view a URL names (first render, Back / Forward). `card` = the one-card page, `essay` / `legal` = redirect to
 * that static page (`/privacy`, `/terms`: vercel.json rewrites them, this catches any server that falls back to the SPA).
 * `retiredBoard`: the board a retired card lived on (`removedCardBoard`, src/widgets/removed.ts). App passes it once that
 * list has loaded; without it a retired card's link names a widget page. */
export function viewFromUrl(search: string, pathname: string, mode: Mode = 'TUNE', retiredBoard?: (key: string) => string | undefined): ViewState {
  const q = new URLSearchParams(search), tab = (q.get('tab') ?? '').toLowerCase(), b = resolveBoardId(q.get('board') ?? '')
  const make = (q.get('make') ?? '').toUpperCase(), legal = /^\/(privacy|terms)\/?$/.exec(pathname)?.[1] as ViewState['legal']
  // ABOUT is `/about/`; `/about` and the older `?about` open it too (vercel.json redirects both to `/about/`)
  const browse = /^\/browse\/?$/i.test(pathname)
  const place: Place = q.has('about') || /^\/about\/?$/i.test(pathname) ? 'ABOUT' : isMode(make) ? make : q.has('make') ? 'MAKE' : browse ? 'EXPLORE' : placeFromName(tab) ?? (q.get('p') ? 'CODE' : 'EXPLORE')
  // BROWSE's old board filter (`/browse/?in=metro`) is that board now
  const inBoard = resolveBoardId((q.get('in') ?? '').trim().toLowerCase()), filtered = boardIds.includes(inBoard) ? inBoard : undefined
  // a widget page needs a widget-shaped path or ?card=; a MAKE / ABOUT link that also carries ?card= opens that view.
  // A retired card's link (#364) opens the board it lived on instead.
  const route = place === 'EXPLORE' ? widgetRoute(pathname, search) : undefined, retired = route && !route.scope ? retiredBoard?.(route.key) : undefined
  const widget = retired ? undefined : route
  const named = retired ?? (boardIds.includes(b) ? b : tab === 'gallery' ? GALLERY_BOARD : filtered ?? (browse || ALL_NAMES.includes(tab) ? undefined : boardFromPath(pathname)))
  // a category's page (#724): its path names no board, so `board` is the category's first
  const category = named || browse || widget ? undefined : categoryFromPath(pathname)
  const board = named ?? (category ? categoryById(category)!.boards[0] : boardIds[0]), all = !named && !category
  return {
    ...placeView(place, mode), board, all, ...(category && { category }),
    ...(q.get('card') && !retired && { card: q.get('card')! }), ...(tab === 'essay' && { essay: true }), ...(legal && { legal }),
    ...(widget && { widget }),
  }
}

/** The view an in-app link names (the changelog's `?make=code`, `/departures/`), from the site root: a query-only link
 * read on `/about/` would otherwise stay on ABOUT (#41). */
export function linkView(href: string, mode: Mode = 'TUNE'): ViewState {
  const u = new URL(href, 'https://site.invalid/')
  return viewFromUrl(u.search, u.pathname, mode)
}

/** The canonical path + query for a view; params that aren't about the view (`?skin`, `?worker`, …) stay. */
export function urlForView(v: Pick<ViewState, 'view' | 'mode' | 'board' | 'all' | 'category'>, search: string, pathname: string): string {
  const q = new URLSearchParams(search)
  for (const k of ['tab', 'board', 'make', 'about', 'card', 'in']) q.delete(k)
  const all = v.view === 'EXPLORE' && v.all
  if (!all) for (const k of BROWSE_PARAMS) q.delete(k) // the filters are ALL's alone
  if (v.view !== 'MAKE' || v.mode !== 'CODE') q.delete('p')
  if (v.view !== 'MAKE') q.delete('d') // a frame / document link (`?make&d=`, the editor's E5) is MAKE's alone
  const one = v.view === 'EXPLORE' && !all && !v.category // one board on screen
  if (!one || v.board !== 'pond') q.delete('day') // the pond's day (X1), the pond's alone
  if (!one || v.board !== 'kinetic') q.delete('word') // the kinetic board's word (#129), its alone
  // the editor's default way in (TUNE) is plain `?make`
  const head = v.view === 'MAKE' ? (v.mode === 'TUNE' ? 'make' : `make=${v.mode.toLowerCase()}`) : ''
  const query = [head, q.toString()].filter(Boolean).join('&')
  if (v.view === 'ABOUT') return ABOUT_PATH + (query ? `?${query}` : '') // its own page, whatever board is behind it
  // ALL keeps `/` (or `/index.html`); a board is its own path, the first board's too. MAKE keeps its board's path,
  // except the first board's off a board path, which stays `/`. Any other path (a widget page's, `/browse/`, an unknown
  // `/nope/`) is written back as `/`.
  const home = /^\/(index\.html)?$/.test(pathname) ? pathname : '/'
  const path = v.view === 'EXPLORE' ? (all ? home : v.category ? `/${v.category}/` : boardPath(v.board))
    : v.board === boardIds[0] && boardFromPath(pathname) === undefined ? home : boardPath(v.board)
  return path + (query ? `?${query}` : '')
}

/** Same place: the view, its mode (MAKE only), and ALL, the category or the board (EXPLORE). */
type Spot = Pick<ViewState, 'view' | 'mode' | 'board' | 'all' | 'category'>
export const sameView = (a: Spot, b: Spot) =>
  a.view === b.view && (a.view !== 'EXPLORE' || (a.all === b.all && a.category === b.category && (a.all || !!a.category || a.board === b.board))) && (a.view !== 'MAKE' || a.mode === b.mode)
