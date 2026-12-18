import { lazy, startTransition, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { flushSync } from 'react-dom'
import { BoardView } from './components/BoardView'
import { VIEW_EXIT_MS, startBoard } from './components/boardChunk'
import { LoadBoundary, LoadFailed } from './components/LoadBoundary'
import { BoardPicker } from './components/BoardPicker'
import { BrowseView } from './components/browse/BrowseView'
import { WidgetPageView } from './components/widget/WidgetPageView'
import { startBrowse } from './components/browse/chunk'
import { CloseIcon, NextIcon } from './components/icons'
import { useExitSwap } from './hooks/useExitSwap'
import { scheduleIdle, warmComponent } from './hooks/warmComponent'
import { prefetchBoard } from './widgets/manifest'
import { warmWorker } from './workers/client'
import { heavyFacts } from './components/firstFrame'
import { categoryById } from './widgets/categories'
import { prefetchBoardPage, prefetchBoardView, prefetchCardPage, watchCards } from './site/prefetch'
import { prefetching } from './site/stale-deploy'
import { widgetPath, type WidgetRoute } from './site/routes'
import { onLayerWake } from './site/layer'
import { holdSettle, onSettled } from './site/settle'
import { ABOUT_PATH, boardPath, syncUrl } from './site/paths'
import { dropMeta, showMeta } from './site/show-meta'
import { flag } from './site/flags'
import { replace } from './site/safe-url'
import { entryOrigin, keepScroll, nextOrigin, push, toTop, type Origin } from './site/history'
import { BROWSE_PARAMS } from './site/browse'
import { useFlag } from './site/useFlag'
import { dropHead } from './site/static-head'
import { SkipLink } from './site/SkipLink'
import { AmbientGate } from './site/ambient'
import { noteView } from './site/visit'
import { startTrending } from './site/trending'
import { cardTransition } from './site/viewTransition'
import { TabBar, TopBar } from './site/app/bars'
import { GALLERY_BOARD, placeFromName, placeView, linkView, sameView, urlForView, viewFromUrl, type Mode, type View } from './site/views'
// every cold page draws cards, so the card and its row ride with the entry although only lazy views use them: left to the
// bundler they became some 20 small chunks that home, a board and a card page all fetched at once anyway (#785)
import './components/DotWidget'
import './components/CardRow'
import './components/DotName'
import './hooks/useMinuteTick'
// the app's styles, then the phone styles over them: the order is the cascade, keep it
// the header mark (site/brand/mark.css) and the skip link come through src/index.css: shared modules, one stylesheet
import './site/app/chrome.css'
import './site/app/explore.css'
import './site/app/grid.css'
import './site/app/hero.css'
import './site/app/a11y.css'
import './site/app/log.css'
import './site/app/input.css'
import './site/app/dots.css'
import './site/app/xray.css'
import './site/app/tips.css'
import './site/app/palette.css'
import './site/app/pills.css'
import './site/app/raised.css'
import './site/app/tap.css'
import './site/app/skins.css'
import './site/app/ring.css'
import './site/app/views.css'
import './site/app/makers.css'
import './site/mobile/shell.css'
import './site/mobile/sheet.css'
import './site/mobile/tools.css'
import './site/mobile/phone.css'
import './site/mobile/touch.css'
import { reducedMotion } from './site/motion'

// every view but EXPLORE (and every MAKE mode) is its own chunk, fetched when it opens (first-load budget, docs/WEB-PLAN.md §1)
const later = <K extends string, P = object>(load: () => Promise<{ [k in K]: ComponentType<P> }>, name: K) => lazy(() => load().then(m => ({ default: m[name] })))
const About = later(() => import('./components/About'), 'About')
// T2: the home's touchable hero card and the footer's live number band, their own chunks, mounted once the page is idle
const home = () => import('./components/hero/home')
const HeroCard = later(home, 'HeroCard')
// not `lazy`: its fallback would land while a cold board waits, and React holds every reveal on the page until 300 ms
// after the last fallback, so the board came up that much later on a slow phone (#785)
const LiveBand = warmComponent(() => home().then(m => m.LiveBand)).Component
/** True once the page has settled (a cold card page: its card and text are up, ./site/settle.ts) and then gone idle (or
 * 2 s on): what loads after first paint mounts then. */
const useIdle = () => {
  'use no memo'
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: Window['requestIdleCallback'] }, go = () => setIdle(true)
    let id: number | undefined, t: number | undefined
    const off = onSettled(() => { if (w.requestIdleCallback) id = w.requestIdleCallback(go, { timeout: 2000 }); else t = window.setTimeout(go, 800) })
    return () => { off(); if (id !== undefined) w.cancelIdleCallback(id); window.clearTimeout(t) }
  }, [])
  return idle
}
// a lazy part whose chunk fails (offline, or a second deploy inside the stale-deploy gap) shows `fallback` in its place,
// so the page around it keeps working (docs/STATE-MACHINES.md A2); a whole view says so and offers RELOAD
const viewFailed = <section className="view-loading"><LoadFailed what="This view" /></section>
// static markup: 'use no memo' keeps the compiler's memo slots (first-load bytes) out of these two
const slot = <div className="home-hero-slot" />
// the hero is a grid area beside the intro and the picker from 1280 px (src/site/app/hero.css) and follows the grid
// below that. It sits after the picker in the DOM there too, so the Tab order reads as the eye does: the intro and the
// picker on the left, then the hero on the right, then the cards (#43)
const HERO_BESIDE = '(min-width: 1280px)'
const onHeroBeside = (cb: () => void) => { const m = window.matchMedia(HERO_BESIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
const useHeroBeside = () => useSyncExternalStore(onHeroBeside, () => window.matchMedia(HERO_BESIDE).matches, () => true)
function Hero() {
  'use no memo'
  return <div className="home-hero">{useIdle() ? <LoadBoundary fallback={slot}><Suspense fallback={slot}><HeroCard /></Suspense></LoadBoundary> : slot}</div>
}
/** The footer band: the live number, then the site line (docs/LAYOUT-THEME-PLAN.md §1c #13). */
function SiteFooter({ onAbout }: { onAbout: () => void }) {
  'use no memo'
  const idle = useIdle(), lab = useFlag('lab')
  return <footer className="bottom">
    <div className="live-band">{idle && <LoadBoundary fallback={null}><LiveBand /></LoadBoundary>}</div>
    <div className="bottom-row"><span>MATRIX · <b>EVERY PIXEL IS A DOT SAMPLED FROM A FIELD</b></span>
      <span><a href="/blog/dot-matrix-essay/">HOW IT WORKS</a> · {lab && <><a href="/lab/">LAB</a> · </>}<a href="/blog/">BLOG</a> · <a href="/about/" onClick={e => { e.preventDefault(); onAbout() }}>ABOUT</a> · <a href="https://github.com/YashM20/dot-matrix">SOURCE</a> · <a href="/privacy">PRIVACY</a> · <a href="/terms">TERMS</a></span></div>
  </footer>
}
// MAKE is one editor (docs/EDITOR-PLAN.md): frames on an infinite canvas, layers, a contextual inspector.
// The old modes (TUNE / COMPOSE / CODE / DRAW) are ways into it. Lazy: no other view loads the editor.
const Editor = lazy(() => import('./components/editor/open').then(m => m.loadEditor()).then(m => ({ default: m.Editor })))
// ALL (#315, was BROWSE #182): EXPLORE's every-card grid on `/`, filtered and windowed; its data, styles and filters
// load with it, in its own chunk. Not React.lazy: BrowseView renders it the moment the chunk lands (#650)
// a category's page (#724, `/<category>/`): its boards' cards under their headings, windowed like ALL; its own chunk
const Category = lazy(() => import('./components/browse/Category').then(m => ({ default: m.Category })))
// the single-widget page (docs/SHARE-PLAN.md §4): /widget/<slug|uid>/, /<uid>, ?card=, in its own chunk. Not React.lazy:
// WidgetPageView renders it the moment the chunk lands, so a card prefetched on intent (src/site/prefetch.ts) opens in
// the tap's own commit (#752); it reloads for a stale chunk itself, in case a prefetch was in flight
// the phone board sheet: its own chunk, fetched on the first tap (or once the command layer has mounted)
const boardSheet = warmComponent(() => import('./components/BoardSheet').then(m => m.BoardSheet))
const BoardSheet = boardSheet.Component
// x-ray / time machine / ⌘K palette / dot shell (C10): out of the first load, mounted once the page is idle
// (or on the first key press). A layer key that triggered the mount (⌘K / Ctrl-K, `, X, ?) is replayed to the
// layer once it is listening, so a quick ⌘K still opens the palette instead of being swallowed.
const commandLayer = warmComponent(() => import('./components/palette/CommandLayer').then(m => m.CommandLayer))
const CommandLayerPanel = commandLayer.Component
type CommandLayerProps = Parameters<typeof import('./components/palette/CommandLayer').CommandLayer>[0]
const layerKey = (e: KeyboardEvent) => ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === '`' || e.key === 'x' || e.key === 'X' || e.key === '?'))
/** Re-dispatches the key that mounted the layer; rendered after it, so its effect runs once the layer listens. */
function ReplayKey({ ev }: { ev: KeyboardEvent | null }) {
  useEffect(() => {
    if (!ev) return
    const target = ev.target instanceof Node && ev.target.isConnected ? ev.target : window
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ev.key, code: ev.code, ctrlKey: ev.ctrlKey, metaKey: ev.metaKey, shiftKey: ev.shiftKey, altKey: ev.altKey, bubbles: true, cancelable: true }))
  }, [ev])
  return null
}
function CommandLayer(props: CommandLayerProps) {
  const [woken, setWoken] = useState(false)
  const [pending, setPending] = useState<KeyboardEvent | null>(null)
  const ready = useIdle() || woken
  const [loaded, setLoaded] = useState(() => commandLayer.get() !== null)
  useEffect(() => {
    if (ready && loaded) return
    const go = () => setWoken(true)
    const onKey = (e: KeyboardEvent) => {
      // a bare modifier (the Shift of ?, the ⌘ of ⌘K) waits for the key it modifies, so that key is the one replayed
      if (/^(Shift|Control|Meta|Alt)$/.test(e.key)) {
        if (e.key === 'Control' || e.key === 'Meta') commandLayer.prefetch()
        return
      }
      const editing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      if (layerKey(e) && !(editing && !e.metaKey && !e.ctrlKey)) {
        if (e.metaKey || e.ctrlKey) e.preventDefault() // keep the browser's own ⌘K / Ctrl-K away
        setPending(e)
      }
      go()
    }
    window.addEventListener('keydown', onKey)
    const unwake = onLayerWake(go) // a tap on the phone tab bar's TOOLS / SEARCH
    return () => { window.removeEventListener('keydown', onKey); unwake() }
  }, [ready, loaded])
  useEffect(() => {
    if (!ready || loaded) return
    let live = true
    const load = () => {
      // a key or tap that woke the layer loads for real; the idle load is quiet (a stale deploy reloads nothing)
      void (woken ? commandLayer.warm() : prefetching(commandLayer.warm)).then(() => {
        if (!live) return
        if (woken) setLoaded(true)
        else startTransition(() => setLoaded(true))
      }, () => {})
    }
    if (woken) { load(); return () => { live = false } }
    // stagger behind Hero / LiveBand (which share useIdle) so chunk eval doesn't pile into one home-load task (#683)
    const cancel = scheduleIdle(load, 2000)
    return () => { live = false; cancel() }
  }, [ready, woken, loaded])
  // warm the phone board sheet in its own idle turn after CommandLayer mounts
  useEffect(() => {
    if (!ready || !loaded) return
    return scheduleIdle(boardSheet.prefetch, 2500)
  }, [ready, loaded])
  return ready && loaded ? <LoadBoundary fallback={null}><CommandLayerPanel {...props} /><ReplayKey ev={pending} /></LoadBoundary> : null
}
// Deep links (all resolved in src/site/views.ts): `/<board>/` or ?board=<id> opens a board, ?make=<mode> a MAKE
// mode (?make=code&p=<encoded> a shared Field IR program), /about/ the about page, /widget/<slug|uid>/ (or /<uid>,
// or the old ?card=<id>) one card on its own page; every old ?tab= still opens the view it became.
// MAKE behind its flag (src/site/flags.ts): off, a MAKE URL opens the board it names (the home board for `?make`)
const urlView = (mode?: Mode) => { const v = viewFromUrl(location.search, location.pathname, mode); return v.view === 'MAKE' && !flag('make') ? { ...v, view: 'EXPLORE' as const } : v }
// a prebuilt widget page names its board (postbuild's dot480:widget meta): fetch that chunk alongside the page's
// and hold the idle-time chunks until the card page has drawn (#617), so they don't race the card for a slow phone's link
// A card address no built page answers for (`?card=`): a retired card's link opens the board it lived on. The list loads
// only here, beside the card page's chunk, and `retired` says whether to wait for it (#785)
let retired: Promise<typeof import('./widgets/removed') | null> | undefined
// A heavy card's page (its built facts say so) also starts the sampling worker on the card now: the card's first frame
// comes from the worker (#794), and this way the worker's start and chunks load beside the page's, not after its mount
{ const v = urlView(), meta = document.querySelector<HTMLMetaElement>('meta[name="dot480:widget"]'), hint = meta?.dataset.board
  if (v.widget) {
    if (hint) { prefetchBoard(hint); holdSettle(); if (meta!.dataset.slug && !reducedMotion() && heavyFacts(meta!.dataset.facts)) warmWorker(meta!.dataset.slug) } else { retired = import('./widgets/removed').catch(() => null); void prefetchCardPage() }
  } else if (v.view === 'EXPLORE') {
    // ALL's chunk starts with the page on `/`, beside the entry, so the grid renders as soon as it lands (#650), and a
    // board's page starts the board view, the board and its parts (#785); the view shows a chunk that fails
    if (v.all) startBrowse(); else if (!v.category) startBoard(v.board).catch(() => {})
  } }
