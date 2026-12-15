/**
 * C10 command layer, mounted once by the App: global shortcuts (⌘K / Ctrl-K palette, ` dot shell,
 * X / ⇧X x-ray, hold T time machine, Space resume, ← → step, ? help, the Konami code), the palette, the
 * shell, the `?` help sheet with the Pro switch (#35), the X-ray inspector, the time machine bar, a small dock with the same toggles (the shell has no dock button,
 * #41: ` and the palette's "Open the dot shell" reach it), toasts, an
 * fps meter and the boss fight. Every shortcut ignores keys typed into inputs and editors. X-ray (the keys, the dock
 * button, the TOOLS tile, the card's ⓘ and the inspector) only exists while the `xray` flag is on (src/site/flags.ts).
 */
import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { scheduleIdle, warmComponent } from '../../hooks/warmComponent'
import { prefetching } from '../../site/stale-deploy'
import { getSkin, setSkin as setDisplaySkin } from '../skins/store'
import { ringHeader } from '../dotRing'
import { findPreset } from '../../widgets/manifest'
import { DotWidget } from '../DotWidget'
import { TimeMachine } from '../xray/TimeMachine'
import { isXRay, onCardAction, setXR, toast, useXR, xrState } from '../xray/store'
import { boardTime, freeze, hoveredCard, resume, scrub, toggleCard, toggleGlobal } from '../xray/actions'
import { placeFromName, placeOpen, placeView, urlForView, type Place } from '../../site/views'
import { widgetPath } from '../../site/routes'
import { BROWSE_PARAMS } from '../../site/browse'
import { assign } from '../../site/safe-url'
import { push } from '../../site/history'
import { boardOfCard, warmPaletteItems, type CommandApi } from './api'
import { warmDialogStyles, warmPaletteView } from './viewCache'
import { onLayerRequest } from '../../site/layer'
import { Sheet } from '../Sheet'
import { Modal } from '../Modal'
import { SkinList } from '../skins/SkinList'
import { onTiltChange, requestTilt, setTiltOn, tiltOn, tiltState } from '../../site/light'
import { onPondMemory, pondMemoryOn, setPondMemory } from '../../site/pondMemory'
import { copyLink, shareLink } from '../copyLink'
import { CardSizeControl, ThemeControls } from '../theme/ThemePicker'
import { themePopover } from '../theme/themePopover'
import { TEST_HOOKS } from '../../lib/testHooks'
import { flag } from '../../site/flags'
import { useFlag } from '../../site/useFlag'
import { track } from '../../site/analytics'
import { AnalyticsButton } from './analyticsUi'
import { useTrackEvents } from './useTrackEvents'
import { scrollBehavior, setReducedMotion } from '../../site/motion'
import { forPlatform } from '../../site/keys'
import { CommandMenuIcon, KeyboardHelpIcon } from '../icons'
import { ProSwitch } from './ProSwitch'
import type { WallStart } from '../wallpaper/WallpaperMaker'

// the panels load on first use via direct module cache (no React.lazy / Suspense fallback throttle, #683): first-load
// JS stays inside the site budget. X-ray's is left out of a build with VITE_FLAG_XRAY=kill (inline test for bundler)
const inspectorPanel = import.meta.env.VITE_FLAG_XRAY === 'kill' ? null : warmComponent(() => import('../xray/Inspector').then(m => m.Inspector))
let helpWarmed = false
const palettePanel = warmComponent(() => import('./Palette').then(m => m.Palette))
const shellPanel = warmComponent(() => import('./Shell').then(m => m.Shell))
const helpPanel = warmComponent(() => import('./HelpSheet').then(m => m.HelpSheet))
// WALLPAPER (#133): a card's "Make wallpaper" and the palette row
const wallPanel = warmComponent(() => import('../wallpaper/WallpaperMaker').then(m => m.WallpaperMaker))
const Inspector = inspectorPanel?.Component ?? null
const Palette = palettePanel.Component
const Shell = shellPanel.Component
const HelpSheet = helpPanel.Component
const WallpaperMaker = wallPanel.Component
// no once-only flag: warmPaletteItems() answers at once while its cache key (Pro, the flags) holds, and builds again
// in slices after a Pro switch, so a hover after one still keeps the catalog off the opening path (#726)
const warmPalette = () => {
  palettePanel.prefetch()
  void warmPaletteItems().then(warmPaletteView)
}
const PALETTE_WARM = { onPointerEnter: warmPalette, onFocus: warmPalette }
const warmHelp = () => { if (!helpWarmed) helpPanel.prefetch() }
const HELP_WARM = { onPointerEnter: warmHelp, onFocus: warmHelp }
/** Opens a top-bar dialog on primary mouse pointerdown so release latency stays off the open path; touch and keyboard use click (#683). */
const openOnDown = (e: ReactPointerEvent<HTMLButtonElement>, warm: () => void, open: (opener: HTMLElement) => void) => {
  warm()
  if (e.pointerType !== 'mouse' || e.button !== 0) return
  e.preventDefault()
  open(e.currentTarget)
}

