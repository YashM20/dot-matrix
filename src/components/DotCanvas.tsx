import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { renderCanvas } from '../engine/renderer/canvasRenderer'
import { sampleLayers, sampleLayersInto } from '../engine/sampler/gridSampler'
import { renderCanvasBuffer, renderCanvasDirty } from '../engine/renderer/canvasBuffer'
import { splitChunk } from '../site/split'
import { acquireDotBuffer, releaseDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import { remoteSampler, type RemoteSampler } from '../workers/client'
import { quantizeTime, sharedClock } from '../engine/clock'
import { DataSprings, duration as motionDuration, ease, maskByName, revealBuffer, revealDots, transitionDots, type MaskName } from '../engine/motion'
import { renderSVG } from '../engine/renderer/svgRenderer'
import { svgHtml } from '../lib/trusted'
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import type { GPUPass } from '../engine/renderer/webgl/passes'
import { dotGL, loadDotGL, subscribeDotGL } from './glLoader'
import type { MigrateOptions, Migration } from '../engine/migrate'
import type { Control, ControlPatch, DotInstance, DotStyle, Field, GridConfig, Layer, ThemeTokens } from '../engine'
// first-load code imports engine modules by path; a value import from the `../engine` barrel pulls every engine
// module a lazy board uses into first load (docs/LIVING-MATTER-PLAN.md §6, F0.11). Type imports are fine.
import { dot480 } from '../engine/theme/tokens'
import type { WidgetContext } from '../widgets/types'
import { useDotField } from '../hooks/useDotField'
import { drawn as drawnStat } from '../site/stats'
import { heldKeyTime, useControlInput } from '../hooks/useControlInput'
import { ControlOverlay } from './ControlOverlay'
import { firstDraws } from './firstDraw'
import { bandFirstFrame, bandSteps, estimateDots, runBands, type BandFrame } from './firstFrame'
import { keepStaticCanvas, prepareDeps, skipsEntrance, staticFrameView } from './staticFrame'
import { createReplyGuard } from './workerGuard'
import { DisplaySurface } from './skins/DisplaySurface'
// card touch policy (pan-y drag pads, engaged state): every interactive surface needs it, the essay's figures too;
// ./touch.css is pulled into each page's stylesheet by src/index.css and src/blog/blog.css (#198)
import { shapeExt } from '../engine/renderer/ext'
import { onMotionChange, reducedMotion as motionReduced } from '../site/motion'

// the squares WebGL join hook (src/engine/squares/gl.ts): its own chunk, fetched by DotGL on the first join frame.
// Set here because this is main-thread code: the sample worker's build inlines every import() it can reach.
shapeExt.glLoad = () => import('../engine/squares/gl').then(m => { shapeExt.gl = m.glJoin })

/** `webgl` (P5): the canvas surface drawn through the shared WebGL2 context; picked for cards with GPU layers when WebGL2 works. */
export type RenderMode = 'svg' | 'canvas' | 'webgl'
export interface DotCanvasProps {
  field?: Field
  layers?: (ctx: WidgetContext) => Layer[]
  data?: Record<string, number>
  grid: GridConfig
  style: DotStyle
  theme?: ThemeTokens
  /** Re-sample on the shared master clock (12 fps by default) — forces the Canvas renderer. */
  animated?: boolean
  fps?: number
  /** Bump to re-sample a static source (e.g. a clock on the minute). */
  tick?: number
  /**
   * The card's position on a board. A live board card with one may take turns with the other board cards on screen
   * (the master clock's `STAGGER`), except while a transient other than its entrance runs, the visitor is using it, or
   * WebGL2 draws it. A static board card takes turns during its entrance too (#312).
   */
  boardOrder?: number
  /** Seconds of live re-sampling after each `tick` bump, with `ctx.since` set (instead of the change dissolve). */
  burst?: number
  renderer?: RenderMode
  /**
   * Entrance: wait `delay` ms (the card is not even sampled until then — boards spread their
   * sampling cost over the stagger), then reveal the dots in `mask` order over `duration` ms.
   * Skipped under reduced motion. Read once at mount.
   */
  enter?: { delay: number; mask?: MaskName; duration?: number }
  /**
   * Exit: when set, wait `delay` ms, then hide the dots in `mask` order over `duration` ms and stay
   * blank (the parent unmounts the card after its exit window). Cleared again → the card re-enters.
   */
  exit?: { delay: number; mask?: MaskName; duration?: number } | null
  /**
   * Shared-element migration (P4): when set, the dots on screen fly to `to` (dots in this canvas's
   * pixel space, e.g. a target card's sampled dots offset into it), paired by Hilbert rank, over
   * `duration` ms after `delay`, then hold there. Cleared → they fly back to the card's frame.
   * A new `key` re-targets. Reduced motion: instant (no flight either way).
   */
  migrate?: { key: string; to: DotInstance[]; delay?: number; duration?: number; options?: MigrateOptions } | null
  /** Mask for change transitions (new data or minute tick dissolves the old frame into the new). `false` = hard cut. */
  change?: MaskName | false
  /**
   * Data keys smoothed by a critically damped spring: a change to one of them re-samples every
   * frame with the spring-interpolated value (no dissolve) until it settles. Opt-in per preset.
   */
  springKeys?: string[]
  /** Demo-loop key handed over on first edit (`WidgetPreset.handover`): snapped immediately when a drag starts. */
  handover?: string
  onMode?: (mode: RenderMode) => void
  className?: string
  /**
   * Interactive regions (P2): pointer, touch and keyboard input on them produces data patches
   * through `onInput` (the owner merges them into `data`) and fills hover / pressed / focus /
   * pointers in the layers' context. Adds the accessibility overlay. Boxes are in `grid` cells.
   */
  controls?: Control[]
  onInput?: (patch: ControlPatch) => void
  /** Touch engagement (a hold grabbed the card): called with a way out while engaged, `null` when it lets go. */
  onEngage?: (exit: (() => void) | null) => void
  /**
   * A game that keeps time (`WidgetPreset.playing`, #495). Under reduced motion an animated card runs no clock, except
   * after a press when this says a game is under way: the clock then runs until it says no, the card leaves view or the
   * page is hidden, with `ctx.playing` and `ctx.reducedMotion` on every frame. Then the card is a still again.
   */
  playing?: () => boolean
  /** Optional chunked warm-up before first draw (`WidgetPreset.prepare`, #778). */
  prepare?: (data: Record<string, number>, reducedMotion: boolean) => ((done: () => void) => () => void) | undefined
  /** True once a card has live local state mutated by input: stays on the main thread (#781). */
  localState?: () => boolean
  /** Called once the card has drawn (`text` set on live frames so `DotWidget` skips a second `layers()` pass). */
  onDraw?: (text?: (string | undefined)[]) => void
}
const CANVAS_THRESHOLD = 2000
/** A static card with more visible dots than this takes its entrance frames from the sample worker (#794). */
const WORKER_ENTER_DOTS = 4000
const MAX_BACKING_SCALE = 3
const CHANGE_MS = 360
const EXIT_MS = 220
const MIGRATE_MS = 640
// the dot migration (engine/migrate): its own chunk, fetched by the first card given a `migrate` target
type MigrateModule = typeof import('../engine/migrate/migrate')
let migrateModule: MigrateModule | null = null, migrateLoading: Promise<MigrateModule> | null = null
const loadMigrate = () => (migrateLoading ??= import('../engine/migrate/migrate').then(m => (migrateModule = m), (error: unknown) => { migrateLoading = null; throw error }))
/** Data-spring half-life (s): a value closes half the distance to its new target in this time. */
const SPRING_HALFLIFE = .12
/** A frame that lands this soon (ms) after input is a direct response: it cuts, never dissolves. */
const INPUT_CUT_MS = 250
/** A card stays on this thread this long (ms) after its input ends, so it can ease out of the input state (the light
 *  board's torch glides back to its orbit). The worker never sees the pointer, so it could only jump. */
const SETTLE_MS = 600
/** Live frames of a game started under reduced motion: still motion for everything but the game's own time. */
const PLAYING = { reducedMotion: true, playing: true } as const

const usePrefersReducedMotion = () => useSyncExternalStore(onMotionChange, () => motionReduced(), () => false)

/** True while the element is (near) the viewport. Only observes when `enabled`, so static cards pay nothing. `onLeave`: called as it leaves (stable). */
function useOnScreen(ref: RefObject<Element | null>, enabled: boolean, onLeave?: () => void): boolean {
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => { setOnScreen(entry.isIntersecting); if (!entry.isIntersecting) onLeave?.() }, { rootMargin: '64px' })
    io.observe(el)
    return () => { io.disconnect(); setOnScreen(true) }
  }, [ref, enabled, onLeave])
  return onScreen
}