/** One line of intent above the boards (docs/UX-PLAN.md §5.1): dismissible, and it stays dismissed. */
function IntroLine() {
  'use no memo'
  const [shown, setShown] = useState(() => { try { return localStorage.getItem('dot480:intro') !== 'off' } catch { return true } })
  const xray = useFlag('xray')
  if (!shown) return null
  return <p className="intro-line">
    {/* phones show the short line (one text line, so intro + picker stay ≤ 120 px; src/site/mobile/) */}
    <span className="intro-long"><span className="intro-lead">Interfaces drawn entirely in dots: every card is a live field, sampled onto a grid.</span> <span>{xray ? <>Touch the cards, try another <b>DISPLAY</b>, or press <b>X-RAY</b> to see how one works.</> : <>Touch the cards, or try another <b>DISPLAY</b>.</>}</span></span>
    <span className="intro-short">Every card is a live dot field.</span>
    <a href="/blog/dot-matrix-essay/">HOW IT WORKS<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>
    <button type="button" aria-label="Hide this note" onClick={() => { setShown(false); try { localStorage.setItem('dot480:intro', 'off') } catch { /* private mode */ } }}><span className="glyph-mark"><CloseIcon /></span></button>
  </p>
}
interface PlaceViewProps {
  /** The place on screen (a view or a MAKE mode) and its board, `*` for ALL, `@<id>` for a category: they trail the
   * state during the exit swap. */
  place: string; shownBoard: string; leaving: boolean
  board: string; all: boolean; category?: string; mode: Mode
  onPick: (id: string) => void; onPickAll: () => void; onPickCategory: (id: string) => void; onSheet: () => void
  onOpen: (slug: string) => void; onOpenInCategory: (slug: string) => void; onExit: () => void
  /** An in-app link (the changelog's), opened in place. */
  onGo: (href: string) => void
}
/** The place on screen inside its load boundary: EXPLORE (ALL or one board), ABOUT, or MAKE's editor. */
function PlaceView({ place, shownBoard, leaving, board, all, category, mode, onPick, onPickAll, onPickCategory, onSheet, onOpen, onOpenInCategory, onExit, onGo }: PlaceViewProps) {
  const shownAll = shownBoard === '*', shownCategory = shownBoard.startsWith('@') ? shownBoard.slice(1) : undefined, heroBeside = useHeroBeside()
  const toBoard = (id: string) => { window.scrollTo(0, 0); onPick(id) }
  return <LoadBoundary key={place} fallback={viewFailed}>
    <Suspense fallback={<section className="view-loading" aria-busy="true" />}>
    {place === 'EXPLORE' ? (
      <section className={`boards-view${shownAll ? ' boards-view--hero' : ''}`} role="tabpanel" aria-labelledby="tab-EXPLORE">
        <IntroLine />
        <BoardPicker board={board} all={all} category={category} onPick={onPick} onPickAll={onPickAll} onPickCategory={onPickCategory} onSheet={onSheet} />
        {shownAll && heroBeside && <Hero />}
        {shownAll
          ? <BrowseView onOpen={onOpen} cardPath={widgetPath} onBoard={toBoard} />
          : shownCategory ? <Category key={shownCategory} id={shownCategory} onOpen={onOpenInCategory} cardPath={widgetPath} onBoard={toBoard} onCategory={onPickCategory} />
          : <BoardView id={shownBoard} board={board} leaving={leaving} onPick={onPick} />}
        {shownAll && !heroBeside && <Hero />}
      </section>
    ) : place === 'ABOUT' ? (
      <section className="about-view" role="tabpanel" aria-labelledby="tab-ABOUT"><About onGo={onGo} /></section>
    ) : (
      // MAKE: one editor; `mode` (any old ?make= / ?tab= name) only picks its starting tool and panels
      <section className="make-view" role="tabpanel" aria-labelledby="tab-MAKE">
        <Suspense fallback={<div className="view-loading" aria-busy="true" style={{ minHeight: 'calc(100svh - 120px)' }}>Loading the editor…</div>}>
          <Editor mode={mode} onExit={onExit} />
        </Suspense>
      </section>
    )}
    </Suspense>
  </LoadBoundary>
}
// ?tab=essay, /privacy, /terms: those are their own pages (the essay is a post on the blog, blog.html; privacy.html and
// terms.html; each a separate Vite entry);
// the visit's theme params (?theme= / ?scheme= / ?accent=) go along, the pages' boot script reads them too
const handoff = urlView()
if (handoff.essay || handoff.legal) {
  const keep = location.search.match(/\b(theme|scheme|accent)=[^&]*/g)
  replace(`${handoff.legal ? `/${handoff.legal}.html` : '/blog/dot-matrix-essay/'}${keep ? `?${keep.join('&')}` : ''}${location.hash}`)
}