/** One open panel. `Palette` / `Help` is the component picked as it opened (the loaded one, or the wrapper that waits
 * for it) and kept for that open: switching to the loaded one mid-open would remount it and drop the typed query (#726). */
interface QuickState {
  panel: 'palette' | 'help' | null
  Palette?: typeof Palette
  Help?: typeof HelpSheet
  hovered?: string
  opener?: HTMLElement | null
  deferFocus?: boolean
}
interface QuickController {
  openPalette: (hovered?: string, opener?: HTMLElement | null, deferFocus?: boolean) => void
  togglePalette: (hovered?: string) => void
  openHelp: (opener?: HTMLElement | null, deferFocus?: boolean) => void
  close: () => void
}
let quickCtrl: QuickController | null = null
/** Isolated host for command menu and help sheet so opening either never re-renders CommandLayer, TimeMachine or the dock portal (#683). */
function QuickPanels({ api }: { api: CommandApi }) {
  'use no memo'
  const [state, setState] = useState<QuickState>({ panel: null })
  useLayoutEffect(() => {
    const ctrl: QuickController = {
      openPalette: (hovered, opener, deferFocus) => setState(s => (s.panel === 'palette' ? s : { panel: 'palette', Palette: palettePanel.get() ?? Palette, hovered, opener, deferFocus })),
      togglePalette: hovered => setState(s => (s.panel === 'palette' ? { panel: null } : { panel: 'palette', Palette: palettePanel.get() ?? Palette, hovered })),
      openHelp: (opener, deferFocus) => setState(s => (s.panel === 'help' ? s : { panel: 'help', Help: helpPanel.get() ?? HelpSheet, opener, deferFocus })),
      close: () => setState(s => (s.panel ? { panel: null } : s)),
    }
    quickCtrl = ctrl
    return () => { if (quickCtrl === ctrl) quickCtrl = null }
  }, [])
  const close = useCallback(() => setState({ panel: null }), [])
  if (state.panel === 'palette' && state.Palette) {
    return createPortal(createElement(state.Palette, { api, hoveredCard: state.hovered, opener: state.opener, deferFocus: state.deferFocus, onClose: close }), document.body)
  }
  if (state.panel === 'help' && state.Help) {
    return createPortal(createElement(state.Help, { opener: state.opener, deferFocus: state.deferFocus, onClose: close }), document.body)
  }
  return null
}

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']
const editable = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

export interface CommandLayerProps {
  /** The place: EXPLORE, ABOUT, or a MAKE mode (TUNE, COMPOSE, CODE, DRAW); `setTab` takes any name, old tabs too. */
  tab: string
  board: string
  /** EXPLORE shows ALL (every card, on `/`) rather than `board`. */
  all?: boolean
  /** EXPLORE shows this category's page (#724) rather than `board`. */
  category?: string
  /** Absent in single-card mode: navigation then reloads into the requested view. */
  setTab?: (tab: string) => void
  setBoard?: (id: string) => void
  setCategory?: (id: string) => void
}