/** Backing-store px per logical grid px: CSS upscale × devicePixelRatio, re-measured on resize and DPR change (zoom, monitor swap). */
function useBackingScale(ref: RefObject<HTMLCanvasElement | null>, enabled: boolean, width: number): number {
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const canvas = ref.current
    if (!enabled || !canvas) return
    let mql: MediaQueryList | undefined
    function measure() {
      const css = canvas!.clientWidth / width || 1
      setScale(Math.min(MAX_BACKING_SCALE, Math.max(1, Math.round(css * (window.devicePixelRatio || 1) * 4) / 4)))
    }
    function watchDpr() {
      mql?.removeEventListener('change', onDprChange)
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      mql.addEventListener('change', onDprChange)
    }
    function onDprChange() { measure(); watchDpr() }
    const ro = new ResizeObserver(measure)
    ro.observe(canvas)
    watchDpr(); measure()
    return () => { ro.disconnect(); mql?.removeEventListener('change', onDprChange) }
  }, [ref, enabled, width])
  return scale
}

/** Same dots, same look? (A re-sample that changed nothing must not trigger a change transition.) */
function sameFrame(a: DotInstance[], b: DotInstance[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i]
    if (p.x !== q.x || p.y !== q.y || p.r !== q.r || p.opacity !== q.opacity || p.color !== q.color) return false
  }
  return true
}

const gpuCache = new WeakMap<object, boolean>()
/** Does the card's first frame carry GPU passes? (A throwing frame: no.) Cached per layers function so opening a card from a board skips re-running `layers(t = 0)` (#765). */
function gpuLayers(layers: (ctx: WidgetContext) => Layer[], data: Record<string, number>, grid: WidgetContext['grid']): boolean {
  let has = false
  try { has = hasGPULayers(layers({ t: 0, frame: 0, data, grid, pure: true })) } catch { /* throwing frame: no GPU passes */ }
  gpuCache.set(layers, has)
  return has
}

/** Short-lived animation drawn over the sampled frame: the entrance, a change dissolve from the previous frame, or the exit (held blank at the end). */
type Transient =
  | { kind: 'enter'; t0: number | null }
  | { kind: 'change'; t0: number | null; prev: DotInstance[] }
  | { kind: 'exit'; t0: number | null; delay: number; mask?: MaskName; duration: number }
  | { kind: 'burst'; t0: number | null; seconds: number }
  | { kind: 'spring'; t0: number | null; data: Record<string, number> }
  | { kind: 'migrate'; t0: number | null; m: Migration; delay: number; duration: number; back: boolean; out: DotInstance[] }

