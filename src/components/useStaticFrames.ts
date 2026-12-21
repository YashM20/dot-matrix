/**
 * DotCanvas's static frames: a static card's transient (a short 30 fps clock subscription, the heavy card's entrance
 * asked of the sample worker) and its still, drawn once per run. Live frames are ./useLiveFrames.ts.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { remoteSampler, type RemoteSampler } from '../workers/client'
import { sharedClock } from '../engine/clock'
import { duration as motionDuration, ease } from '../engine/motion'
import type { DotInstance, DotStyle, GridConfig, Layer, ThemeTokens } from '../engine'
import type { WidgetContext } from '../widgets/types'
import type { InteractionContext } from '../hooks/useDotField'
import { splitChunk } from '../site/split'
import { keepStaticCanvas, skipsEntrance } from './staticFrame'
import type { DotCanvasProps, RenderMode } from './DotCanvas'
import type { Transient } from './transients'
import type { useCanvasDraw } from './useCanvasDraw'
import type { dotGL } from './glLoader'

/** A static card with more visible dots than this takes its entrance frames from the sample worker (#794). */
const WORKER_ENTER_DOTS = 4000

type Draws = ReturnType<typeof useCanvasDraw>

export interface StaticFrameProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  layers: ((ctx: WidgetContext) => Layer[]) | undefined
  raw: Record<string, number>
  grid: GridConfig
  style: DotStyle
  theme: ThemeTokens
  animated: boolean | undefined
  tick: number
  boardOrder: number | undefined
  enterSpec: DotCanvasProps['enter']
  ready: boolean
  live: boolean
  motion: boolean
  onScreen: boolean
  mode: RenderMode
  webgl: boolean
  gl: ReturnType<typeof dotGL>
  gpuCard: boolean
  gpuFadeRef: { current: number }
  visible: number
  width: number
  height: number
  scale: number
  bw: number
  bh: number
  /** The still: the sampled frame, what the card shows (`view`), and the last ready one held while `prepare()` re-warms. */
  dots: DotInstance[]
  view: DotInstance[]
  held: { src: unknown; dots: DotInstance[] }
  ix: InteractionContext | undefined
  transient: Transient['kind'] | null
  transientRef: RefObject<Transient | null>
  setTransient: Dispatch<SetStateAction<Transient['kind'] | null>>
  shownRef: RefObject<DotInstance[]>
  applyTransient: (frame: DotInstance[], t: number) => DotInstance[]
  draw: Draws['draw']
  drawBuffer: Draws['drawBuffer']
}

export function useStaticFrames({ canvasRef, layers, raw, grid, style, theme, animated, tick, boardOrder, enterSpec, ready, live, motion, onScreen, mode, webgl, gl, gpuCard, gpuFadeRef, visible, width, height, scale, bw, bh, dots, view, held, ix, transient, transientRef, setTransient, shownRef, applyTransient, draw, drawBuffer }: StaticFrameProps) {
  // not compiled, on purpose: the body is effects with hand-kept deps, so the compiler's memo slots would buy little and
  // cost first-load bytes (DotCanvas is first-load; compiling this and its two siblings put it over the 150 kB budget).
  // DotCanvas itself compiles. scripts/verify/compiler.ts keeps both sides as they are
  'use no memo'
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
  // an animated card off screen as its entrance would start skips it (./staticFrame.ts): decided in render, so it costs no
  // second commit, and the ref the clock reads lets it go before paint. Counted: an exit called off enters again
  const [skips, setSkips] = useState(0)
  if (ready && !live && mode === 'canvas' && skipsEntrance(transient, motion, onScreen)) { setSkips(skips + 1); setTransient(null) }
  useLayoutEffect(() => {
    if (skips && transientRef.current?.kind === 'enter') { transientRef.current = null; gpuFadeRef.current = 1 }
  }, [skips, transientRef, gpuFadeRef])
  // transient on a static card: a short-lived 30 fps clock subscription (first frame drawn before paint). The deps start
  // and stop it; what it reads besides only matters when it starts (the turn order, whether the worker draws the
  // entrance), and its frames go through `transientFrame`
  useLayoutEffect(() => {
    if (!ready || !transient || live || mode !== 'canvas') return
    const canvas = canvasRef.current
    if (!canvas) return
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
}