/** The dock sits in the top bar's slot when the page has one (T2: never over the cards), else it floats bottom right. */
const dockIn = (dock: ReactNode) => { const slot = document.querySelector('.topbar-dock'); return slot ? createPortal(dock, slot) : dock }

function FpsHud() {
  const [fps, setFps] = useState(0)
  useEffect(() => {
    let n = 0, t0 = performance.now(), raf = 0
    const step = (now: number) => { n += 1; if (now - t0 >= 500) { setFps(Math.round((n * 1000) / (now - t0))); n = 0; t0 = now } raf = requestAnimationFrame(step) }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [])
  const frozen = useXR(s => s.frozen)
  return <div className="pal-fps" aria-hidden="true"><b>{fps}</b> FPS · T {boardTime().toFixed(1)}{frozen ? ' ■' : ''}</div>
}

/**
 * TILT (docs/living-matter/F0-foundation.md §2.7): light and gravity follow the phone, through the light hub.
 * Shown only where tilt can work (orientation events, a coarse pointer, a secure context). On iOS the tap is
 * the permission gesture, so `requestTilt()` is the first thing it does (nothing awaited before it).
 */
function TiltButton({ onClose }: { onClose: () => void }) {
  const [, bump] = useState(0)
  useEffect(() => onTiltChange(() => bump(n => n + 1)), [])
  const state = tiltState(), on = tiltOn()
  if (state === 'unsupported' || state === 'insecure') return null
  const click = () => {
    if (on) { setTiltOn(false); toast('tilt off') }
    else void requestTilt().then(s => toast(s === 'granted' ? 'tilt on: light and gravity follow your phone' : 'tilt blocked: allow motion access in the browser settings'))
    onClose()
  }
  return <button type="button" className="tool-tilt" role="switch" aria-checked={on} onClick={click}><b>TILT</b><span>{state === 'denied' ? 'Motion access is blocked' : 'Light and gravity follow your phone'}</span></button>
}

/**
 * POND MEMORY (X1 #5, opt-in): the ageing pond keeps a ~60-byte record of your visits in this browser. Off by default;
 * nothing is stored until it is turned on, and turning it off deletes the record. Shown on the pond board.
 */
function PondMemoryButton({ onClose }: { onClose: () => void }) {
  const [on, setOn] = useState(pondMemoryOn)
  useEffect(() => onPondMemory(() => setOn(pondMemoryOn())), [])
  const click = () => { setPondMemory(!on); toast(on ? 'pond memory off: the record is deleted' : 'pond memory on: your koi age with your visits'); onClose() }
  return <button type="button" className="tool-pond" role="switch" aria-checked={on} onClick={click}><b>POND MEMORY</b><span>{on ? 'Your pond ages with your visits' : 'Off: nothing is stored'}</span></button>
}

/**
 * Phones: the dock's tools, then THEME (the header popover's controls: scheme, the accents as 44 px swatches, the
 * share-link opt-in) and DISPLAY (CARD SIZE, then the skins), as one bottom sheet opened from the tab bar's TOOLS. A tool closes the sheet; a
 * theme pick keeps it open (the wipe spreads from the tapped swatch, over the sheet too), so several can be tried.
 */
function ToolsSheet({ api, xray, frozen, pond, onClose, onPalette, onShell, onHelp }: { api: CommandApi; /** X-ray's state; absent while its flag is off (no tile). */ xray?: boolean; frozen: boolean; pond: boolean; onClose: () => void; onPalette: () => void; onShell: () => void; onHelp: () => void }) {
  // each tool closes the sheet so its effect is in view; the toggles show their state when it reopens
  const run = (f: () => void) => () => { onClose(); f() }
  const share = () => {
    const url = shareLink(location.href, pond)
    if (navigator.share) navigator.share({ title: document.title, url }).then(() => track('link_shared', { via: 'share' }), () => {})
    else void api.copyLink()
  }
  return <Sheet label="TOOLS" onClose={onClose} className="tools-sheet">
    <div className="tools-grid">
      <button type="button" onClick={run(onPalette)}><b>SEARCH</b><span>Boards, cards and actions</span></button>
      {xray !== undefined && <button type="button" role="switch" aria-checked={xray} onClick={run(() => toggleGlobal())}><b>X-RAY</b><span>See how every card is built</span></button>}
      <button type="button" role="switch" aria-checked={frozen} onClick={run(() => (frozen ? resume() : api.freeze()))}><b>TIME</b><span>Freeze and scrub the clock</span></button>
      <TiltButton onClose={onClose} />
      {pond && <PondMemoryButton onClose={onClose} />}
      <AnalyticsButton onClose={onClose} />
      <button type="button" className="tool-share" onClick={run(share)}><b>SHARE</b><span>This page's link</span></button>
      {/* the ? sheet and the Pro switch, side by side (#35): Pro is a mode, like the switches above, not a look */}
      <button type="button" className="tool-help" onClick={run(onHelp)}><b>HELP</b><span>Keys, links and Pro</span></button>
      <ProSwitch onFlip={onClose} />
      {/* the shell is a typed terminal: offered where there is a keyboard */}
      <button type="button" className="tool-shell" onClick={run(onShell)}><b>SHELL</b><span>Type field commands</span></button>
      {/* the lab and the blog are their own pages; on phones these are their way in, as the header links are on desktop */}
      {flag('lab') && <button type="button" className="tool-lab" onClick={run(() => assign('/lab/'))}><b>LAB</b><span>Interactive pieces outside the boards</span></button>}
      <button type="button" className="tool-blog" onClick={run(() => assign('/blog/'))}><b>BLOG</b><span>The essay, tutorials and guides</span></button>
    </div>
    <h3 className="tools-head">THEME</h3>
    <ThemeControls />
    <h3 className="tools-head">DISPLAY</h3>
    <CardSizeControl />
    <SkinList />
  </Sheet>
}

export function CommandLayer({ tab, board, all = false, category, setTab, setBoard, setCategory }: CommandLayerProps) {
  // left to React as is (#207): the command API uses getters, `this` and lazy import()s, which the React Compiler
  // can't compile yet, and this layer renders only when a palette, shell or X-ray switch changes
  'use no memo'
  const [shell, setShell] = useState(false), [boss, setBoss] = useState(false), [tools, setTools] = useState(false)
  // track the hovered card in a ref so moving the pointer across cards never re-renders CommandLayer; snapshot it only when opening the palette
  const hoveredRef = useRef<string | undefined>(undefined)
  const openPalette = useCallback(() => { setShell(false); quickCtrl?.openPalette(hoveredRef.current) }, [])
  // the button keeps the hovered card too, as ⌘K does, so its copy-link and MAKE rows are listed (#726)
  const openPaletteFromBar = useCallback((opener: HTMLElement | null, deferFocus = false) => { quickCtrl?.openPalette(hoveredRef.current, opener, deferFocus) }, [])
  const openHelpFromBar = useCallback((opener: HTMLElement | null, deferFocus = false) => { quickCtrl?.openHelp(opener, deferFocus) }, [])
  const openHelp = useCallback(() => { setShell(false); quickCtrl?.openHelp() }, [])
  const togglePalette = useCallback(() => { quickCtrl?.togglePalette(hoveredRef.current) }, [])
  const [wall, setWall] = useState<WallStart | null>(null)
  const anyXray = useXR(s => s.global || s.on.size > 0), frozen = useXR(s => s.frozen), fpsHud = useXR(s => s.fpsHud), note = useXR(s => s.toast)
  const xray = useFlag('xray')
  // the latest view for the command API and handlers, written after commit (never during render)
  const view = useRef({ tab, board, all, category })
  useLayoutEffect(() => { view.current = { tab, board, all, category } })
  useTrackEvents(board)
  // the header's dotted pills: their ring code loads with this layer, not on first load (src/components/dotRing.ts)
  useEffect(ringHeader, [])
  // the header's THEME popover: its module is already here (ThemeControls), so its slot fills with no fetch and a first
  // click renders it on the click's own frame (#753); probes read `__themePopoverReady`
  useEffect(() => {
    void prefetching(themePopover.warm).then(() => { if (TEST_HOOKS) (globalThis as { __themePopoverReady?: boolean }).__themePopoverReady = true }, () => {})
  }, [])

  // the layer itself mounts once the page is idle: stagger palette chunk, sliced palette index, help sheet chunk and
  // shell chunk across separate idle callbacks so evaluation never piles into a long task at 4x CPU; intent warms sooner (#683).
  useEffect(() => {
    let live = true
    let cancel = scheduleIdle(() => {
      void prefetching(palettePanel.warm).then(() => {
        if (!live) return
        cancel = scheduleIdle(() => {
          void warmPaletteItems().then(() => {
            if (!live) return
            warmPaletteView()
            cancel = scheduleIdle(() => {
              void prefetching(helpPanel.warm).then(() => {
                helpWarmed = true
                if (!live) return
                cancel = scheduleIdle(() => {
                  warmDialogStyles()
                  cancel = scheduleIdle(shellPanel.prefetch, 2500)
                }, 200)
              }, () => {})
            }, 200)
          })
        }, 200)
      }, () => {})
    }, 200)
    return () => { live = false; cancel() }
  }, [])
  // X-ray on: warm the card overlay too, so the first X finds it loaded; X-ray switched off: nothing stays lit
  useEffect(() => {
    if (import.meta.env.VITE_FLAG_XRAY !== 'kill' && xray) void import('../xray/XRayOverlay')
    else if (xrState().global || xrState().on.size) toggleGlobal(false)
  }, [xray])

  const go = useCallback((query: string) => { assign(`${location.pathname}${query}`) }, [])
  // a place's canonical URL on this board (src/site/views.ts): reloads in single-card mode, links, remix
  const urlOf = useCallback((p: Place, search = location.search) => urlForView({ ...placeView(p), board: view.current.board, all: view.current.all, category: view.current.category }, search, location.pathname), [])
  const api: CommandApi = useMemo(() => ({
    get tab() { return view.current.tab },
    get board() { return view.current.board },
    openTab(t) {
      const p = placeFromName(t), name = p && placeOpen(p) ? t : 'EXPLORE'
      if (!setTab) return assign(urlOf(placeFromName(name)!))
      setTab(name)
    },
    openBoard(id) {
      if (!setTab || !setBoard) return go(`?board=${id}`)
      setTab('EXPLORE'); setBoard(id)
    },
    openCategory(id) {
      if (!setTab || !setCategory) return assign(`/${id}/`)
      setTab('EXPLORE'); setCategory(id)
    },
    async focusCard(cardId, opts) {
      const b = await boardOfCard(cardId)
      if (!b) return toast(`no card ${cardId}`)
      this.openBoard(b.id)
      // the old view exits before the new one mounts: wait for the card, then bring it to the eye
      const t0 = performance.now()
      const find = () => {
        const el = document.querySelector<HTMLElement>(`.board-view [data-card-id="${CSS.escape(cardId)}"]`)
        if (!el) { if (performance.now() - t0 < 3000) window.setTimeout(find, 80); return }
        el.scrollIntoView({ block: 'center', behavior: scrollBehavior() })
        el.classList.add('xr-flash'); window.setTimeout(() => el.classList.remove('xr-flash'), 1400)
        if (opts?.xray && flag('xray') && el.dataset.xrKey && !xrState().on.has(el.dataset.xrKey)) toggleCard(el.dataset.xrKey)
      }
      window.setTimeout(find, 60)
    },
    async remix(cardId, data) {
      if (!flag('make')) return
      const preset = await findPreset(cardId)
      if (!preset) return toast(`no card ${cardId}`)
      void import('../xray/remix').then(m => m.remixQuery(preset, data)).then(({ query, stub }) => {
        if (stub) toast(`${preset.name} is not Field IR yet: CODE opens a stub from describe()`)
        const q = new URLSearchParams(location.search); q.set('p', new URLSearchParams(query).get('p') ?? '')
        const url = urlOf('CODE', `?${q}`)
        if (!setTab || view.current.tab === 'CODE') return assign(url)
        push(url)
        setTab('CODE')
      }, e => toast(`remix failed: ${(e as Error).message}`))
    },
    async studio(cardId) {
      if (!flag('make')) return
      if (!(await findPreset(cardId))) return toast(`no card ${cardId}`)
      if (!setTab) return assign(urlOf('COMPOSE'))
      // lazy, like MAKE itself: the editor only loads when asked for; the card lands as a new frame
      void import('../editor/store').then(({ useEditor }) => {
        if (!useEditor.getState().insertPreset(cardId)) return toast(`could not open ${cardId}`)
        useEditor.getState().setLeft('layers')
        setTab('COMPOSE')
      }, e => toast(`editor failed: ${(e as Error).message}`))
    },
    copyLink(cardId, opts) {
      const { tab: t, board: b, all: a, category: c } = view.current
      // a card's own page (canonical /widget/<slug>/, docs/SHARE-PLAN.md §3), or this view's canonical link (a CODE program keeps its ?p=)
      if (cardId) return copyLink(widgetPath(cardId), { card: cardId, ...opts })
      return copyLink(urlForView({ ...placeView(placeFromName(t) ?? 'EXPLORE'), board: b, all: a, category: c }, location.search, location.pathname), { view: t, pond: b === 'pond' && t === 'EXPLORE' && !a && !c, ...opts })
    },
    toggleXray(force) { if (flag('xray')) toggleGlobal(force) },
    freeze() { freeze(); toast(matchMedia('(pointer: coarse)').matches ? 'time machine: drag the scrubber, RESUME plays' : 'time machine: drag the scrubber, ← → step, space resumes') },
    resume() { resume() },
    scrub(t) { scrub(t) },
    setRenderer(r) { setXR({ renderer: r }); toast(`renderer: ${r}`) },
    setWorker(on) {
      const q = new URLSearchParams(location.search)
      if (on) q.delete('worker'); else q.set('worker', '0')
      const s = q.toString(); go(s ? `?${s}` : '')
    },
    setReducedMotion(s) { setReducedMotion(s); toast(`reduced motion: ${s}`) },
    setSkin(name) {
      const want = name === 'none' ? 'oled' : name
      setXR({ skin: want })
      setDisplaySkin(want)
      toast(getSkin() === want ? `skin ${want}` : `unknown skin ${name}`)
    },
    toggleFps(force) { setXR(s => ({ fpsHud: force ?? !s.fpsHud })) },
    openShell() { quickCtrl?.close(); setShell(true) },
    openHelp() { setShell(false); quickCtrl?.openHelp() },
    // the hovered card, else the first card on the page
    wallpaper(cardId) { setWall({ id: cardId ?? document.querySelector<HTMLElement>('[data-card-id]')?.dataset.cardId ?? 'timer' }) },
    boss() { quickCtrl?.close(); setShell(false); setBoss(true) },
  }), [setTab, setBoard, setCategory, go, urlOf])

  // U2 card action strip (DotWidget): ⓘ opens this card's X-ray, REMIX goes to MAKE · CODE (IR card) or MAKE · COMPOSE, LINK, PNG
  useEffect(() => onCardAction((action, { key, preset, data, layers, grid, style, theme, animated }) => {
    track('card_action', { action, card: preset.id })
    if (action === 'how') {
      if (!flag('xray')) return
      const s = xrState()
      return isXRay(s, key) && s.active === key ? toggleCard(key) : setXR({ on: s.global ? s.on : new Set(s.on).add(key), active: key })
    }
    if (action === 'link') return void api.copyLink(preset.id)
    if (action === 'open') {
      // the widget page, in place: App's popstate handler swaps to it (a view transition where there is one); its
      // chunk is fetched first, so the transition's new snapshot can show the landed card
      if (location.pathname === widgetPath(preset.id)) return
      const go = () => {
        const q = new URLSearchParams(location.search); q.delete('card')
        for (const k of BROWSE_PARAMS) q.delete(k) // ALL's filters stay on ALL
        // the back pill names the place it came from: ALL, a category, or the board on screen (a card can sit on several)
        const v = view.current, from = v.tab !== 'EXPLORE' ? undefined : v.all ? 'all' : v.category ?? v.board
        push(widgetPath(preset.id) + (q.size ? `?${q}` : ''), from ? { from, hops: 1 } : undefined)
        dispatchEvent(new PopStateEvent('popstate'))
      }
      return void import('../widget/WidgetPage').then(go, go)
    }
    // the maker starts on this card as it is now: its data, its layers (a camera card's feed), its grid and dot style
    if (action === 'wallpaper') return setWall({ id: preset.id, preset, card: { layers, grid, style, data } })
    if (action === 'remix') return void import('../xray/remix').then(m => (m.cardIR(preset, data) ? api.remix(preset.id, data) : api.studio(preset.id)))
    void Promise.all([import('../../export/source'), import('../../export/still')]).then(([{ layerSource }, { stillPNG }]) => stillPNG(layerSource(layers, grid, style, theme, data), animated ? boardTime() : 0))
      .then(blob => {
        const a = document.createElement('a'), url = URL.createObjectURL(blob)
        a.href = url; a.download = `${preset.id}.png`; a.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        toast(`${preset.id}.png saved`)
      }, e => toast(`png failed: ${(e as Error).message}`))
  }), [api])

  // the phone tab bar: TOOLS opens the tools sheet, SEARCH the palette (src/site/layer.ts)
  useEffect(() => onLayerRequest(r => { setShell(false); if (r === 'palette') { setTools(false); openPalette() } else { quickCtrl?.close(); setTools(true) } }), [openPalette])

  // a frozen clock would stall the next view's entrance: a view change resumes it
  const viewKey = `${tab}|${board}`, lastView = useRef(viewKey)
  useEffect(() => { if (lastView.current !== viewKey) { lastView.current = viewKey; resume() } }, [viewKey])

  // global keys
  useEffect(() => {
    let konami = 0, tHeld = false, tX: number | null = null, tBase = 0
    const onKey = (e: KeyboardEvent) => {
      // a modal dialog (the HIVE game, the boss card, the likes question) owns the keyboard: no board shortcut,
      // palette or Konami code reaches past it (the palette would open behind it, under the inert page). The palette
      // and the shell are modal too, but ⌘K still toggles them
      if (document.querySelector('dialog:modal:not(.pal-backdrop, .pal-shell)')) { konami = 0; return }
      const k = e.key
      if (k === 'Meta' || k === 'Control') warmPalette()
      konami = k.toLowerCase() === KONAMI[konami].toLowerCase() ? konami + 1 : k === KONAMI[0] ? 1 : 0
      if (konami === KONAMI.length) { konami = 0; api.boss(); return }
      if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'k') { e.preventDefault(); setShell(false); togglePalette(); return }
      if (e.metaKey || e.ctrlKey || e.altKey || editable(e.target)) return
      const overlayOpen = document.querySelector('.pal-backdrop, .pal-shell, .pal-boss, .help-sheet')
      if (k === '`' && !overlayOpen) { e.preventDefault(); setShell(true); return }
      if (overlayOpen) return
      if (k === '?') { e.preventDefault(); quickCtrl?.openHelp(); return }
      if ((k === 'x' || k === 'X') && flag('xray')) {
        e.preventDefault()
        const el = hoveredCard()
        if (e.shiftKey || !el) toggleGlobal(); else toggleCard(el.dataset.xrKey!)
        return
      }
      if ((k === 't' || k === 'T') && !e.repeat) { tHeld = true; tX = null; tBase = boardTime(); api.freeze(); return }
      if (!xrState().frozen) return
      if (k === ' ' && (e.target as HTMLElement)?.tagName !== 'BUTTON') { e.preventDefault(); resume(); return }
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && (e.target as HTMLElement)?.getAttribute?.('type') !== 'range') {
        e.preventDefault()
        scrub(boardTime() + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 12))
      }
    }
    const onUp = (e: KeyboardEvent) => { if (e.key === 't' || e.key === 'T') tHeld = false }
    // T let go in another window never sends its keyup here: losing focus ends the hold (docs/STATE-MACHINES.md A8.1)
    const onBlur = () => { tHeld = false }
    // hold T and move the pointer: 100 px = 1 s of board time
    const onMove = (e: PointerEvent) => {
      if (!tHeld) return
      if (tX === null) { tX = e.clientX; tBase = boardTime(); return }
      scrub(tBase + (e.clientX - tX) / 100)
    }
    const onHover = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-card-id]')
      if (el) hoveredRef.current = el.dataset.cardId
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerover', onHover)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); window.removeEventListener('blur', onBlur); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerover', onHover) }
  }, [api, togglePalette])

  const modK = forPlatform('Ctrl K')
  return <>
    {xray && anyXray && Inspector && <Inspector onRemix={(id, data) => api.remix(id, data)} onStudio={id => api.studio(id)} onCopyLink={id => void api.copyLink(id)} />}
    <TimeMachine />
    {dockIn(<div className="pal-dock" role="toolbar" aria-label="Explore">
      {xray && <button type="button" role="switch" aria-checked={anyXray} onClick={() => toggleGlobal()} data-tip="X-ray every card · ⇧X all" data-kbd="X" aria-keyshortcuts="X Shift+X">X-RAY</button>}
      <button type="button" role="switch" aria-checked={frozen} onClick={() => (frozen ? resume() : api.freeze())} data-tip="Time machine · hold" data-kbd="T" aria-keyshortcuts="T">TIME</button>
      <button type="button" className="dock-cmd" {...PALETTE_WARM} onPointerDown={e => openOnDown(e, warmPalette, opener => openPaletteFromBar(opener, true))} onClick={e => openPaletteFromBar(e.currentTarget, false)} data-tip="Command menu" data-kbd={modK} aria-label={`Command menu, ${modK}`} aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K"><span className="glyph-mark" aria-hidden="true"><CommandMenuIcon /></span><kbd className="dock-kbd" aria-hidden="true">{modK}</kbd></button>
      <button type="button" className="dock-help" {...HELP_WARM} onPointerDown={e => openOnDown(e, warmHelp, opener => openHelpFromBar(opener, true))} onClick={e => openHelpFromBar(e.currentTarget, false)} data-tip="Keyboard & command help" data-kbd="?" aria-label="Keyboard and command help" aria-haspopup="dialog" aria-keyshortcuts="?"><span className="glyph-mark" aria-hidden="true"><KeyboardHelpIcon /></span></button>
    </div>)}
    {tools && <ToolsSheet api={api} xray={xray ? anyXray : undefined} frozen={frozen} pond={tab === 'EXPLORE' && board === 'pond'} onClose={() => setTools(false)} onPalette={openPalette} onShell={() => setShell(true)} onHelp={openHelp} />}
    {fpsHud && <FpsHud />}
    <div className="pal-toast" role="status" aria-live="polite">{note && <span key={note.id}>{note.text}</span>}</div>
    <QuickPanels api={api} />
    {shell && <Shell api={api} onClose={() => setShell(false)} />}
    {wall && <WallpaperMaker key={wall.id} start={wall} onClose={() => setWall(null)} />}
    {boss && <Modal className="pal-boss" aria-label="Boss fight: Level 07, the queen" onClose={() => setBoss(false)}>
      <div className="pal-boss-card">
        <p className="pal-boss-title">↑↑↓↓←→←→BA · LEVEL 07 · THE QUEEN</p>
        <DotWidget type="lv-queen" enter={{ delay: 0, mask: 'radial', duration: 900 }} />
        <button type="button" className="btn pal-boss-flee" data-autofocus onClick={() => setBoss(false)}>FLEE <kbd>ESC</kbd></button>
      </div>
    </Modal>}
  </>
}