/** Field → Grid Sampler → Renderer. Picks SVG for sparse static output, Canvas above ~2000 dots or when animated. */
export function DotCanvas({ field, layers, data, grid, style, theme = dot480, animated, fps, tick = 0, boardOrder, burst, renderer, enter, exit, migrate, change = 'ign', springKeys, handover, onMode, className, controls, onInput, onEngage, playing, prepare, localState, onDraw }: DotCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const svgRef = useRef<HTMLDivElement>(null)
  const reducedMotion = usePrefersReducedMotion()
  const motion = !!animated && !reducedMotion
  // reduced motion: a game the visitor started takes the clock until it ends, the card leaves view or the page hides
  const [playRun, setPlayRun] = useState(false), stopPlay = useCallback(() => setPlayRun(false), [])
  const playable = !!animated && reducedMotion && !!playing && !!layers, play = playable && playRun
  // the observed element is whichever renderer is mounted; `mode` is stable for animated cards (always canvas unless forced)
  const onScreen = useOnScreen(renderer === 'svg' ? svgRef : canvasRef, motion || playable, stopPlay)
  // live = drawn imperatively from the master clock (no React render per frame; the clock itself pauses
  // while the page is hidden). Otherwise the card is one sampled frame: t=0 for animated cards under
  // reduced motion or off-screen, `tick` for wall-clock cards.
  // the hook tells `onEngage` when a hold grabs the card and when it lets go, from the events that do it
  const raw = data ?? {}
  const input = useControlInput(controls, grid, raw, onInput, onEngage)
  const interactive = !!controls?.length && !!layers
  // engaged: a control is hovered, pressed or focused, so even a static card runs on the clock (glow, press
  // ripple and the marching focus ring read `t`); under reduced motion it stays a re-sampled still frame
  const engaged = interactive && !reducedMotion && !!(input.ix?.hover || input.ix?.pressed || input.ix?.focus || input.ix?.pointers?.some(p => p.up))
  const live = (((motion || play) && onScreen) || engaged) && !!layers
  useEffect(() => {
    if (!play) return
    const hide = () => { if (document.hidden) stopPlay() }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [play, stopPlay])

  // entrance: sampling waits for the stagger delay, so a board spreads its sampling cost over the stagger
  const [enterSpec] = useState(() => (enter && !motionReduced() ? enter : undefined))
  const [delayed, setDelayed] = useState(!enterSpec)
  useEffect(() => {
    if (!enterSpec) return
    const id = window.setTimeout(() => setDelayed(true), enterSpec.delay)
    return () => window.clearTimeout(id)
  }, [enterSpec])
  // a grid card (one with an entrance, under reduced motion too) then waits for its turn near the screen: one first
  // draw per task, on-screen cards first (./firstDraw.ts, #312). Its pixels stay the same; only when they are sampled moves
  const [gated] = useState(() => !!enter)
  const [granted, setGranted] = useState(!gated)
  const gl = useSyncExternalStore(subscribeDotGL, dotGL, dotGL)
  const forcedGL = renderer === 'webgl', waitForcedGL = forcedGL && gl === null
  const askedRef = useRef<Element | null>(null)
  useEffect(() => {
    if (!gated || !delayed || waitForcedGL) return
    const el = canvasRef.current ?? svgRef.current
    if (!el) { setGranted(true); return }
    askedRef.current = el
    return firstDraws().request(el, () => setGranted(true))
  }, [gated, delayed, waitForcedGL])

  // optional chunked warm-up (#778): split long lead-ins into small tasks before first draw
  const dataKey = JSON.stringify(raw), turn = delayed && granted, [rev, setRev] = useState(0)
  const bump = () => setRev(n => n + 1)
  const prep = prepare && turn ? prepare(raw, reducedMotion) : undefined
  // deps from `prepareDeps` (./staticFrame.ts, checked in Node): not a literal list, so the lint can't read it. `prep` counts
  // by presence only: each render makes a new runner, and that must not restart the one already running
  useEffect(() => prep?.(bump), prepareDeps(prepare, turn, rev, dataKey, reducedMotion, prep)) // eslint-disable-line react-hooks/exhaustive-deps

  // WebGL2 detection: gated behind `turn && !prep` so off-screen cards stay asleep on mount; live cards probe on frame 1
  const gpuWanted = !!(turn && !prep && !renderer && layers && (gpuCache.get(layers) ?? (!live && gpuLayers(layers, { ...raw }, grid))))
  const needsGL = gpuWanted || forcedGL, glPending = needsGL && gl === null
  useEffect(() => { if (needsGL) loadDotGL() }, [needsGL])
  const ready = turn && !prep && !glPending

  // a live card reads the latest interaction per frame; the static frame re-samples only on a committed change.
  // A live card draws every frame itself, so it skips the static sample (a data edit, or a board-shared key that
  // reaches every card on the board, would otherwise re-sample in render for nothing); it samples again on going static
  // under reduced motion every still frame says so (`ctx.reducedMotion`, engine/context.ts), at rest too: a loop then
  // shows its `settled` frame instead of its empty start (#238), and a card with a live world (the pond) keeps its
  // pristine still instead of forking on a tap (L-pond.md L3.5)
  const ix = live ? undefined : reducedMotion ? { ...input.ix, reducedMotion: true } : input.ix
  const dots = useDotField(layers ? { layers } : { field: field ?? (() => 0) }, grid, style, theme, animated ? 0 : tick, data, ready && !live, ix)
  const [held, setHeld] = useState<{ src: typeof layers; dots: DotInstance[] }>({ src: layers, dots })
  if (prepare && ready && !live && (held.src !== layers || held.dots !== dots)) setHeld({ src: layers, dots })
  const view = staticFrameView(held, layers, dots, ready, live)
  const pitch = grid.pitch ?? theme.gridPx
  const width = grid.cols * pitch, height = grid.rows * pitch
  // the still this card's own press (or a held key on its page) just re-sampled started (or resumed) a game: hand it the clock.
  // Keyed on the new still on purpose: `playing()` only says so after the press re-sampled it, and a later change to
  // `onScreen` or `playRun` must not restart a game the visitor left
  useEffect(() => {
    if (playable && !playRun && onScreen && !document.hidden && performance.now() - Math.max(input.inputAt.current, heldKeyTime()) < INPUT_CUT_MS && playing!()) setPlayRun(true)
  }, [dots]) // eslint-disable-line react-hooks/exhaustive-deps

  // the ref drives frames; the `transient` state only keeps the canvas renderer mounted while one runs
  // Transients start in layout effects on purpose (#207): each one starts from the frame on screen (`shownRef`) and
  // hands the clock a ref, and neither may be read or written during render. A `key` would remount the card and
  // drop that frame. The clock callbacks end them (`applyTransient`), like any subscription would.
  const transientRef = useRef<Transient | null>(enterSpec ? { kind: 'enter', t0: null } : null)
  const [transient, setTransient] = useState<Transient['kind'] | null>(enterSpec ? 'enter' : null)
  const shownRef = useRef<DotInstance[]>(dots), firstRef = useRef(true)
  // tick burst: a static card runs live for a moment after the tick (declared before the dissolve so it wins)
  const tickRef = useRef(tick)
  useLayoutEffect(() => {
    if (tickRef.current === tick) return
    tickRef.current = tick
    if (!burst || !layers || animated || reducedMotion || !ready || transientRef.current?.kind === 'exit') return
    transientRef.current = { kind: 'burst', t0: null, seconds: burst }
    setTransient('burst')
    // only a new `tick` gets past the first line: the other deps re-run it as a no-op
  }, [tick, burst, layers, animated, reducedMotion, ready])

  // data springs: re-target on every data change; a static card runs a `spring` transient that
  // re-samples with the interpolated values (and skips the dissolve), a live card reads them per frame
  const springsRef = useRef<DataSprings | null>(null), springGoalRef = useRef(''), springKickRef = useRef(false)
  const springKey = springKeys?.join(',') ?? ''
  // re-targets the springs on a data change only. What else it reads (ready, live, change, the input refs) decides how that
  // change lands; the frames it starts sample in `applyTransient`, from the latest render
  useLayoutEffect(() => {
    springKickRef.current = false
    if (!springKey) return
    const all = JSON.parse(dataKey) as Record<string, number>, target: Record<string, number> = {}
    for (const k of springKey.split(',')) if (typeof all[k] === 'number') target[k] = all[k]
    if (!springsRef.current) springsRef.current = new DataSprings(SPRING_HALFLIFE)
    const goal = JSON.stringify(target), springs = springsRef.current
    const moved = springGoalRef.current !== '' && springGoalRef.current !== goal
    springGoalRef.current = goal
    const now = sharedClock().time()
    // reduced motion / not yet entered / mid-entrance: jump straight to the new values
    if (reducedMotion || !ready || change === false || transientRef.current?.kind === 'enter') { springsRef.current = new DataSprings(SPRING_HALFLIFE); springsRef.current.set(target, now); return }
    // an active pointer drag owns its key and its demo handover directly until release
    const drag = input.dragKeys.current
    springs.set(target, now, drag.size ? k => drag.has(k) || k === handover : undefined)
    if (!moved || live || !layers || springs.settled(now)) return
    transientRef.current = { kind: 'spring', t0: null, data: all }
    springKickRef.current = true
    setTransient('spring')
  }, [dataKey, springKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // a new static frame (data edit, minute tick) dissolves from what is on screen now
  useLayoutEffect(() => {
    if (!ready) return
    if (live) { shownRef.current = dots; return }
    if (firstRef.current) { firstRef.current = false; shownRef.current = dots; return }
    if (sameFrame(shownRef.current, dots)) return
    if (springKickRef.current) { springKickRef.current = false; shownRef.current = dots; return }
    // direct manipulation (drag, key, hover, press) answers at once instead of dissolving
    if (performance.now() - input.inputAt.current < INPUT_CUT_MS) { shownRef.current = dots; return }
    const running = transientRef.current?.kind
    if (change !== false && !reducedMotion && (!running || running === 'change') && shownRef.current.length) {
      transientRef.current = { kind: 'change', t0: null, prev: shownRef.current }
      setTransient('change')
    }
    shownRef.current = dots
    // every pass leaves `shownRef` on `dots`, so a re-run for `change` or `reducedMotion` alone stops at `sameFrame`
  }, [dots, ready, live, change, reducedMotion, input.inputAt])

  // exit: dissolve out and hold blank; if the exit is called off (user came back), enter again
  const exitKey = exit && !reducedMotion ? `${exit.delay}|${exit.mask ?? ''}|${exit.duration ?? ''}` : ''
  // keyed on `exitKey`, which is `exit` by value: a board hands a new `exit` object each render, and that must not restart the exit
  useLayoutEffect(() => {
    const running = transientRef.current?.kind
    if (exitKey && exit) {
      transientRef.current = { kind: 'exit', t0: null, delay: exit.delay, mask: exit.mask, duration: exit.duration ?? EXIT_MS }
      setTransient('exit')
    } else if (running === 'exit') {
      transientRef.current = { kind: 'enter', t0: null }
      setTransient('enter')
    }
  }, [exitKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // migrate: fly the frame on screen into the target's dots and hold; cleared → fly back to the frame
  const migrateKey = migrate?.key ?? '', migrateTo = useRef<DotInstance[] | null>(null)
  // keyed on `migrate.key`, the prop's contract (a new key re-targets): `migrate` is a new object each render
  useLayoutEffect(() => {
    const start = (migrateDots: MigrateModule['migrate']) => {
      if (transientRef.current?.kind === 'exit') return
      const running = transientRef.current?.kind
      if (migrate) {
        migrateTo.current = migrate.to
        const m = migrateDots(shownRef.current, migrate.to, { stagger: .3, arc: .12, ease: ease.emphasized, ...migrate.options })
        transientRef.current = { kind: 'migrate', t0: null, m, delay: reducedMotion ? 0 : migrate.delay ?? 0, duration: reducedMotion ? 0 : migrate.duration ?? MIGRATE_MS, back: false, out: [] }
        setTransient('migrate')
      } else if (running === 'migrate' && migrateTo.current) {
        if (reducedMotion) { transientRef.current = null; setTransient(null); return }
        const m = migrateDots(migrateTo.current, shownRef.current, { stagger: .3, arc: .12, ease: ease.emphasized })
        transientRef.current = { kind: 'migrate', t0: null, m, delay: 0, duration: MIGRATE_MS, back: true, out: [] }
        setTransient('migrate')
      }
    }
    if (migrateModule) { start(migrateModule.migrate); return }
    if (!migrate) return // nothing ever migrated on this page: nothing to fly back
    let current = true
    loadMigrate().then(m => { if (current) start(m.migrate) }, (error: unknown) => console.error('DotCanvas: migrate failed to load', error))
    return () => { current = false }
  }, [migrateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(() => { let n = 0; for (const d of view) if (d.opacity > 0 && d.r > 0) n++; return n }, [view])
  // transients animate on canvas; a sparse card hands back to SVG when they finish
  // WebGL2 (P5): forced, or picked for a card whose layers carry GPU passes (`gpuIR` / `gpuValues`); it draws on the canvas surface
  // (`gpuWanted` above) when this browser can draw them; `gl` is the loaded renderer
  // a GPU timed too slow for the card's frame budget (engine/renderer/webgl/budget.ts, #626) draws it on the CPU instead
  const gpuCard = gpuWanted && !!gl && gl.webglReady() && !gl.gpuSlow()
  const webgl = forcedGL || gpuCard, gpuFade = useRef(1)
  const mode: RenderMode = renderer && !forcedGL ? renderer : (webgl || animated || live || transient || visible > CANVAS_THRESHOLD ? 'canvas' : 'svg')
  const markup = useMemo(() => mode === 'svg' ? renderSVG(view, width, height) : '', [mode, view, width, height])
  // wrapped per markup string: a TrustedHTML is an object, and React sets innerHTML again (a new <svg>) for a new one
  const svg = useMemo(() => markup && svgHtml(markup), [markup])
  // an SVG frame is drawn once per new dot list: it counts toward the dots this visit has drawn (src/site/stats.ts)
  // `visible` moves only with `view`, and so does `svg` (renderSVG draws exactly the dots `visible` counts): no double count
  useEffect(() => { if (svg) drawnStat.dots += visible }, [svg, visible])
  const scale = useBackingScale(canvasRef, mode === 'canvas', width)
  // tells the X-ray which renderer drew the card; it keeps that in a ref, so the report costs the owner no render
  useEffect(() => { onMode?.(webgl && mode === 'canvas' ? 'webgl' : mode) }, [mode, webgl, onMode])

  const bw = Math.round(width * scale), bh = Math.round(height * scale)
  // the canvas this card last drew on (null: none yet). A live first frame on another, blank one draws in one go (./firstFrame.ts)
  const paintedRef = useRef<HTMLCanvasElement | null>(null)
  // a heavy card's first live frame, sampled and traced in slices (./firstFrame.ts, #794): live frames wait for it, and
  // any other draw on the card cancels it. It outlives a re-subscription (the backing scale lands right after mount)
  const bandRef = useRef<{ canvas: HTMLCanvasElement; cancel: () => void } | null>(null)
  const stopBand = () => { bandRef.current?.cancel(); bandRef.current = null }
  // unmount only: the band's own task checks that its canvas is still the card's
  useEffect(() => () => { bandRef.current?.cancel(); bandRef.current = null }, [])
  const prepareCanvas = (canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d')
    if (!context) return null
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh }
    context.setTransform(scale, 0, 0, scale, 0, 0)
    return context
  }
  /**
   * `drawn` = the data this frame shows (dev latency probe: answers the input events it reflects); `fallback` = the whole
   * frame on the CPU (or a function sampling it), drawn when WebGL2 fails or the GPU is timed too slow for the frame. A
   * function returning null draws nothing this frame (the next live frame comes from the CPU path).
   */
  const draw = (canvas: HTMLCanvasElement, frame: DotInstance[], drawn: Record<string, number> = raw, passes: GPUPass[] = [], fallback: DotInstance[] | (() => DotInstance[] | null) = frame) => {
    const context = prepareCanvas(canvas)
    if (!context) return
    stopBand(); paintedRef.current = canvas
    context.clearRect(0, 0, width, height)
    if (!webgl || !gl || !gl.renderWebGL(context, frame, passes, theme, gpuFade.current, gl.GPU_FRAME_MS)) {
      const cpu = typeof fallback === 'function' ? fallback() : fallback
      if (cpu) renderCanvas(context, cpu)
      if (gpuCard && gl.gpuSlow()) bump()
    }
    drawnStat.dots += frame.length
    input.drawn(drawn)
  }
  /**
   * Draw a struct-of-arrays frame (live frames without a transient: sampled into a buffer here or in the worker).
   * A worker frame may come rasterized already: then it is one blit, if it still matches the backing size.
   */
  const drawBuffer = (canvas: HTMLCanvasElement, buf: DotBuffer, drawn: Record<string, number>, bitmap?: ImageBitmap, prev?: DotBuffer) => {
    const context = canvas.getContext('2d')
    if (!context) { bitmap?.close(); return }
    stopBand(); paintedRef.current = canvas
    const resized = canvas.width !== bw || canvas.height !== bh
    if (resized) { canvas.width = bw; canvas.height = bh }
    if (bitmap && bitmap.width === canvas.width && bitmap.height === canvas.height) {
      context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, bw, bh); context.drawImage(bitmap, 0, 0)
    } else if (prev && !resized) {
      renderCanvasDirty(context, buf, prev, width, height, scale, undefined, splitChunk())
    } else {
      context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, width, height)
      renderCanvasBuffer(context, buf, undefined, splitChunk())
    }
    drawnStat.dots += buf.n
    bitmap?.close()
    input.drawn(drawn)
  }
  /**
   * The banded first frame is done: fill it at the backing size of the latest render, as `drawBuffer` draws a full frame
   * (an Effect Event: the band started in an earlier subscription, before the backing scale was measured).
   */
  const bandDone = useEffectEvent((canvas: HTMLCanvasElement, f: BandFrame, drawn: Record<string, number>) => {
    bandRef.current = null
    const context = canvasRef.current === canvas ? canvas.getContext('2d') : null
    if (!context) return
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh }
    context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, width, height)
    if (f.fill) f.fill(context); else renderCanvasBuffer(context, f.buf, undefined, splitChunk())
    paintedRef.current = canvas
    drawnStat.dots += f.buf.n
    input.drawn(drawn)
  })
  /** Apply the running transient (if any) to a frame at clock time `t`; ends it when complete. */
  const applyTransient = (frame: DotInstance[], t: number): DotInstance[] => {
    const tr = transientRef.current
    if (!tr) return frame
    if (tr.t0 === null) tr.t0 = t
    const elapsed = t - tr.t0, geometry = { cols: grid.cols, rows: grid.rows, pitch }
    if (tr.kind === 'burst') {
      if (elapsed >= tr.seconds || !layers) { transientRef.current = null; setTransient(null); return frame }
      return sampleLayers(layers({ t: elapsed, since: elapsed, data: raw, grid, ...input.ixRef.current }), grid, style, theme)
    }
    if (tr.kind === 'exit') {
      // never ends on its own: the blank frame holds until the card unmounts or the exit is cleared
      const p = ease.accelerate(Math.min(1, Math.max(0, (elapsed - tr.delay / 1000) / (tr.duration / 1000))))
      gpuFade.current = 1 - p
      return revealDots(frame, { ...geometry, p, mask: maskByName(tr.mask), edge: .06, exit: true })
    }
    if (tr.kind === 'enter') {
      const p = ease.decelerate(elapsed / ((enterSpec?.duration ?? motionDuration.enter) / 1000))
      gpuFade.current = Math.min(1, Math.max(0, p))
      if (p >= 1) { transientRef.current = null; setTransient(null); return frame }
      return revealDots(frame, { ...geometry, p, mask: maskByName(enterSpec?.mask), edge: .06 })
    }
    if (tr.kind === 'migrate') {
      // forward holds on the target (until cleared); the way back ends on the live frame
      const p = tr.duration > 0 ? Math.min(1, Math.max(0, (elapsed - tr.delay / 1000) / (tr.duration / 1000))) : 1
      if (tr.back && p >= 1) { transientRef.current = null; setTransient(null); return frame }
      return tr.m.dots(p, tr.out)
    }
    if (tr.kind === 'spring') {
      const springs = springsRef.current, now = sharedClock().time()
      if (!springs || springs.settled(now) || !layers) { transientRef.current = null; setTransient(null); return frame }
      const d = { ...tr.data, ...springs.at(now) }
      try { return sampleLayers(layers({ t: animated ? 0 : tick, frame: 0, data: d, grid, ...input.ixRef.current }), grid, style, theme) }
      catch { transientRef.current = null; setTransient(null); return frame }
    }
    const p = ease.standard(elapsed / (CHANGE_MS / 1000))
    if (p >= 1) { transientRef.current = null; setTransient(null); return frame }
    return transitionDots(tr.prev, frame, { ...geometry, p, mask: maskByName(change || undefined), edge: .05 })
  }

  /**
   * One frame of a static card's transient. An Effect Event, so the clock's frames read the latest render: a burst, a
   * spring or a heavy card's entrance that is running when the data, theme or dot style change draws with the new ones.
   * As a closure in the subscription below it kept the props it subscribed with until the transient ended.
   */
  const transientFrame = useEffectEvent((canvas: HTMLCanvasElement, t: number, remote: RemoteSampler | null) => {
    const tr = transientRef.current
    if (remote && !remote.failed && tr?.kind === 'enter' && tr.t0 !== null) {
      const p = ease.decelerate((t - tr.t0) / ((enterSpec?.duration ?? motionDuration.enter) / 1000))
      const { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap } = style
      const g = { cols: grid.cols, rows: grid.rows, pitch: grid.pitch }, s = { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }
      if (p < 1) { remote.request(t, 0, raw, g, s, theme, { w: bw, h: bh, scale, split: splitChunk() }, { p, mask: enterSpec?.mask, edge: .06 }); return }
    }
    draw(canvas, applyTransient(shownRef.current, t))
  })
  // transient on a static card: a short-lived 30 fps clock subscription (first frame drawn before paint). The deps start
  // and stop it; what it reads besides only matters when it starts (the turn order, whether the worker draws the
  // entrance), and its frames go through `transientFrame`
  useLayoutEffect(() => {
    if (!ready || !transient || live || mode !== 'canvas') return
    const canvas = canvasRef.current
    if (!canvas) return
    if (skipsEntrance(transient, motion, onScreen)) { transientRef.current = null; gpuFade.current = 1; setTransient(null); return }
    const clock = sharedClock()
    transientFrame(canvas, clock.time(), null)
    // a board card's entrance takes turns like a live card (#312): cards entering together redraw on alternate frames
    const order = transient === 'enter' ? boardOrder : undefined
    // a heavy card's entrance frames come from the sample worker, rasterized, as a live card's do (#794): redrawing its
    // ~6000 dots here at 30 fps held the main thread ~20 ms a frame on a phone-sized category page. A light card keeps
    // this thread, so a page of light cards (home, ALL) doesn't start the worker before its first paint. The last frame
    // (p = 1) is the static frame drawn here, so the card ends on the same pixels.
    const remote = transient === 'enter' && !webgl && layers && visible > WORKER_ENTER_DOTS ? remoteSampler(layers, (buf, _t, bitmap) => { if (transientRef.current?.kind === 'enter') drawBuffer(canvas, buf, raw, bitmap); else bitmap?.close() }) : null
    const onFrame = (t: number) => transientFrame(canvas, t, remote)
    const off = clock.subscribe({ fps: 30, order, staggerable: () => transientRef.current?.kind === 'enter', onFrame })
    return () => { off(); remote?.dispose() }
  }, [ready, transient, live, mode, width, height, scale, onScreen]) // eslint-disable-line react-hooks/exhaustive-deps

  // static frame (also the paused / reduced-motion frame of an animated card). Draws once per run, from this render; every
  // input of the still it draws (layers, data, tick, ix, grid, style, theme) also re-samples `dots`, so it never misses one.
  // `draw` and `raw` are new each render, and redrawing the static frame on every render would be waste
  const keepStatic = keepStaticCanvas(held, layers, ready, live)
  useEffect(() => {
    if (keepStatic || mode !== 'canvas' || live || transient) return
    const canvas = canvasRef.current
    if (!canvas) return
    if (!ready) { draw(canvas, view); return }
    const still = gpuCard && gl && layers ? gl.gpuStill(layers, { t: animated ? 0 : tick, data: { ...raw }, grid, ...ix }, grid, style, theme) : null
    if (still) draw(canvas, still.dots, raw, still.passes, dots); else draw(canvas, dots)
  }, [ready, keepStatic, mode, live, transient, dots, view, width, height, scale, gpuCard]) // eslint-disable-line react-hooks/exhaustive-deps
  // the first frame is on screen (drawn by the effects above, in this same commit): the next grid card may go
  useEffect(() => {
    if (!ready) return
    if (askedRef.current) { firstDraws().done(askedRef.current); askedRef.current = null }
    if (!live) onDraw?.()
  }, [ready, live, onDraw])

  // live frames straight from the master clock; a throwing frame keeps the last good one on screen
  const { cols, rows, pitch: gridPitch } = grid
  const { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap, sizeCurve } = style
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null)
  // a layout effect, so a static card that just became engaged (SVG → canvas) never shows a blank canvas.
  // The deps list every value its frames read that can change while the card stays live (`bw`, `bh` and `pitch` through
  // `width`, `height`, `scale` and `theme`). Left out: refs and the card's own callbacks (`input.*`, `playing`, `localState`,
  // fixed per card), the render's `draw` / `drawBuffer` / `applyTransient` (new each render: re-subscribing on each would
  // drop the worker sampler), `onDraw` (it changes with the data or the card, both deps) and `renderer` (a change that
  // matters moves `webgl` or `mode`)
  useLayoutEffect(() => {
    if (!live || !ready || mode !== 'canvas' || !layers) return
    const canvas = canvasRef.current
    if (!canvas) return
    // the worker gets the style's plain fields (it takes a size curve from the card, src/workers/protocol.ts)
    const g = { cols, rows, pitch: gridPitch }, s = { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }, ls = sizeCurve ? { ...s, sizeCurve } : s
    const frameData = JSON.parse(dataKey) as Record<string, number>
    let failed = false
    const bindLive = input.bindLive
    // P5-B: a registered preset card is sampled in the worker (main thread only draws). On this thread instead
    // while a transient runs, while a control is engaged (input answers without a worker round trip), for a light
    // card's first frame and when no worker is available — into a reused DotBuffer unless a transient needs DotInstance[]
    let local = acquireDotBuffer(cols * rows), prev = acquireDotBuffer(cols * rows), hasPrev = false
    let engagedAt = -Infinity
    const replies = createReplyGuard()
    // a card page's held key (`WidgetPreset.keys`) engages the card too: a game the worker draws idle sees the press here (#781)
    const engagedNow = () => { const ix = input.ixRef.current, now = performance.now(); if (ix && (ix.hover || ix.pressed || ix.focus || ix.pointers?.length)) engagedAt = now; return now - Math.max(engagedAt, heldKeyTime()) < SETTLE_MS }
    const liveLocal = () => engagedNow() || !!localState?.()
    const remote = webgl || play ? null : remoteSampler(layers, (buf, _rt, bitmap, seq) => { const kind = transientRef.current?.kind; if ((!kind || kind === 'enter') && !liveLocal() && replies.accept(seq)) { hasPrev = false; drawBuffer(canvas, buf, frameData, bitmap) } else bitmap?.close() })
    const rm = play ? PLAYING : undefined
    let gpuNext = -Infinity
    const enterP = (t: number) => {
      const tr = transientRef.current
      if (tr?.kind !== 'enter') return -1
      if (tr.t0 === null) tr.t0 = t
      const dur = (enterSpec?.duration ?? motionDuration.enter) / 1000
      const p = dur > 0 ? ease.decelerate((t - tr.t0) / dur) : 1
      gpuFade.current = Math.min(1, Math.max(0, p))
      if (p >= 1) { transientRef.current = null; setTransient(null); return 1 }
      return p
    }
    const frameAt = (t: number, frame: number, sync: boolean) => {
      const d = springKey && springsRef.current ? { ...frameData, ...springsRef.current.at(sharedClock().time()) } : frameData
      // P5-A: GPU passes leave the CPU sample and are drawn by WebGL2 under the rest, on this thread (all CPU when WebGL2 is unavailable or lost)
      // a GPU frame that ran long spaces out the next ones, so drawing takes at most a third of the main thread (#626).
      // The frame that finds the GPU too slow draws nothing: sampling the whole card here held the main thread for
      // ~150 ms on a CI runner, and the next frame samples it off the main thread (the worker) once the card re-renders (#643)
      // a banded first frame is still being sampled: it shows first, then the clock's frames go on
      if (bandRef.current && !sync) return
      const useGL = !!(webgl && gl && gl.webglReady() && !gl.gpuSlow())
      const start = useGL ? performance.now() : 0
      if (useGL && !sync && start < gpuNext) return
      const tr = transientRef.current, entering = tr?.kind === 'enter'
      const p = !useGL && entering ? enterP(t) : -1
      if (!useGL && (!tr || entering) && remote && !remote.failed && !sync && !liveLocal()) {
        replies.requested(remote.request(t, frame, d, g, s, theme, { w: bw, h: bh, scale, split: splitChunk() }, p >= 0 && p < 1 ? { p, mask: enterSpec?.mask, edge: .06 } : undefined), t)
        return
      }
      const all = layers({ t, frame, data: d, grid: g, ...input.ixRef.current, ...rm })
      if (sync) {
        if (!renderer && gpuCache.get(layers) === undefined) {
          const has = hasGPULayers(all); gpuCache.set(layers, has)
          if (has) { liveCanvasRef.current = null; bump(); return }
        }
        onDraw?.(all.map(l => l.field.text))
        // a heavy card's first frame is sampled and traced in slices of a few ms, then filled at once (./firstFrame.ts,
        // #794): in one go it was the card page's long task. The canvas keeps what it shows until then
        if (!useGL && bandFirstFrame({ local: liveLocal(), transient: tr?.kind, remounted: paintedRef.current !== null && paintedRef.current !== canvas }, () => estimateDots(all, g))) {
          stopBand()
          bandRef.current = { canvas, cancel: runBands(bandSteps(all, g, ls, theme, splitChunk()), f => bandDone(canvas, f, frameData)) }
          return
        }
      }
      if (useGL) {
        hasPrev = false
        const { cpu, passes } = gl!.splitGPULayers(all, g, ls, gridPitch ?? theme.gridPx)
        draw(canvas, applyTransient(sampleLayers(cpu, g, ls, theme), t), frameData, passes, () => gl!.gpuSlow() ? null : applyTransient(sampleLayers(all, g, ls, theme), t))
        gpuNext = gl!.nextFrameAt(start, performance.now() - start)
      } else if (p === 0) {
        hasPrev = false; local.n = 0; drawBuffer(canvas, local, frameData)
      } else if (tr && !entering) {
        hasPrev = false
        draw(canvas, applyTransient(sampleLayers(all, g, ls, theme), t), frameData)
      } else {
        const from = p < 0 && hasPrev ? prev : undefined
        const next = sampleLayersInto(all, g, ls, theme, local, from)
        if (p > 0 && p < 1) revealBuffer(next, { cols, rows, pitch, p, mask: maskByName(enterSpec?.mask), edge: .06 })
        drawBuffer(canvas, next, frameData, undefined, from)
        if (p < 0) { const swap = prev; prev = local; local = swap; hasPrev = true } else hasPrev = false
      }
      replies.drewLocal()
    }
    const sub = {
      fps: fps ?? (motion || play ? 12 : 30),
      order: boardOrder,
      staggerable: () => !webgl && (!transientRef.current || transientRef.current.kind === 'enter') && !engagedNow(),
      onFrame(t: number, frame: number, sync = false) {
        try { frameAt(t, frame, sync) }
        catch (error) {
          if (!failed) console.error('DotCanvas: frame failed, keeping the last good frame', error)
          failed = true
        }
        // the game ended (or paused itself): back to a still
        if (play && !playing!()) setPlayRun(false)
      },
    }
    // input invalidates this subscriber, so feedback lands on the next animation frame rather than the next fps tick.
    // Drawn before paint: the first frame on a freshly mounted canvas, and the frame right after this card's own
    // input committed new data (an edit must not wait for the next fps tick, 12 fps on animated cards). Other
    // re-subscriptions (e.g. a board-shared key edited on another card) wait for their tick, so one edit never
    // samples the whole board at once.
    if (liveCanvasRef.current !== canvas || performance.now() - input.inputAt.current < INPUT_CUT_MS) {
      liveCanvasRef.current = canvas
      const { t, frame } = quantizeTime(sharedClock().time(), sub.fps)
      sub.onFrame(t, frame, true)
    }
    const off = sharedClock().subscribe(sub), unbind = bindLive(sub)
    return () => { off(); unbind(); remote?.dispose(); releaseDotBuffer(local); releaseDotBuffer(prev) }
  }, [live, ready, mode, webgl, gl, layers, cols, rows, gridPitch, shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap, sizeCurve, theme, dataKey, springKey, fps, motion, play, width, height, scale, boardOrder]) // eslint-disable-line react-hooks/exhaustive-deps

  // C7 display skins: post-raster stage around the surface (src/components/skins/); OLED = no-op wrapper
  const surface = <DisplaySurface mode={mode} dots={view} running={live || !!transient} fps={transient ? 30 : fps ?? (motion || play ? 12 : 30)} cols={grid.cols} rows={grid.rows} width={width} height={height} accent={theme.dotActive}>{mode === 'canvas'
    ? <canvas ref={canvasRef} className={className} style={{ width: '100%', height: 'auto', display: 'block', aspectRatio: `${width} / ${height}` }} aria-hidden="true" />
    : <div ref={svgRef} className={`dot-svg ${className ?? ''}`} style={{ aspectRatio: `${width} / ${height}`, width: '100%', height: 'auto' }} dangerouslySetInnerHTML={{ __html: svg }} aria-hidden="true" />}</DisplaySurface>
  if (!interactive) return surface
  // the root shows exactly the grid, so pointer coordinates map straight to cells (and it holds pointer capture)
  return (
    <div className="dot-a11y-root" {...input.handlers}>
      {surface}
      <ControlOverlay controls={controls!} grid={grid} data={raw} input={input} />
    </div>
  )
}
