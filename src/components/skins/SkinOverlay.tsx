/**
 * The C7 display stage around one card surface (DotCanvas wraps its canvas / SVG in this, nothing else).
 * Skin `oled` = `display: contents` and no overlay: the card is exactly as before. Any other skin
 * stacks an overlay canvas on the surface and hides the original, then feeds the engine's display
 * stage (`src/engine/display/stage.ts`):
 *   - a running canvas card (live / transient): its canvas is copied once per its own clock tick;
 *   - a static card (SVG or canvas): its `dots` are rasterized here once, so a skin switch re-skins
 *     without re-sampling.
 * The stage then draws only while it has something moving (decay, power-on), from one frame loop shared by every
 * stage on the page (every frame while the page keeps its frame rate, taking turns once frames run long), and only
 * while the card is in view; a running card out of view is not copied (`./schedule.ts`, #583).
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createDisplayStage, type DisplayStage, type SkinName } from '../../engine/display'
import { renderCanvas } from '../../engine/renderer/canvasRenderer'
import { sharedClock } from '../../engine/clock'
import type { DotInstance } from '../../engine/types'
import { TEST_HOOKS } from '../../lib/testHooks'
import { skinChangedAt, useDisplaySkinLater } from './store'
import { reducedMotion } from '../../site/motion'
import { createStageScheduler, type StageJob, type StageScheduler } from './schedule'

export interface SkinSurfaceProps {
  /** Which surface DotCanvas mounted ('canvas' | 'svg'). */
  mode: string
  /** The card's static frame (what an SVG / static canvas shows). */
  dots: DotInstance[]
  /** The canvas is being redrawn on the clock (live frames or a transient): copy it per tick instead. */
  running: boolean
  fps: number
  cols: number
  rows: number
  /** Logical px of the frame (cols × pitch, rows × pitch). */
  width: number
  height: number
  /** The card theme's `dotActive`: VFD glows in it; a theme switch rebuilds the stage settled, no reload. */
  accent?: string
}

const MAX_BACKING_SCALE = 3
const now = () => performance.now() / 1000

// ── perf probe (read by scripts/skins-browser.ts and scripts/site/theme-speed.ts): ms of stage work per card frame,
// the last 2000, and the running counts: card frames copied, renders, and copied frames never shown (a newer copy came
// before the stage rendered). Probe pages only: a visitor's frames record nothing ──
interface SkinPerf { skin: SkinName; frame: number[]; render: number[]; frames: number; renders: number; unshown: number }
const perf: Record<string, SkinPerf> = {}
function record(skin: SkinName, kind: 'frame' | 'render', ms: number, unshown = false) {
  const p = perf[skin] ??= { skin, frame: [], render: [], frames: 0, renders: 0, unshown: 0 }, a = p[kind]
  a.push(ms); if (a.length > 2000) a.shift()
  if (kind === 'frame') p.frames++; else p.renders++
  if (unshown) p.unshown++
}
declare global { interface Window { __skinPerf?: typeof perf } }
if (TEST_HOOKS && typeof window !== 'undefined') window.__skinPerf = perf

// every stage on the page renders from one frame loop (#583), and only while its card is in view
let scheduler: StageScheduler | null = null
const stages = (): StageScheduler => (scheduler ??= createStageScheduler())
let watcher: IntersectionObserver | null = null
const watched = new Map<Element, Runner>()
/** Tell the runner whether its overlay is (near) the viewport; the same 64px margin as a live card's own clock (DotCanvas). */
function watch(el: Element, runner: Runner): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {}
  watcher ??= new IntersectionObserver(entries => {
    for (const e of entries) { const r = watched.get(e.target); if (r) { r.visible = e.isIntersecting; stages().shown(r) } }
  }, { rootMargin: '64px' })
  watched.set(el, runner); watcher.observe(el)
  return () => { watcher?.unobserve(el); watched.delete(el); runner.visible = true; stages().shown(runner) }
}

/** Per-card mutable state outside React's render: the stage, its 2D context, the scratch raster. Renders through `stages()`. */
class Runner implements StageJob {
  stage: DisplayStage | null = null
  ctx: CanvasRenderingContext2D | null = null
  scratch: HTMLCanvasElement | null = null
  built: SkinName | null = null
  visible = true
  /** A copied card frame the stage has not rendered yet (probe count: a newer copy over it was never shown). */
  fresh = false
  render(): boolean {
    const { stage, ctx } = this
    if (!stage || !ctx) return false
    this.fresh = false
    if (!TEST_HOOKS) return stage.render(ctx, now())
    const t0 = performance.now(), more = stage.render(ctx, now())
    record(stage.skin, 'render', performance.now() - t0)
    return more
  }
  pump() { stages().request(this) }
  /** Hand a frame to the stage; it is drawn on a coming animation frame. */
  feed(src: CanvasImageSource) {
    const stage = this.stage
    if (!stage) return
    if (TEST_HOOKS) { const t0 = performance.now(), over = this.fresh; stage.frame(src, now()); record(stage.skin, 'frame', performance.now() - t0, over) }
    else stage.frame(src, now())
    this.fresh = true
    this.pump()
  }
  stop() { stages().cancel(this); this.stage?.dispose(); this.stage = null; this.fresh = false }
}

const runnerOf = (ref: { current: Runner | null }): Runner => (ref.current ??= new Runner())
/**
 * The card's wrapper, read through the overlay's own canvas first: when the wrapper and the overlay mount in the
 * same commit (a board whose chunk lands after the overlay's), React attaches the wrapper's ref only after the
 * overlay's layout effects ran, so `wrapRef.current` is still null there (the card stayed OLED under CRT).
 */
