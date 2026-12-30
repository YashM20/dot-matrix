import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { MaskName } from '../engine/motion'
import { renderSVG } from '../engine/renderer/svgRenderer'
import { svgHtml } from '../lib/trusted'
import { countVisible, gpuCache, pickMode, type RenderMode } from './renderMode'
import { dotGL, loadDotGL, subscribeDotGL } from './glLoader'
import type { MigrateOptions } from '../engine/migrate'
import type { Control, ControlPatch, DotInstance, DotStyle, Field, GridConfig, Layer, ThemeTokens } from '../engine'
// first-load code imports engine modules by path; a value import from the `../engine` barrel pulls every engine
// module a lazy board uses into first load (docs/LIVING-MATTER-PLAN.md §6, F0.11). Type imports are fine.
import { dot480 } from '../engine/theme/tokens'
import type { WidgetContext } from '../widgets/types'
import { useDotField, type DotFieldOptions } from '../hooks/useDotField'
import { drawn as drawnStat } from '../site/stats'
import type { ControlInput } from '../hooks/useControlInput'
import { heldKeyTime, pressTime } from '../hooks/heldKey'
import { Interactive } from './interactive'
import { NO_INPUT } from './inputLayer'
import { firstDraws } from './firstDraw'
import { useCanvasDraw } from './useCanvasDraw'
import { useLiveFrames } from './useLiveFrames'
import { useStaticFrames, type SettledFrame } from './useStaticFrames'
import { playFromPress, stepTransient, type Transient } from './transients'
import { useTransients } from './useTransients'
import { BAND_DRAW_DOTS, maybeLoadCanvasBands } from './bandsLoader'
import { needMainSample, prepareDeps, staticFrameView, usesWorkerEnter, warmAt } from './staticFrame'
import { warmWorker, workerAvailable, workerPresetId, workerReady, workerRunning } from '../workers/client'
import { DisplaySurface } from './skins/DisplaySurface'
// card touch policy (pan-y drag pads, engaged state): every interactive surface needs it, the essay's figures too;
// ./touch.css is pulled into each page's stylesheet by src/index.css and src/blog/blog.css (#198)
import { shapeExt } from '../engine/renderer/ext'
import { reducedMotion as motionReduced } from '../site/motion'
import { useBackingScale, useOnScreen, usePrefersReducedMotion } from './canvasHooks'
import { afterDelay } from './enterTimer'
import { postTask } from '../widgets/slices'
import { markDrawn } from './waitSign'

// the squares WebGL join hook (src/engine/squares/gl.ts): its own chunk, fetched by DotGL on the first join frame.
// Set here because this is main-thread code: the sample worker's build inlines every import() it can reach.
shapeExt.glLoad = () => import('../engine/squares/gl').then(m => { shapeExt.gl = m.glJoin })

export type { RenderMode }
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
  /** Optional chunked warm-up before first draw (`WidgetPreset.prepare`, #778); `at` reads the first live frame's t (#794). */
  prepare?: (data: Record<string, number>, reducedMotion: boolean, at?: () => number) => ((done: () => void, ahead?: boolean) => () => void) | undefined
  /** True once a card has live local state mutated by input: stays on the main thread (#781). */
  localState?: () => boolean
  /** Called once the card has drawn (`text` set on live frames so `DotWidget` skips a second `layers()` pass). */
  onDraw?: (text?: (string | undefined)[]) => void
}

/**
 * Field → Grid Sampler → Renderer. Picks SVG for sparse static output, Canvas above ~2000 dots or when animated.
 * A card with controls draws through the input layer (./inputLayer.ts, its own chunk), which wraps `DotCanvasBody`.
 */
export function DotCanvas(props: DotCanvasProps) {
  return props.controls?.length && props.layers ? <Interactive {...props} /> : <DotCanvasBody {...props} input={NO_INPUT} />
}

