/**
 * The shell's two bars: the top bar (brand, place name, view tabs, DISPLAY, theme, the tool dock's slot, search) and
 * the phone's bottom tab bar. App owns the view state and passes it in; styles are in chrome.css and mobile/.
 */
import { startTransition, useEffect, useState, type KeyboardEvent } from 'react'
import { useRoving } from '../../hooks/useRoving'
import { ChevronDownIcon, CommandMenuIcon } from '../../components/icons'
import { SkinSwitcher } from '../../components/skins/SkinSwitcher'
import { ThemeButton } from '../../components/theme/ThemeButton'
import { useXR } from '../../components/xray/store'
import { boardLabel, liveBoards } from '../../widgets/manifest'
import { categoryById } from '../../widgets/categories'
import { requestLayer, wakeLayer } from '../layer'
import { useFlag } from '../useFlag'
import { urlForView, VIEWS, type Mode, type View } from '../views'
import { scrollBehavior } from '../motion'
import { inPlace } from '../inPlace'
import { intent, prefetchAbout } from '../prefetch'
import { onSettled } from '../settle'
import { glyphOf, PHONE_BARS, startsWhole, type BarHides } from './barParts'

const WAKE = { onPointerEnter: wakeLayer, onFocus: wakeLayer, onPointerDown: wakeLayer }

let whole = false
const screenNow = () => typeof matchMedia === 'undefined' ? null : matchMedia(PHONE_BARS).matches ? 'phone' : 'desktop'
/**
 * Which bar parts to leave out of this render, those this screen hides: 'phone', 'desktop', or none (#794). The page's
 * first commit is its longest task on a cold load, and React makes every node in it, seen or not. So the first commit
 * leaves out what this screen hides, and the rest comes in after the next paint (a task queued from a rAF callback
 * runs after that frame's paint), in a transition React splits into short tasks. Right after the commit, it held back
 * a fast phone's first paint by 10 to 25 ms. Hidden parts take no room, so nothing moves; from then on every bar
 * renders whole.
 * A bar this screen hides nothing of (`hides`: the tab bar on a phone) renders whole at once, with no second render.
 * The rest waits for the page to settle as well (../settle.ts): on a cold card page that is once its card and its
 * text are up, so the second render stays off the card's path (8 ms at 4x CPU on a phone). Other pages settle at once.
 */
function useBarsLater(hides: BarHides = 'both'): 'phone' | 'desktop' | null {
  'use no memo'
  const [all, setAll] = useState(() => startsWhole(screenNow(), hides, whole))
  useEffect(() => {
    if (all) return
    let f = 0, t = 0
    const off = onSettled(() => { f = requestAnimationFrame(() => { t = window.setTimeout(() => startTransition(() => { whole = true; setAll(true) })) }) })
    return () => { off(); cancelAnimationFrame(f); clearTimeout(t) }
  }, [all])
  return all ? null : screenNow()
}
/** The views on offer: MAKE only while its flag is on. */
const useViews = (): readonly View[] => useFlag('make') ? VIEWS : VIEWS.filter(v => v !== 'MAKE')

/**
 * A view's URL (#540), the one a plain click on it writes (`urlForView` from the site root), so the view links carry it:
 * crawlable, and a modifier click opens the same page in a new tab. EXPLORE is ALL (`/`) or the open board's page, MAKE
 * `?make` on its board's path, ABOUT `/about/`.
 */
const hrefOf = (view: View, mode: Mode, board: string, all: boolean) => urlForView({ view, mode, board, all }, '', '/')

/**
 * The views as a row of real tabs that are also links (`hrefOf`): ← → Home End move and pick, the selected one is the
 * only tab stop, and Space picks like Enter (a link alone answers Enter only). A plain click opens the view in place.
 */