const wrapOf = (overlay: RefObject<HTMLCanvasElement | null>, wrap: RefObject<HTMLDivElement | null>): HTMLDivElement | null =>
  (overlay.current?.parentElement as HTMLDivElement | null | undefined) ?? wrap.current

/**
 * Lazy part of the display stage (loaded on the first non-OLED skin): the overlay canvas and its stage,
 * mounted as a sibling of the card surface inside `DisplaySurface`'s wrapper, which it marks via `wrapRef`.
 */
export function SkinOverlay({ wrapRef, mode, dots, running, fps, cols, rows, width, height, accent }: SkinSurfaceProps & { wrapRef: RefObject<HTMLDivElement | null> }) {
  const skin = useDisplaySkinLater()
  // the overlay keeps its last skin while it wipes off after a switch back to OLED
  const [last, setLast] = useState<SkinName>(skin)
  if (skin !== 'oled' && last !== skin) setLast(skin)
  const drawn: SkinName = skin !== 'oled' ? skin : last, leaving = skin === 'oled' && last !== 'oled'

  const overlayRef = useRef<HTMLCanvasElement>(null)
  const runnerRef = useRef<Runner | null>(null)
  const [scale, setScale] = useState(1)
  const [stageId, setStageId] = useState(0)

  // backing scale: CSS size × DPR (same rule as DotCanvas), measured only while a skin is on
  useLayoutEffect(() => {
    const el = wrapOf(overlayRef, wrapRef)
    if (drawn === 'oled' || !el) return
    const measure = () => {
      const css = el.clientWidth / width || 1
      setScale(Math.min(MAX_BACKING_SCALE, Math.max(1, Math.round(css * (window.devicePixelRatio || 1) * 4) / 4)))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el); measure()
    return () => ro.disconnect()
  }, [wrapRef, drawn, width])

  const W = Math.round(width * scale), H = Math.round(height * scale)
  // only VFD reads the accent, so a theme switch rebuilds just that one (the other stages keep their state)
  const tint = drawn === 'vfd' ? accent : undefined
  // the stage: one per (skin, backing size); a resize keeps the skin without replaying its power-on
  useLayoutEffect(() => {
    const runner = runnerOf(runnerRef), canvas = overlayRef.current, wrap = wrapOf(overlayRef, wrapRef)
    if (drawn === 'oled' || !canvas || !wrap) { runner.built = null; return }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    const same = runner.built === drawn, calm = reducedMotion(), switched = now() - skinChangedAt() < 1.5
    // a switch sweeps down the page like a raster scan; a fresh card (board change) refreshes at once
    const delay = switched && !same ? Math.min(1, Math.max(0, wrap.getBoundingClientRect().top / window.innerHeight)) * .3 : 0
    runner.stage = createDisplayStage(drawn, { cols, rows, w: W, h: H, delay, instant: same || calm, accent: tint })
    runner.ctx = ctx; runner.built = drawn
    setStageId(id => id + 1)
    return () => runner.stop()
  }, [wrapRef, drawn, W, H, cols, rows, tint])

  const copying = running && mode === 'canvas'
  // static frame, no re-sample: a canvas card (2D or WebGL-composited) is copied once DotCanvas's own static
  // draw effect ran (a microtask after this effect flush); an SVG card's dots are rasterized here
  useEffect(() => {
    const runner = runnerOf(runnerRef)
    if (!runner.stage || copying) return
    if (mode === 'canvas') {
      let live = true
      queueMicrotask(() => { const src = wrapOf(overlayRef, wrapRef)?.firstElementChild; if (live && src instanceof HTMLCanvasElement && src.width) runner.feed(src) })
      return () => { live = false }
    }
    const c = runner.scratch = runner.scratch ?? document.createElement('canvas')
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    const x = c.getContext('2d')
    if (!x) return
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.setTransform(W / width, 0, 0, H / height, 0, 0)
    renderCanvas(x, dots)
    runner.feed(c)
  }, [stageId, dots, copying, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  // running canvas: copy it once per its own tick, after DotCanvas drew (a microtask after the clock callbacks)
  useLayoutEffect(() => {
    const runner = runnerOf(runnerRef)
    if (!runner.stage || !copying) return
    let queued = false
    const copy = () => {
      queued = false
      // out of view: no copy (the stage is parked); the first tick back in view copies again
      if (!runner.visible) return
      const src = wrapOf(overlayRef, wrapRef)?.firstElementChild
      if (src instanceof HTMLCanvasElement && src.width) runner.feed(src)
    }
    const later = () => { if (!queued) { queued = true; queueMicrotask(copy) } }
    later()
    return sharedClock().subscribe({ fps, onFrame: later })
  }, [wrapRef, stageId, copying, fps])

  // in view or not: a stage out of view stops rendering after its first frame, and picks up again as it comes back
  useLayoutEffect(() => {
    const el = overlayRef.current
    if (drawn === 'oled' || !el) return
    return watch(el, runnerOf(runnerRef))
  }, [drawn])

  // the wrapper is DisplaySurface's; mark it with the skin being drawn (CSS hides the card under an overlay)
  useLayoutEffect(() => {
    const el = wrapOf(overlayRef, wrapRef)
    if (!el) return
    el.dataset.skin = drawn
    if (leaving) el.dataset.leaving = ''; else delete el.dataset.leaving
  }, [wrapRef, drawn, leaving])

  return drawn !== 'oled' ? <canvas ref={overlayRef} className={`skin-overlay${leaving ? ' skin-overlay--out' : ''}`} aria-hidden="true"
    style={{ width: '100%', height: 'auto', display: 'block', aspectRatio: `${width} / ${height}` }}
    onAnimationEnd={leaving ? e => { if (e.animationName === 'skin-off') setLast('oled') } : undefined} /> : null
}