/** The card's surface; `input` is the input layer's (./InteractiveCanvas.tsx) or `NO_INPUT`. */
export function DotCanvasBody({ field, layers, data, grid, style, theme = dot480, animated, fps, tick = 0, boardOrder, burst, renderer, enter, exit, migrate, change = 'ign', springKeys, handover, onMode, className, controls, playing, prepare, localState, onDraw, input }: DotCanvasProps & { input: ControlInput }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const svgRef = useRef<HTMLDivElement>(null)
  const reducedMotion = usePrefersReducedMotion()
  const motion = !!animated && !reducedMotion
  // reduced motion: a game the visitor started takes the clock until it ends, the card leaves view or the page hides
  const [playRun, setPlayRun] = useState(false)
  const playable = !!animated && reducedMotion && !!playing && !!layers, play = playable && playRun
  // the observed element is whichever renderer is mounted; `mode` is stable for animated cards (always canvas unless forced)
  const onScreen = useOnScreen(renderer === 'svg' ? svgRef : canvasRef, motion || playable, () => setPlayRun(false))
  // live = drawn imperatively from the master clock (no React render per frame; the clock itself pauses
  // while the page is hidden). Otherwise the card is one sampled frame: t=0 for animated cards under
  // reduced motion or off-screen, `tick` for wall-clock cards.
  const raw = data ?? {}
  const interactive = !!controls?.length && !!layers
  // engaged: a control is hovered, pressed or focused, so even a static card runs on the clock (glow, press
  // ripple and the marching focus ring read `t`); under reduced motion it stays a re-sampled still frame
  const engaged = interactive && !reducedMotion && !!(input.ix?.hover || input.ix?.pressed || input.ix?.focus || input.ix?.pointers?.some(p => p.up))
  const live = (((motion || play) && onScreen) || engaged) && !!layers
  useEffect(() => {
    if (!play) return
    const hide = () => { if (document.hidden) setPlayRun(false) }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [play])

  // entrance: sampling waits for the stagger delay, so a board spreads its sampling cost over the stagger
  const [enterSpec] = useState(() => (enter && !motionReduced() ? enter : undefined))
  const [delayed, setDelayed] = useState(!enterSpec)
  // on the page's shared timer (./enterTimer.ts, #794): a grid's cards share one timeout and unmount without clearing any
  useEffect(() => enterSpec ? afterDelay(enterSpec.delay, () => setDelayed(true)) : undefined, [enterSpec])
  // a grid card (one with an entrance, under reduced motion too) then waits for its turn near the screen: one first
  // draw per task, on-screen cards first (./firstDraw.ts, #312). Its pixels stay the same; only when they are sampled moves
  const [gated] = useState(() => !!enter)
  const [granted, setGranted] = useState(!gated)
  const gl = useSyncExternalStore(subscribeDotGL, dotGL, dotGL)
  const forcedGL = renderer === 'webgl', waitForcedGL = forcedGL && gl === null
  // a card that warms up gives its turn back while it warms, so the ready cards behind it draw meanwhile, and asks again
  // once warm (`rejoin`, #929). `askedRef` is set from the first ask to the first draw; `turnRef` cancels the latest ask
  const askedRef = useRef<Element | null>(null), turnRef = useRef<(() => void) | null>(null)
  const [rejoin, setRejoin] = useState(false)
  useEffect(() => () => turnRef.current?.(), [])
  useEffect(() => {
    if (!gated || !delayed || waitForcedGL) return
    const el = canvasRef.current ?? svgRef.current
    if (!el) { setGranted(true); return }
    askedRef.current = el
    turnRef.current = firstDraws().request(el, () => setGranted(true), !!prepare)
  }, [gated, delayed, waitForcedGL]) // eslint-disable-line react-hooks/exhaustive-deps -- `prepare` is read once, at the ask

  // optional chunked warm-up (#778): split long lead-ins into small tasks before first draw. A live card warms up to the
  // time its first live frame will draw at (`warmAt`, the shared clock, #794)
  const dataKey = JSON.stringify(raw), turn = delayed && granted, [rev, setRev] = useState(0)
  const bump = () => setRev(n => n + 1)
  const prep = prepare && turn ? prepare(raw, reducedMotion, warmAt(motion, fps)) : undefined
  // deps from `prepareDeps` (./staticFrame.ts, checked in Node): not a literal list, so the lint can't read it. `prep` counts
  // by presence only: each render makes a new runner, and that must not restart the one already running. A card alone on
  // its page (no grid queue) warms ahead of the page's other queued work, so the rest of the page's render waits for it
  useEffect(() => {
    let alive = true
    if (prep && motion && !gated) postTask(() => { if (alive) maybeLoadCanvasBands(grid.cols * grid.rows) })
    const el = askedRef.current
    if (prep && el) firstDraws().release(el)
    const stop = prep?.(el ? () => { setRejoin(true); turnRef.current = firstDraws().request(el, () => setRejoin(false)); bump() } : bump, !gated)
    return () => { alive = false; stop?.() }
  }, prepareDeps(prepare, turn, rev, dataKey, reducedMotion, prep)) // eslint-disable-line react-hooks/exhaustive-deps

  // WebGL2 detection: gated behind `turn && !prep` so off-screen cards stay asleep on mount; both live and static cards
  // probe on their first frame (in the worker or in `useDotField`'s effect, never during React render) and report via
  // `gpuFound`: the compiler keeps the cache read below in a memo slot keyed on the props it reads
  const [gpuFound, setGpuFound] = useState<{ layers: unknown } | null>(null)
  const gpuWanted = !!(turn && !prep && !renderer && layers && (gpuFound?.layers === layers || !!gpuCache.get(layers)))
  const needsGL = gpuWanted || forcedGL, glPending = needsGL && gl === null
  useEffect(() => { if (needsGL) loadDotGL() }, [needsGL])
  const ready = turn && !prep && !glPending && !rejoin

  // the `transient` state lives here so `useDotField` knows when a static card's entrance runs in the sample worker (#794)
  const [transient, setTransient] = useState<Transient['kind'] | null>(enterSpec ? 'enter' : null)
  const [enterFailed, setEnterFailed] = useState(false)
  const [denseEnter, setDenseEnter] = useState(false)
  const [denseCanvas, setDenseCanvas] = useState<{ layers: unknown } | null>(null)
  const [bootRace, setBootRace] = useState(false)
  const [settled, setSettled] = useState<SettledFrame | null>(null)
  const onBufferRef = useRef<NonNullable<DotFieldOptions['onBufferRef']>['current']>(undefined)
  const pagePaintedRef = useRef(false)
  useEffect(() => {
    let on = true, id2 = 0
    const id1 = requestAnimationFrame(() => { if (on) id2 = requestAnimationFrame(() => { if (on) pagePaintedRef.current = true }) })
    return () => { on = false; cancelAnimationFrame(id1); cancelAnimationFrame(id2) }
  }, [])
  if ((live || (transient && transient !== 'enter')) && settled) setSettled(null)
  if ((live || transient !== 'enter') && bootRace) setBootRace(false)
  const workerEnter = usesWorkerEnter({ ready, live, transient, webgl: forcedGL || gpuWanted, svg: renderer === 'svg', workerPreset: !!(layers && workerPresetId(layers)), workerOk: ready && workerAvailable(), workerActive: ready && workerRunning(), dense: denseEnter, failed: enterFailed })
  const canStartWorker = !!(ready && !live && transient === 'enter' && !workerEnter && !forcedGL && !gpuWanted && renderer !== 'svg' && layers && workerPresetId(layers) && workerAvailable() && !enterFailed)

  // a live card reads the latest interaction per frame; a dense static card starts the worker (racing a banded
  // main-thread preview while the worker boots so 1x paints right away), and once the worker is running later cards
  // skip main-thread sampling altogether (#794).
  const ix = live ? undefined : reducedMotion ? { ...input.ix, reducedMotion: true } : input.ix
  const { dots, ready: dotsReady, key: fieldKey } = useDotField(layers ? { layers } : { field: field ?? (() => 0) }, grid, style, theme, animated ? 0 : tick, data, needMainSample({ ready, live, workerEnter, bootRace }), ix, {
    settled, inputAt: input.inputAt, onGPU: found => setGpuFound({ layers: found }),
    onDense: canStartWorker ? found => { if (warmWorker(found)) { setDenseEnter(true); if (!workerReady()) setBootRace(true) } } : undefined,
    onCanvas: !renderer ? found => setDenseCanvas({ layers: found }) : undefined,
    onBufferRef, onBufferSettled: setSettled,
    sampleAhead: !gated ? { canvas: canvasRef, painted: pagePaintedRef } : undefined, stateful: !!(playing || localState),
  })
  const [held, setHeld] = useState<{ src: typeof layers; dots: DotInstance[] }>({ src: layers, dots })
  if (prepare && ready && !live && dotsReady && (held.src !== layers || held.dots !== dots)) setHeld({ src: layers, dots })
  const view = staticFrameView(held, layers, dots, ready && dotsReady, live)
  const pitch = grid.pitch ?? theme.gridPx
  const width = grid.cols * pitch, height = grid.rows * pitch
  // the still this card's own press (or a held key on its page) just re-sampled started (or resumed) a game: hand it the clock.
  // Keyed on the new still on purpose: `playing()` only says so after the press re-sampled it. Each press starts at most
  // one run, however late its still lands (`playFromPress`, ./transients.ts): every still and every start or end of a run
  // marks the presses before it seen, so a later change to `onScreen` or `playRun` never restarts a game the visitor left.
  // It sets state from an effect because nothing sooner knows: the game's own state (`playing()`) says so only once that
  // still is drawn, and the press time is a ref. A held key from an earlier page is seen already. The press a still
  // answers is read as it commits (a layout effect): a key that lands before its passive effect runs belongs to the next
  // still, and marking it seen here would leave the game stopped
  const pressSeen = useRef(heldKeyTime()), pressAtStill = useRef(-Infinity)
  const see = (press: number) => { pressSeen.current = Math.max(pressSeen.current, press) }
  useLayoutEffect(() => { pressAtStill.current = pressTime(input.inputAt.current) }, [dots, input.inputAt])
  useEffect(() => {
    const press = pressAtStill.current, start = playFromPress({ press, seen: pressSeen.current, playable, running: playRun, onScreen, hidden: document.hidden, playing: playing ?? (() => false) })
    see(press)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the game after the commit, see above
    if (start) setPlayRun(true)
  }, [dots]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { see(pressTime(input.inputAt.current)) }, [play, input.inputAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const { transientRef, shownRef, springsRef, springKey } = useTransients({ enterSpec, tick, burst, layers, animated, reducedMotion, ready, dotsReady, live, dots, transient, setTransient, change, dataKey, springKeys, handover, input, exit, migrate })

  const visible = countVisible(view)
  // transients animate on canvas; a sparse card hands back to SVG when they finish
  // WebGL2 (P5): forced, or picked for a card whose layers carry GPU passes (`gpuIR` / `gpuValues`); it draws on the canvas surface
  // (`gpuWanted` above) when this browser can draw them; `gl` is the loaded renderer
  // a GPU timed too slow for the card's frame budget (engine/renderer/webgl/budget.ts, #626) draws it on the CPU instead
  const gpuCard = gpuWanted && !!gl && gl.webglReady() && !gl.gpuSlow()
  const webgl = forcedGL || gpuCard, gpuFade = useRef(1)
  const mode = pickMode(renderer, { webgl, animated, live, transient: !!transient, visible: !dotsReady && denseCanvas?.layers === layers ? BAND_DRAW_DOTS : visible })
  // memoized by hand: the compiler leaves both of these to run on every render (it doesn't memoize what it takes for a
  // plain value), and the markup walks every dot. Wrapped per markup string: a TrustedHTML is an object, and React sets
  // innerHTML again (a new <svg>) for a new one
  const markup = useMemo(() => mode === 'svg' ? renderSVG(view, width, height) : '', [mode, view, width, height])
  const svg = useMemo(() => markup && svgHtml(markup), [markup])
  // an SVG frame is drawn once per new dot list: it counts toward the dots this visit has drawn (src/site/stats.ts)
  // `visible` moves only with `view`, and so does `svg` (renderSVG draws exactly the dots `visible` counts): no double count.
  // The first one with dots takes the card's loading sign away (./waitSign.ts, #919)
  useEffect(() => { if (svg) { drawnStat.dots += visible; if (visible) markDrawn(svgRef.current) } }, [svg, visible])
  const scale = useBackingScale(canvasRef, mode === 'canvas', width)
  // tells the X-ray which renderer drew the card; it keeps that in a ref, so the report costs the owner no render
  useEffect(() => { onMode?.(webgl && mode === 'canvas' ? 'webgl' : mode) }, [mode, webgl, onMode])

  const bw = Math.round(width * scale), bh = Math.round(height * scale)
  const { surface: drawSurface, paintedRef, bandRef, stopBand, draw, drawBuffer } = useCanvasDraw(raw, { width, height, scale, bw, bh, theme, webgl, gl, gpuCard, gpuFade, bump, input })
  /** Apply the running transient (if any) to a frame at clock time `t`; ends it when complete (./transients.ts). */
  const applyTransient = (frame: DotInstance[], t: number): DotInstance[] => stepTransient(frame, t, { ref: transientRef, setTransient, layers, data: raw, grid, pitch, style, theme, ix: input.ixRef, enter: enterSpec, springs: springsRef, gpuFade, stillT: animated ? 0 : tick, change })

  // a static card's transient and its still (./useStaticFrames.ts)
  useStaticFrames({ canvasRef, layers, raw, dataKey, grid, style, theme, animated, tick, boardOrder, renderer, enterSpec, gated, pagePaintedRef, ready, dotsReady, workerEnter, live, motion, onScreen, mode, webgl, gl, gpuCard, gpuFadeRef: gpuFade, width, height, scale, bw, bh, dots, view, held, ix, fieldKey, settled, onSettled: setSettled, onWorkerReply: () => setBootRace(false), onEnterFail: () => setEnterFailed(true), onGPU: found => setGpuFound({ layers: found }), onDraw, transient, transientRef, setTransient, shownRef, applyTransient, surface: drawSurface, bandRef, inputAt: input.inputAt, draw, drawBuffer, onBufferRef })
  // the first frame is on screen (or handed to the sample worker): the next grid card may go
  useEffect(() => {
    if (!ready || (!live && !workerEnter && !dotsReady)) return
    if (askedRef.current) { firstDraws().done(askedRef.current); askedRef.current = null }
    if (!live && !workerEnter && !(settled && settled.key === fieldKey)) onDraw?.()
  }, [ready, live, workerEnter, dotsReady, settled, fieldKey, onDraw])

  // live frames straight from the master clock (./useLiveFrames.ts)
  useLiveFrames({ canvasRef, layers, grid, style, theme, fps, boardOrder, renderer, enterSpec, pagePaintedRef, localState, playing, onDraw, input, dataKey, springKey, live, ready, mode, webgl, gl, motion, play, setPlayRun, width, height, scale, bw, bh, pitch, transientRef, setTransient, springsRef, gpuFadeRef: gpuFade, applyTransient, surface: drawSurface, draw, drawBuffer, stopBand, bandRef, paintedRef, onGPU: found => setGpuFound({ layers: found }) })

  // C7 display skins: post-raster stage around the surface (src/components/skins/); OLED = no-op wrapper
  const surface = <DisplaySurface mode={mode} dots={view} running={live || !!transient} fps={transient ? 30 : fps ?? (motion || play ? 12 : 30)} cols={grid.cols} rows={grid.rows} width={width} height={height} accent={theme.dotActive}>{mode === 'canvas'
    ? <canvas ref={canvasRef} className={className} style={{ width: '100%', height: 'auto', display: 'block', aspectRatio: `${width} / ${height}` }} aria-hidden="true" />
    : <div ref={svgRef} className={`dot-svg ${className ?? ''}`} style={{ aspectRatio: `${width} / ${height}`, width: '100%', height: 'auto' }} dangerouslySetInnerHTML={{ __html: svg }} aria-hidden="true" />}</DisplaySurface>
  return surface
}
