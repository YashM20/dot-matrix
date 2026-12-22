/**
 * DotCanvas's static frames: a static card's transient (a short 30 fps clock subscription, with entrance frames
 * sampled, revealed and rasterized in the sample worker) and its still, drawn once per run. Live frames are ./useLiveFrames.ts.
 */
import { startTransition, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { remoteSampler, type RemoteSampler } from '../workers/client'
import { toDots, type DotBuffer } from '../engine/buffer/dotBuffer'
import { sharedClock } from '../engine/clock'
import { duration as motionDuration, ease, maskByName, revealDots } from '../engine/motion'
import type { DotInstance, DotStyle, GridConfig, Layer, ThemeTokens } from '../engine'
import type { WidgetContext } from '../widgets/types'
import { plainStyle, seedStaticCache, staticFrameKey, type DotFieldOptions, type InteractionContext } from '../hooks/useDotField'
import { heldKeyTime } from '../hooks/heldKey'
import type { BandDrawer } from '../engine/renderer/canvasBands'
import { canvasBands, loadCanvasBands, staticBufferOf, willBand, type BandsModule } from './bandsLoader'
import { splitChunk } from '../site/split'
import { gpuCache } from './renderMode'
import { runStrips } from './firstFrame'
import { blitBand, drawStaticBuffer, type Surface } from './canvasDraw'
import { PREVIEW_MAX_DOTS, PREVIEW_MAX_MS, bandStaticDraw, keepStaticCanvas, skipsEntrance } from './staticFrame'
import type { DotCanvasProps, RenderMode } from './DotCanvas'
import { INPUT_CUT_MS, type Transient } from './transients'
import type { useCanvasDraw } from './useCanvasDraw'
import type { dotGL } from './glLoader'

type Draws = ReturnType<typeof useCanvasDraw>

/** A worker entrance's final settled frame (`p = 1`): its key, dots and the canvas backing size it already blitted to. */
export interface SettledFrame {
  key: string
  dots: DotInstance[]
  canvas: HTMLCanvasElement
  bw: number
  bh: number
}

interface Finishing {
  seq: number
  key: string
  stillT: number
  dataKey: string
  g: GridConfig
  s: DotStyle
  theme: ThemeTokens
  bw: number
  bh: number
}

export interface StaticFrameProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  layers: ((ctx: WidgetContext) => Layer[]) | undefined
  raw: Record<string, number>
  dataKey: string
  grid: GridConfig
  style: DotStyle
  theme: ThemeTokens
  animated: boolean | undefined
  tick: number
  boardOrder: number | undefined
  renderer: RenderMode | undefined
  enterSpec: DotCanvasProps['enter']
  gated: boolean
  ready: boolean
  dotsReady: boolean
  workerEnter: boolean
  live: boolean
  motion: boolean
  onScreen: boolean
  mode: RenderMode
  webgl: boolean
  gl: ReturnType<typeof dotGL>
  gpuCard: boolean
  gpuFadeRef: { current: number }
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
  fieldKey: string
  settled: SettledFrame | null
  onSettled: (frame: SettledFrame) => void
  onWorkerReply: () => void
  onEnterFail: () => void
  onGPU: (layers: (ctx: WidgetContext) => Layer[]) => void
  onDraw: DotCanvasProps['onDraw']
  transient: Transient['kind'] | null
  transientRef: RefObject<Transient | null>
  setTransient: Dispatch<SetStateAction<Transient['kind'] | null>>
  shownRef: RefObject<DotInstance[]>
  applyTransient: (frame: DotInstance[], t: number) => DotInstance[]
  surface: Surface
  bandRef: Draws['bandRef']
  inputAt: { readonly current: number }
  draw: Draws['draw']
  drawBuffer: Draws['drawBuffer']
  onBufferRef: NonNullable<DotFieldOptions['onBufferRef']>
}