function Tabs({ label, items, value, onPick, className, href }: { label: string; items: readonly View[]; value: View; onPick: (t: View) => void; className: string; href: (t: View) => string }) {
  'use no memo' // first-load bytes: it renders on its own state and a move, and builds a few links (#785)
  const onRove = useRoving({ items: '[role=tab]', pick: true })
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === ' ' && (e.target as HTMLElement).getAttribute('role') === 'tab') { e.preventDefault(); (e.target as HTMLElement).click() } else onRove(e)
  }
  return <div className={className} role="tablist" aria-label={label} onKeyDown={onKey}>{items.map(t => <a key={t} href={href(t)} role="tab" id={`tab-${t}`} aria-selected={value === t} tabIndex={value === t ? 0 : -1} className={value === t ? 'selected' : ''} onClick={inPlace(() => onPick(t))} {...(t === 'ABOUT' ? intent(prefetchAbout) : undefined)}>{t}</a>)}</div>
}

/**
 * The tool dock's place in the top bar, held from first paint: a hidden, inert copy with the same buttons, so the real
 * dock (CommandLayer portals it in once the page is idle) takes the room it left and the bar doesn't jump (#198).
 */
/** Matches the real command button's shortcut hint width before CommandLayer portals in, without loading keys.ts. */
const GHOST_KBD = typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.userAgent) ? '\u2318K' : 'Ctrl K'

function DockGhost() {
  'use no memo'
  const xray = useFlag('xray')
  return <div className="pal-dock dock-ghost" aria-hidden="true" inert>{xray && <button type="button">X-RAY</button>}<button type="button">TIME</button><button type="button"><span className="glyph-mark"><CommandMenuIcon /></span><kbd className="dock-kbd">{GHOST_KBD}</kbd></button>{/* help (#35): reuses the same 16 px mark so first load carries no second icon */}<button type="button"><span className="glyph-mark"><CommandMenuIcon /></span></button></div>
}

/**
 * A 5×5 dot glyph for the tab bar: chrome, drawn as dots like everything else ('1' = a dot). Two paths, not 25 circles:
 * the bars' glyphs were about 125 of the shell's first DOM nodes on a phone, each one a node React makes in the page's
 * longest task (#794). The dots don't touch, so one path per tone paints the same.
 */
function Glyph({ rows }: { rows: string }) {
  'use no memo' // first-load bytes: its paths are cached by glyphOf, so memo slots buy nothing (#794)
  const [on, off] = glyphOf(rows)
  return <svg className="glyph" viewBox="0 0 5 5" aria-hidden="true"><path d={off} /><path className="on" d={on} /></svg>
}
const GLYPHS: Record<View | 'TOOLS' | 'SEARCH', string> = {
  EXPLORE: '11011 11011 00000 11011 11011',
  MAKE: '00100 00100 11111 00100 00100',
  ABOUT: '00100 00000 00100 00100 00100',
  TOOLS: '10001 01010 00100 01010 10001',
  SEARCH: '11111 00000 10111 00000 10110',
}
const toTop = () => window.scrollTo({ top: 0, behavior: scrollBehavior() })

/** The place's name in the top bar: MAKE, ALL, the board's label, or the view. */
/** The place's name in the phone's top bar: ALL, a category page's label (#724), the board's, or the view's. */
const placeTitle = (view: View, all: boolean, board: string, category?: string) => view === 'MAKE' ? 'MAKE' : view === 'EXPLORE' ? (all ? 'ALL' : categoryById(category ?? '')?.label ?? boardLabel(board)) : view