export default function App() {
  const [view, setView] = useState<View>(() => urlView().view)
  const [mode, setMode] = useState<Mode>(() => urlView().mode)
  const [board, setBoard] = useState(() => urlView().board)
  // EXPLORE's ALL (every card, on `/`), a category's page (#724), or the board above
  const [all, setAll] = useState(() => urlView().all)
  const [category, setCategory] = useState<string | undefined>(() => urlView().category)
  const [widget, setWidget] = useState<WidgetRoute | undefined>(() => urlView().widget)
  const [boards, setBoards] = useState(false) // the phone board sheet
  const [asking, setAsking] = useState(!!retired)
  useEffect(() => { void retired?.then(m => {
    retired = undefined
    const v = viewFromUrl(location.search, location.pathname, undefined, m?.removedCardBoard)
    if (!v.widget) { setBoard(v.board); setAll(v.all); setWidget(undefined) }
    setAsking(false)
  }) }, [])
  // MAKE is a tool, not a page to index
  useEffect(() => {
    let el = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (view !== 'MAKE') { el?.remove(); return }
    if (!el) { el = document.createElement('meta'); el.name = 'robots'; document.head.append(el) }
    el.content = 'noindex'
  }, [view])
  // per-view <title>, description and OG tags (crawlers get the same from the prebuilt dist/<board>/index.html),
  // and the address bar: moving to another view is a history entry; the first render, and a URL that already
  // names this view in an older form (a remix's ?tab=dots&p=…), are only normalised in place
  const first = useRef(true), lastView = useRef(view)
  useEffect(() => {
    if (widget) return dropMeta() // the widget page keeps its own URL and meta
    const want = { view, mode, board, all, category }, url = urlForView(want, location.search, location.pathname)
    // the home page (`/`, ALL) and MAKE keep the site's own title and canonical; ABOUT, a category and a board have their own
    showMeta(view === 'ABOUT' ? ABOUT_PATH : view !== 'EXPLORE' || all ? '/' : category ? `/${category}/` : boardPath(board))
    const moved = !first.current && !sameView(urlView(mode), want)
    syncUrl(url, moved)
    // a new view starts at the top (Back and Forward put an entry's own scroll back: src/site/history.ts); a board
    // switch inside EXPLORE scrolls where its own control says
    if (moved && view !== lastView.current) window.scrollTo(0, 0)
    first.current = false; lastView.current = view
  }, [view, mode, board, all, category, widget])
  // a card page's static rail (scripts/site/rail-html.ts, #617) leaves with the card page, even before that page drew
  useLayoutEffect(() => { if (!widget) document.querySelector('.dot-rail')?.remove() }, [widget])
  // what this tab has opened, in memory, for DESK's printer receipt (#464)
  useEffect(() => noteView(view === 'EXPLORE' && !all && !category ? board : undefined, widget?.key), [view, board, all, category, widget])
  // TRENDING (#690): one read of the week's most liked cards, once the page is idle (src/site/trending.ts)
  useEffect(() => startTrending(() => flag('likes')), [])
  // board ⇄ widget page (Back / Forward, a card's OPEN) as a view transition: the card's frame flies (X1, #18)
  const shownWidget = useRef(widget)
  useEffect(() => { shownWidget.current = widget })
  // a card's OPEN (any link to a card page), or a rest or touch on the card itself, fetches the card page on intent
  useEffect(watchCards, [])
  // a card's page goes back to its board in one commit (the card flies home), so the board view is in by then (#785)
  const onCard = !!widget
  useEffect(() => onCard ? onSettled(() => { scheduleIdle(prefetchBoardView, 2500) }) : undefined, [onCard])
  const swapping = useRef(false)
  useEffect(() => keepScroll(() => swapping.current), [])
  useEffect(() => {
    const onPop = () => {
      const v = urlView(), was = shownWidget.current
      const apply = () => { setView(v.view); setBoard(v.board); setAll(v.all); setCategory(v.category); setWidget(v.widget); if (v.view === 'MAKE') setMode(v.mode) }
      const slug = !v.widget !== !was ? (v.widget ?? was)?.key : undefined
      // ALL and a category page (or a view with no cards) mount their cards on frames, which a transition's update can't wait for (#693)
      if (slug) cardTransition(slug, apply, flushSync, !v.widget, !v.widget && (v.all || !!v.category)); else apply()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  /** A view or MAKE mode by any name it has had (palette, shell, command layer: old tab names too). */
  const go = (name: string) => {
    const p = placeFromName(name)
    if (!p) return
    const v = placeView(p, mode)
    if (v.view === 'MAKE' && !flag('make')) return
    // GALLERY was a board; EXPLORE by any other name (BROWSE, ALL, BOARDS) lands on ALL, the home view
    if (name.toLowerCase() === 'gallery') { fromTop(onBoard(GALLERY_BOARD)); setBoard(GALLERY_BOARD); setAll(false); setCategory(undefined) } else if (v.view === 'EXPLORE') { fromTop(onAll()); setAll(true); setCategory(undefined) }
    setMode(v.mode); setView(v.view); setWidget(undefined)
  }
  /** An in-app link (`?make=code`, `/departures/`) as view state: the URL sync makes it a history entry, no reload (#41, N9). */
  const goHref = (href: string) => {
    const v = linkView(href, mode)
    if (v.view === 'MAKE' && !flag('make')) return
    setWidget(undefined); setMode(v.mode); setBoard(v.board); setAll(v.all); setCategory(v.category); setView(v.view)
  }
  // widget page ⇄ boards / ALL: each move is a history entry. A card opened from ALL (or PREV / NEXT from there) keeps
  // that origin, and its back pill goes back to ALL's entry with its filters and scroll (#693). It opens at the top
  const openWidget = (slug: string, origin?: Origin) => {
    const q = new URLSearchParams(location.search); q.delete('card')
    for (const k of BROWSE_PARAMS) q.delete(k)
    push(widgetPath(slug) + (q.size ? `?${q}` : ''), origin)
    toTop()
    setWidget({ key: slug, scope: '', via: 'path' })
  }
  const openFromAll = (slug: string) => openWidget(slug, { from: 'all', hops: 1 })
  const openFromCategory = (slug: string) => openWidget(slug, category ? { from: category, hops: 1 } : undefined)
  const openSibling = (slug: string) => openWidget(slug, nextOrigin())
  const backFromWidget = () => history.go(-(entryOrigin()?.hops ?? 1))
  const leaveWidget = (id: string, slug?: string) => {
    push(urlForView({ view: 'EXPLORE', mode, board: id, all: false }, location.search, location.pathname))
    const apply = () => { setWidget(undefined); setView('EXPLORE'); setBoard(id); setAll(false); setCategory(undefined) }
    if (!slug) { toTop(); return apply() } // NEXT BOARD: a new place, from the top (#707)
    cardTransition(slug, apply, flushSync, true)
    const t0 = performance.now(), find = () => {
      const el = document.querySelector<HTMLElement>(`.board-view [data-card-id="${CSS.escape(slug)}"]`)
      if (el) el.scrollIntoView({ block: 'center' }); else if (performance.now() - t0 < 3000) window.setTimeout(find, 80)
    }
    window.setTimeout(find, 60)
  }
  /** A card's page → a category's page (its breadcrumb, #724): back to that entry if the card came from there, else a history entry. */
  const leaveToCategory = (id: string) => {
    const c = categoryById(id)
    if (!c) return
    if (entryOrigin()?.from === c.id) return backFromWidget()
    push(urlForView({ view: 'EXPLORE', mode, board: c.boards[0], all: false, category: c.id }, location.search, location.pathname))
    toTop() // a new entry starts at the top, not at the card page's scroll (#707)
    pickCategory(c.id)
  }
  /** A card's page → ALL: back to ALL's own entry if the card came from there (#693), else a history entry, like
   * leaving to its board. */
  const leaveToAll = () => {
    if (entryOrigin()?.from === 'all') return backFromWidget()
    push(urlForView({ view: 'EXPLORE', mode, board, all: true }, location.search, location.pathname))
    toTop() // a new entry starts at the top, not at the card page's scroll (#707)
    setWidget(undefined); setView('EXPLORE'); setAll(true); setCategory(undefined)
  }
  /** The place on screen, so a pick from the command layer knows if it moves (#707). */
  const onAll = () => !widget && view === 'EXPLORE' && all
  const onBoard = (id: string) => !widget && view === 'EXPLORE' && !all && !category && board === id
  const onCategory = (id: string) => !widget && view === 'EXPLORE' && category === id
  /** A pick from the command layer (palette, shell, GALLERY) that moves to another board, category or ALL starts at the
   * top (#707), as the board links on ALL and the boards sheet do; the same place stays where it is, so `focusCard` can
   * bring a card on it into view. A new view starts at the top anyway (the URL sync below). */
  const fromTop = (same: boolean) => { if (!same) window.scrollTo(0, 0) }
  const layerBoard = (id: string) => { fromTop(onBoard(id)); pickBoard(id) }
  const layerCategory = (id: string) => { fromTop(onCategory(id)); pickCategory(id) }
  /** One board in EXPLORE (leaves ALL); `showAll` is EXPLORE's ALL. The fetch starts now, under the exit dissolve
   * (the sheet and the palette pick through here too). */
  const pickBoard = (id: string) => { prefetchBoardPage(id); setWidget(undefined); setBoard(id); setAll(false); setCategory(undefined) }
  const showAll = () => { setWidget(undefined); setAll(true); setCategory(undefined); setView('EXPLORE') }
  /** A category's page (#724); `board` becomes its first board, as its URL reads. */
  const pickCategory = (id: string) => { const c = categoryById(id); if (!c) return; setWidget(undefined); setBoard(c.boards[0]); setAll(false); setCategory(c.id); setView('EXPLORE') }
  const place = view === 'MAKE' ? mode : view
  // the old view dissolves out before the new one mounts and enters (instant under reduced motion)
  const reduced = reducedMotion()
  // `*` is ALL and `@<id>` a category in the swap key: ALL ⇄ a category ⇄ a board dissolves like a board switch
  const at = `${place}|${all ? '*' : category ? `@${category}` : board}`
  // the built page's static head (./site/static-head.ts) leaves once the place is not the one it was built for
  useLayoutEffect(() => { dropHead(widget ? '' : at) }, [widget, at])
  const [shown, leaving] = useExitSwap(at, s => reduced || !s.startsWith('EXPLORE|') ? 0 : VIEW_EXIT_MS)
  const [shownPlace, shownBoard] = shown.split('|') as [string, string]
  useEffect(() => { swapping.current = leaving })
  if (widget) return <div className="shell shell--widget">
    <SkipLink />
    <main id="main" tabIndex={-1}>
      <LoadBoundary key={widget.key} fallback={viewFailed}><Suspense fallback={<section className="view-loading" aria-busy="true" />}>{asking ? <section className="view-loading" aria-busy="true" /> : <WidgetPageView route={widget} onOpen={openSibling} onBoard={leaveWidget} onBack={backFromWidget} onHome={leaveToAll} onCategory={leaveToCategory} />}</Suspense></LoadBoundary>
      <CommandLayer tab="EXPLORE" board={board} setTab={go} setBoard={layerBoard} />
    </main>
    {/* the phone tab bar on a card's page: EXPLORE is ALL, the home view (#315); the page's own ‹ pill goes back to the card's board */}
    <TabBar mode={mode} board={board} onView={v => { if (v === 'EXPLORE') return leaveToAll(); setWidget(undefined); setView(v) }} />
    <SiteFooter onAbout={() => { setWidget(undefined); setView('ABOUT') }} />
    <AmbientGate />
  </div>
  return <div className="shell" data-view={view}>
    <SkipLink />
    <TopBar view={view} mode={mode} all={all} board={board} category={category} onView={setView} onBoards={() => setBoards(true)} />
    <main id="main" tabIndex={-1}>
    <h1 className="sr-only">MATRIX dot-matrix UI engine</h1>
    <PlaceView place={shownPlace} shownBoard={shownBoard} leaving={leaving} board={board} all={all} category={category} mode={mode}
      onPick={pickBoard} onPickAll={showAll} onPickCategory={pickCategory} onSheet={() => setBoards(true)} onOpen={openFromAll} onOpenInCategory={openFromCategory}
      onExit={() => setView('EXPLORE')} onGo={goHref} />
    {/* C10: ⌘K palette, dot shell, X-ray inspector, time machine; `tab` is the place (a view or a MAKE mode) */}
    <CommandLayer tab={place} board={board} all={all} category={category} setTab={go} setBoard={layerBoard} setCategory={layerCategory} />
    </main>
    {boards && <LoadBoundary fallback={null}><BoardSheet board={all || category ? undefined : board} category={category} onClose={() => setBoards(false)}
      onPick={id => { window.scrollTo(0, 0); setView('EXPLORE'); pickBoard(id) }} onCategory={id => { window.scrollTo(0, 0); pickCategory(id) }} /></LoadBoundary>}
    <TabBar view={view} mode={mode} board={board} all={all} onView={setView} onBoards={() => setBoards(true)} />
    <SiteFooter onAbout={() => setView('ABOUT')} /><AmbientGate /></div>
}