export function useStaticFrames({ canvasRef, layers, raw, dataKey, grid, style, theme, animated, tick, boardOrder, renderer, enterSpec, gated, ready, dotsReady, workerEnter, live, motion, onScreen, mode, webgl, gl, gpuCard, gpuFadeRef, width, height, scale, bw, bh, dots, view, held, ix, fieldKey, settled, onSettled, onWorkerReply, onEnterFail, onGPU, onDraw, transient, transientRef, setTransient, shownRef, applyTransient, surface, bandRef, inputAt, draw, drawBuffer, onBufferRef }: StaticFrameProps) {
  // not compiled, on purpose: the body is effects with hand-kept deps, so the compiler's memo slots would buy little and
  // cost first-load bytes (DotCanvas is first-load; compiling this and its two siblings put it over the 150 kB budget).
  // DotCanvas itself compiles. scripts/verify/compiler.ts keeps both sides as they are
  'use no memo'
  const finishingRef = useRef<Finishing | null>(null)
  const drewTextRef = useRef(false)
  const workerRepliedRef = useRef(false)
  const previewSlowRef = useRef(false)

  const currentKey = () => {
    const g = { cols: grid.cols, rows: grid.rows, pitch: grid.pitch }, s = plainStyle(style)
    return { g, s, stillT: animated ? 0 : tick, key: layers ? staticFrameKey(layers, theme, g, s, animated ? 0 : tick, dataKey, ix ? JSON.stringify(ix) : '') : '' }
  }

  /**
   * One frame of a static card's transient. An Effect Event, so the clock's frames read the latest render: a burst, a
   * spring or a card's entrance that is running when the data, theme or dot style change draws with the new ones.
   * For a registered static card's entrance, every frame (including the final `p = 1` still) comes from the sample
   * worker as an `ImageBitmap`, so the main thread only blits and never samples or traces the card during entrance (#794).
   */
  const transientFrame = useEffectEvent((canvas: HTMLCanvasElement, t: number, remote: RemoteSampler | null) => {
    const tr = transientRef.current
    if (workerEnter && tr?.kind === 'enter') {
      if (!remote || remote.failed) { finishingRef.current = null; onEnterFail(); return }
      if (tr.t0 === null) tr.t0 = t
      const dur = (enterSpec?.duration ?? motionDuration.enter) / 1000
      const p = dur > 0 ? ease.decelerate((t - tr.t0) / dur) : 1
      if (p <= 0) { draw(canvas, []); return }
      const { g, s, stillT, key } = currentKey()
      if (p < 1) {
        remote.request(stillT, 0, raw, g, s, theme, { w: bw, h: bh, scale, split: splitChunk() }, { p, mask: enterSpec?.mask, edge: .06 }, undefined, !drewTextRef.current)
        // while a cold worker is still booting on the first dense card, draw early low-p frames (<= PREVIEW_MAX_DOTS)
        // from the banded main-thread sample so 1x paints right away without creating long tasks at 4x (#794)
        if (!workerRepliedRef.current && !previewSlowRef.current && shownRef.current.length) {
          const preview = revealDots(shownRef.current, { cols: grid.cols, rows: grid.rows, pitch: grid.pitch ?? theme.gridPx, p, mask: maskByName(enterSpec?.mask), edge: .06 })
          if (preview.length > 0 && preview.length <= PREVIEW_MAX_DOTS) {
            const t0 = performance.now()
            draw(canvas, preview)
            if (performance.now() - t0 > PREVIEW_MAX_MS) previewSlowRef.current = true
          }
        }
        return
      }
      const f = finishingRef.current
      if (f && f.key === key && f.bw === bw && f.bh === bh) return
      const seq = remote.request(stillT, 0, raw, g, s, theme, { w: bw, h: bh, scale, split: splitChunk() }, { p: 1, mask: enterSpec?.mask, edge: .06 }, undefined, !drewTextRef.current)
      if (seq) finishingRef.current = { seq, key, stillT, dataKey, g, s, theme, bw, bh }
      return
    }
    draw(canvas, applyTransient(shownRef.current, t))
  })

  const workerReply = useEffectEvent((canvas: HTMLCanvasElement, buf: DotBuffer, bitmap: ImageBitmap | undefined, seq: number, text: (string | undefined)[] | undefined, gpu: boolean | undefined) => {
    if (gpu && !renderer && layers && gpuCache.get(layers) === undefined) {
      gpuCache.set(layers, true); onGPU(layers); bitmap?.close(); return
    }
    if (!gpu && layers && gpuCache.get(layers) === undefined) gpuCache.set(layers, false)
    if (transientRef.current?.kind !== 'enter') { bitmap?.close(); return }
    if (!workerRepliedRef.current) { workerRepliedRef.current = true; onWorkerReply() }
    if (text) { drewTextRef.current = true; onDraw?.(text) }
    drawBuffer(canvas, buf, raw, bitmap)
    const done = finishingRef.current
    if (done && seq === done.seq) {
      const { key } = currentKey()
      finishingRef.current = null
      if (done.key === key && done.bw === bw && done.bh === bh) {
        const d = toDots(buf)
        seedStaticCache(layers!, done.theme, done.g, done.s, done.stillT, done.dataKey, d, !!ix?.reducedMotion)
        transientRef.current = null
        startTransition(() => {
          onSettled({ key: done.key, dots: d, canvas, bw: done.bw, bh: done.bh })
          setTransient(null)
        })
      }
    }
  })

  // an animated card off screen as its entrance would start skips it (./staticFrame.ts): decided in render, so it costs no
  // second commit, and the ref the clock reads lets it go before paint. Counted: an exit called off enters again
  const [skips, setSkips] = useState(0)
  if (ready && !live && mode === 'canvas' && skipsEntrance(transient, motion, onScreen)) { setSkips(skips + 1); setTransient(null) }
  useLayoutEffect(() => {
    if (skips && transientRef.current?.kind === 'enter') { transientRef.current = null; gpuFadeRef.current = 1 }
  }, [skips, transientRef, gpuFadeRef])

  // transient on a static card: a short-lived 30 fps clock subscription (first frame drawn before paint). `mainReady`
  // keeps `dotsReady` flipping true during a cold-worker boot race from tearing down and restarting `remote` (#794).
  const mainReady = workerEnter || dotsReady
  useLayoutEffect(() => {
    if (!ready || !transient || live || mode !== 'canvas') return
    if (!mainReady && transient === 'enter') return
    const canvas = canvasRef.current
    if (!canvas) return
    const clock = sharedClock()
    workerRepliedRef.current = false
    previewSlowRef.current = false
    // dense static cards (and any static card once the worker is already running) take their entrance frames from the
    // sample worker, rasterized on OffscreenCanvas, so the main thread only blits each ImageBitmap (#794). The worker
    // caches the sampled buffer once per card entrance and also returns the final p = 1 frame.
    const remote = workerEnter && layers ? remoteSampler(layers, (buf, _t, bitmap, seq, text, gpu) => workerReply(canvas, buf, bitmap, seq, text, gpu)) : null
    if (workerEnter && !remote) { onEnterFail(); return }
    transientFrame(canvas, clock.time(), remote)
    // a board card's entrance takes turns like a live card (#312): cards entering together redraw on alternate frames
    const order = transient === 'enter' ? boardOrder : undefined
    const onFrame = (t: number) => transientFrame(canvas, t, remote)
    const off = clock.subscribe({ fps: 30, order, staggerable: () => transientRef.current?.kind === 'enter', onFrame })
    return () => { finishingRef.current = null; workerRepliedRef.current = false; off(); remote?.dispose() }
  }, [ready, mainReady, workerEnter, transient, live, mode, width, height, scale, onScreen]) // eslint-disable-line react-hooks/exhaustive-deps

  const pagePaintedRef = useRef(false)
  useEffect(() => {
    let on = true
    const id = requestAnimationFrame(() => { if (on) pagePaintedRef.current = true })
    return () => { on = false; cancelAnimationFrame(id) }
  }, [])
  const staticAhead = () => !gated && pagePaintedRef.current

  const staticBandDone = useEffectEvent((canvas: HTMLCanvasElement, drawer: BandDrawer, dotsCount: number, drawn: Record<string, number>, buf?: DotBuffer, frame?: DotInstance[], after?: (c: HTMLCanvasElement, sbw: number, sbh: number) => void) => {
    if (bandRef.current?.canvas === canvas) bandRef.current = null
    if (canvasRef.current !== canvas) { drawer.dispose(); return }
    blitBand(surface, canvas, drawer, dotsCount, drawn, buf, frame)
    if (after) { onDraw?.(); after(canvas, surface.bw, surface.bh) }
  })

  // Direct-from-DotBuffer first draw for dense static cards (#794): paints right after sampleLayersSteps finishes,
  // before toDots(buf) and the React re-render, using the <canvas> mounted early via onCanvas.
  const paintStaticBuffer = useEffectEvent((buf: DotBuffer, _key: string, done: (c: HTMLCanvasElement, sbw: number, sbh: number) => void): (() => void) | null => {
    if (webgl || renderer || transient || live || !ready) return null
    const canvas = canvasRef.current
    if (!canvas || bw < 1 || bh < 2) return null
    const direct = !!(ix && (ix.hover || ix.pressed || ix.focus || ix.pointers?.length)) || performance.now() - Math.max(inputAt.current, heldKeyTime()) < INPUT_CUT_MS
    if (!bandStaticDraw({ webgl, direct, slow: willBand(buf.n), dots: buf.n })) {
      drawStaticBuffer(surface, canvas, buf, buf.n, raw)
      onDraw?.()
      done(canvas, bw, bh)
      return () => {}
    }
    let alive = true, stop: (() => void) | null = null
    const start = (bands: BandsModule | null) => {
      if (!alive || canvasRef.current !== canvas) return
      const drawer = bands?.createBufferBandDrawer(buf, surface.bw, surface.bh, surface.scale) ?? null
      if (!drawer) {
        drawStaticBuffer(surface, canvas, buf, buf.n, raw)
        onDraw?.()
        done(canvas, surface.bw, surface.bh)
        return
      }
      surface.stopBand()
      const cancelStrips = runStrips(drawer, () => staticBandDone(canvas, drawer, buf.n, raw, buf, undefined, done), staticAhead)
      const job = { canvas, cancel: () => { alive = false; cancelStrips() } }
      bandRef.current = job
      stop = () => { if (bandRef.current === job) surface.stopBand(); else job.cancel() }
    }
    const loaded = canvasBands()
    if (loaded) start(loaded)
    else void loadCanvasBands().then(start)
    return () => { alive = false; stop?.() }
  })
  useLayoutEffect(() => {
    onBufferRef.current = paintStaticBuffer
    return () => { if (onBufferRef.current === paintStaticBuffer) onBufferRef.current = undefined }
  }, [onBufferRef])

  // static frame (also the paused / reduced-motion frame of an animated card). Draws once per run, from this render;
  // skips redrawing when the worker entrance or direct-from-buffer draw already blitted the exact settled frame (#794).
  const keepStatic = keepStaticCanvas(held, layers, ready, live)
  useEffect(() => {
    if (keepStatic || mode !== 'canvas' || live || transient) return
    const canvas = canvasRef.current
    if (!canvas) return
    if (!ready) { draw(canvas, view); return }
    if (!dotsReady) return
    if (settled && settled.key === fieldKey && settled.canvas === canvas && settled.bw === bw && settled.bh === bh) return
    const still = gpuCard && gl && layers ? gl.gpuStill(layers, { t: animated ? 0 : tick, data: { ...raw }, grid, ...ix }, grid, style, theme) : null
    if (still) { draw(canvas, still.dots, raw, still.passes, dots); return }
    const direct = !!(ix && (ix.hover || ix.pressed || ix.focus || ix.pointers?.length)) || performance.now() - Math.max(inputAt.current, heldKeyTime()) < INPUT_CUT_MS
    const buf = staticBufferOf(dots)
    if (bandStaticDraw({ webgl, direct, slow: willBand(dots.length), dots: dots.length })) {
      const bands = canvasBands()
      const drawer = bands ? (buf ? bands.createBufferBandDrawer(buf, bw, bh, scale) : bands.createDotsBandDrawer(dots, bw, bh, scale)) : null
      if (drawer) {
        surface.stopBand()
        const stop = runStrips(drawer, () => staticBandDone(canvas, drawer, dots.length, raw, buf, dots), staticAhead)
        const job = { canvas, cancel: stop }
        bandRef.current = job
        return () => { if (bandRef.current === job) surface.stopBand(); else job.cancel() }
      }
    }
    if (!webgl && buf) drawStaticBuffer(surface, canvas, buf, dots.length, raw)
    else draw(canvas, dots)
  }, [ready, dotsReady, keepStatic, mode, live, transient, dots, view, width, height, scale, gpuCard, webgl, fieldKey, settled]) // eslint-disable-line react-hooks/exhaustive-deps
}