interface TopBarProps { view: View; mode: Mode; all: boolean; board: string; category?: string; onView: (v: View) => void; onBoards: () => void }
export function TopBar({ view, mode, all, board, category, onView, onBoards }: TopBarProps) {
  'use no memo'
  const views = useViews(), lab = useFlag('lab'), title = placeTitle(view, all, board, category)
  const later = useBarsLater(), phone = later === 'phone', desk = later === 'desktop'
  return <header className="topbar">
    {/* the start: the brand, and LIVE DATA (red means live: only while a board streams real data) beside it, so the end
        keeps its width on a live board and the nav doesn't move (src/site/bar/bar-layout.css, #577) */}
    <div className="bar-start">
      <a className="brand" href="/" aria-label="MATRIX home"><i className="mark" aria-hidden="true" />MATRIX</a>
      {view === 'EXPLORE' && !all && liveBoards.includes(board) && <div className="live"><i className="status-dot status-dot--live" aria-hidden="true"/> LIVE DATA</div>}
    </div>
    {/* phones: the place's name (on EXPLORE it opens every board) and search; the tab bar holds the views */}
    {desk ? null : view === 'EXPLORE'
      ? <button type="button" className="topbar-place" aria-haspopup="dialog" aria-label={`Board: ${title}. All boards`} onClick={onBoards}>{title} <span className="glyph-mark" aria-hidden="true"><ChevronDownIcon /></span></button>
      : <span className="topbar-place">{title}</span>}
    {/* one evenly spaced group: the views, then the lab and the blog (their own pages: lab.html, blog.html) */}
    {!phone && <div className="topbar-nav">
      <Tabs className="view-tabs" label="Views" items={views} value={view} onPick={onView} href={v => hrefOf(v, mode, board, all)} />
      {lab && <a className="topbar-blog" href="/lab/">LAB</a>}
      <a className="topbar-blog" href="/blog/">BLOG</a>
    </div>}
    {/* the end group: one column of the shared header layout (src/site/bar/bar-layout.css, #577) */}
    <div className="bar-end">
      {!phone && <SkinSwitcher />}
      {!phone && <ThemeButton />}
      {/* the tool dock (CommandLayer portals it here on desktop); pointing at it or the search wakes the layer early (#683).
          The slot itself is always there: CommandLayer looks for it when it mounts */}
      <div className="topbar-dock" {...WAKE}>{!phone && <DockGhost />}</div>
      {!desk && <button type="button" className="topbar-search" aria-label="Command menu: search boards, cards and actions" aria-haspopup="dialog" {...WAKE} onClick={() => requestLayer('palette')}><Glyph rows={GLYPHS.SEARCH} /></button>}
    </div></header>
}

/**
 * Phones: the bottom tab bar (EXPLORE / MAKE / ABOUT, then TOOLS for the dock, the DISPLAY menu and the
 * palette). The current view is `aria-current="page"`; tapping it again goes back to the top, and on
 * EXPLORE at the top it opens every board. TOOLS carries a dot while X-ray or the time machine is on.
 * The widget page has the bar too, with no current view (`view` unset): each view leaves the card's page (EXPLORE for
 * ALL, so `all` defaults to true there). The views are links to their URLs (`hrefOf`, #540), opened in place.
 */
export function TabBar({ view, mode, board, all = true, onView, onBoards }: { view?: View; mode: Mode; board: string; all?: boolean; onView: (v: View) => void; onBoards?: () => void }) {
  'use no memo'
  const busy = useXR(s => s.global || s.on.size > 0 || s.frozen), views = useViews()
  // the tab bar is phones only: elsewhere it comes in after the first commit (useBarsLater); a phone shows all of it
  if (useBarsLater('desktop') === 'desktop') return null
  const pick = (v: View) => {
    if (v !== view) { window.scrollTo(0, 0); return onView(v) }
    if (v === 'EXPLORE' && window.scrollY < 8) onBoards?.(); else toTop()
  }
  return <nav className="tabbar" aria-label="Main">
    {views.map(v => <a key={v} href={hrefOf(v, mode, board, all)} aria-current={view === v ? 'page' : undefined} onClick={inPlace(() => pick(v))}><Glyph rows={GLYPHS[v]} /><span>{v}</span></a>)}
    <button type="button" aria-haspopup="dialog" className={busy ? 'busy' : ''} onClick={() => requestLayer('tools')}><Glyph rows={GLYPHS.TOOLS} /><span>TOOLS</span>{busy && <i className="status-dot status-dot--live tabbar-busy" aria-hidden="true" />}</button>
  </nav>
}
