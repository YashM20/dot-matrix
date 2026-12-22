/**
 * DotCanvas's live frames: a card that runs on the master clock draws each frame itself, sampled here or in the sample
 * worker, through WebGL2 for GPU layers, with a heavy card's first frame in bands (./firstFrame.ts).
 */
import { useEffectEvent, useLayoutEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { sampleLayers } from '../engine/sampler/gridSampler'
import { remoteSampler, workerHas, workerPresetId } from '../workers/client'
import { builtFirst } from './builtFrame'
import { flag } from '../site/flags'
import { quantizeTime, sharedClock } from '../engine/clock'
import { duration as motionDuration, ease, maskByName, type DataSprings } from '../engine/motion'
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import type { DotInstance, DotStyle, GridConfig, Layer, ThemeTokens } from '../engine'
import type { WidgetContext } from '../widgets/types'
import type { ControlInput } from '../hooks/useControlInput'
import { heldKeyTime } from '../hooks/heldKey'
import { splitChunk } from '../site/split'
import { fillBand, type Surface } from './canvasDraw'
import type { DotCanvasProps, RenderMode } from './DotCanvas'
import { bandFirstFrame, bandSteps, estimateDots, runBands, workerFirstFrame, type BandFrame } from './firstFrame'
import type { dotGL } from './glLoader'
import { liveCpu } from './liveCpu'
import { gpuCache } from './renderMode'
import { INPUT_CUT_MS, type Transient } from './transients'
import type { useCanvasDraw } from './useCanvasDraw'
import { createReplyGuard } from './workerGuard'

/** A card stays on this thread this long (ms) after its input ends, so it can ease out of the input state (the light
 *  board's torch glides back to its orbit). The worker never sees the pointer, so it could only jump. */
const SETTLE_MS = 600
/** Live frames of a game started under reduced motion: still motion for everything but the game's own time. */
const PLAYING = { reducedMotion: true, playing: true } as const

type Draws = ReturnType<typeof useCanvasDraw>

export interface LiveFrameProps extends Pick<DotCanvasProps, 'fps' | 'boardOrder' | 'renderer' | 'localState' | 'playing' | 'onDraw'> {
  canvasRef: RefObject<HTMLCanvasElement | null>
  layers: ((ctx: WidgetContext) => Layer[]) | undefined
  grid: GridConfig
  style: DotStyle
  theme: ThemeTokens
  enterSpec: DotCanvasProps['enter']
  pagePaintedRef: RefObject<boolean>
  input: ControlInput
  /** The card's data (`JSON.stringify`) and its spring keys (comma-joined). */
  dataKey: string
  springKey: string
  live: boolean
  ready: boolean
  mode: RenderMode
  webgl: boolean
  gl: ReturnType<typeof dotGL>
  motion: boolean
  play: boolean
  setPlayRun: Dispatch<SetStateAction<boolean>>
  width: number
  height: number
  scale: number
  bw: number
  bh: number
  pitch: number
  transientRef: RefObject<Transient | null>
  setTransient: Dispatch<SetStateAction<Transient['kind'] | null>>
  springsRef: RefObject<DataSprings | null>
  gpuFadeRef: { current: number }
  applyTransient: (frame: DotInstance[], t: number) => DotInstance[]
  /** The draws (./useCanvasDraw.ts) and the surface they draw on. */
  surface: Surface
  draw: Draws['draw']
  drawBuffer: Draws['drawBuffer']
  stopBand: Draws['stopBand']
  bandRef: Draws['bandRef']
  paintedRef: Draws['paintedRef']
  /** The first frame found GPU passes in `layers`: the card re-renders to pick WebGL2. */
  onGPU: (layers: (ctx: WidgetContext) => Layer[]) => void
}

export function useLiveFrames({ canvasRef, layers, grid, style, theme, fps, boardOrder, renderer, enterSpec, pagePaintedRef, localState, playing, onDraw, input, dataKey, springKey, live, ready, mode, webgl, gl, motion, play, setPlayRun, width, height, scale, bw, bh, pitch, transientRef, setTransient, springsRef, gpuFadeRef, applyTransient, surface, draw, drawBuffer, stopBand, bandRef, paintedRef, onGPU }: LiveFrameProps) {
  // not compiled, on purpose: the body is effects with hand-kept deps, so the compiler's memo slots would buy little and
  // cost first-load bytes (DotCanvas is first-load; compiling this and its two siblings put it over the 150 kB budget).
  // DotCanvas itself compiles. scripts/verify/compiler.ts keeps both sides as they are
  'use no memo'
  /**
   * The banded first frame is done: fill it at the backing size of the latest render, as `drawBuffer` draws a full frame
   * (an Effect Event: the band started in an earlier subscription, before the backing scale was measured).
   */
  const bandDone = useEffectEvent((canvas: HTMLCanvasElement, f: BandFrame, drawn: Record<string, number>) => {
    bandRef.current = null
    if (canvasRef.current === canvas) fillBand(surface, canvas, f, drawn)
  })
  // live frames straight from the master clock; a throwing frame keeps the last good one on screen
  const { cols, rows, pitch: gridPitch } = grid
  const { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap, sizeCurve } = style
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null)
  // the canvas whose first frame was asked of the sample worker (`workerfirst`): until it draws, a re-subscription asks again
  const firstAskRef = useRef<HTMLCanvasElement | null>(null)
  const currentPx = useEffectEvent(() => ({ bw, bh, scale }))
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
    // (./liveCpu.ts: the last whole frame, kept for a dirty sample, also through the entrance's reveal)
    const kept = liveCpu(cols * rows)
    let engagedAt = -Infinity
    const replies = createReplyGuard()
    // a card page's held key (`WidgetPreset.keys`) engages the card too: a game the worker draws idle sees the press here (#781)
    const engagedNow = () => { const ix = input.ixRef.current, now = performance.now(); if (ix && (ix.hover || ix.pressed || ix.focus || ix.pointers?.length)) engagedAt = now; return now - Math.max(engagedAt, heldKeyTime()) < SETTLE_MS }
    const liveLocal = () => engagedNow() || !!localState?.()
    let camWorker = false, drewText = false
    const remote = webgl || play ? null : remoteSampler(layers, (buf, _rt, bitmap, seq, text, gpu) => {
      if (gpu && !renderer && gpuCache.get(layers) === undefined) { gpuCache.set(layers, true); liveCanvasRef.current = null; onGPU(layers); bitmap?.close(); return }
      if (!gpu && gpuCache.get(layers) === undefined) gpuCache.set(layers, false)
      const kind = transientRef.current?.kind
      if ((!kind || kind === 'enter') && (camWorker || !liveLocal()) && replies.accept(seq)) { if (text) { drewText = true; onDraw?.(text) } kept.drop(); drawBuffer(canvas, buf, frameData, bitmap) } else bitmap?.close()
    }, (_rt, seq, text, gpu) => {
      if (gpu && !renderer && gpuCache.get(layers) === undefined) { gpuCache.set(layers, true); liveCanvasRef.current = null; onGPU(layers); return }
      if (!gpu && gpuCache.get(layers) === undefined) gpuCache.set(layers, false)
      const kind = transientRef.current?.kind
      if ((!kind || kind === 'enter') && (camWorker || !liveLocal()) && replies.accept(seq)) { if (text) { drewText = true; onDraw?.(text) } input.drawn(frameData) }
    })
    camWorker = !!remote?.camera
    const rm = play ? PLAYING : undefined
    let gpuNext = -Infinity
    const enterP = (t: number) => {
      const tr = transientRef.current
      if (tr?.kind !== 'enter') return -1
      if (tr.t0 === null) tr.t0 = t
      const dur = (enterSpec?.duration ?? motionDuration.enter) / 1000
      const p = dur > 0 ? ease.decelerate((t - tr.t0) / dur) : 1
      gpuFadeRef.current = Math.min(1, Math.max(0, p))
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
      // a card page's first frame from the primed worker (./firstFrame.ts `workerFirstFrame`, #794): blank until its reply
      const ask = sync && !!remote && !remote.failed && workerFirstFrame({ on: flag('workerfirst'), ready: workerHas(layers), local: liveLocal(), transient: tr?.kind, remounted: paintedRef.current !== null && paintedRef.current !== canvas, gl: useGL, camera: remote.camera })
      if (ask) firstAskRef.current = canvas
      if (!useGL && (!tr || entering) && remote && !remote.failed && (!sync || remote.camera || ask) && (remote.camera || !liveLocal())) {
        const ptr = remote.camera ? input.ixRef.current?.pointers?.find(q => q.inside && !q.up) : undefined
        replies.requested(remote.request(t, frame, d, g, s, theme, { w: bw, h: bh, scale, split: splitChunk() }, p >= 0 && p < 1 ? { p, mask: enterSpec?.mask, edge: .06 } : undefined, ptr ? { x: ptr.x, y: ptr.y } : undefined, !drewText), t)
        if (!remote.failed) return
      }
      // an entering animated card's frame 0 (p === 0) draws zero dots and hands all later frames to the worker: skip the
      // main-thread `layers()` call here (e.g. cinema scenes building on mount) and let the worker report text and GPU tags (#794)
      // MEASURE ONLY (#794, option b): the first frame's dots from the page's HTML
      const built = sync && !useGL && !tr && !liveLocal() ? builtFirst(workerPresetId(layers), cols, rows, theme) : null
      if (built) {
        if (!renderer && gpuCache.get(layers) === undefined) gpuCache.set(layers, false)
        drewText = true; onDraw?.(built.text)
        remote?.invalidate(); kept.drop(); drawBuffer(canvas, built.buf, frameData); replies.drewLocal()
        return
      }
      if (sync && p === 0 && !useGL && remote && !remote.failed && !liveLocal()) {
        remote.invalidate(); drawBuffer(canvas, kept.blank(), frameData)
        return
      }
      const all = layers({ t, frame, data: d, grid: g, ...input.ixRef.current, ...rm })
      if (sync) {
        if (!renderer && gpuCache.get(layers) === undefined) {
          const has = hasGPULayers(all); gpuCache.set(layers, has)
          if (has) { liveCanvasRef.current = null; onGPU(layers); return }
        }
        drewText = true
        onDraw?.(all.map(l => l.field.text))
        // a heavy card's first frame is sampled and traced in slices of a few ms, then filled at once (./firstFrame.ts,
        // #794): in one go it was the card page's long task. The canvas keeps what it shows until then
        if (!useGL && bandFirstFrame({ local: liveLocal(), transient: tr?.kind, remounted: paintedRef.current !== null && paintedRef.current !== canvas }, () => estimateDots(all, g))) {
          stopBand()
          bandRef.current = { canvas, cancel: runBands(bandSteps(all, g, ls, theme, splitChunk(), currentPx), f => bandDone(canvas, f, frameData), () => !enterSpec && pagePaintedRef.current) }
          remote?.invalidate()
          return
        }
      }
      remote?.invalidate()
      if (useGL) {
        kept.drop()
        const { cpu, passes } = gl!.splitGPULayers(all, g, ls, gridPitch ?? theme.gridPx)
        // its programs are still compiling: keep what the canvas shows and try on the next frame, never wait here (#794)
        if (gl!.gpuCompiling(passes)) return
        draw(canvas, applyTransient(sampleLayers(cpu, g, ls, theme), t), frameData, passes, () => gl!.gpuSlow() ? null : applyTransient(sampleLayers(all, g, ls, theme), t))
        gpuNext = gl!.nextFrameAt(start, performance.now() - start)
      } else if (p === 0) {
        drawBuffer(canvas, kept.blank(), frameData)
      } else if (tr && !entering) {
        kept.drop()
        draw(canvas, applyTransient(sampleLayers(all, g, ls, theme), t), frameData)
      } else {
        // the entrance masks a copy, so each reveal frame samples only what changed (#794); null: the identical stable
        // frame is already on this canvas, so no copy, diff or draw
        const f = kept.frame(all, g, ls, theme, p, { cols, rows, pitch, mask: maskByName(enterSpec?.mask), edge: .06 }, canvas.width === bw && canvas.height === bh)
        if (!f) {
          input.drawn(frameData)
          replies.drewLocal()
          return
        }
        drawBuffer(canvas, f.buf, frameData, undefined, f.from)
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
    if (liveCanvasRef.current !== canvas || (firstAskRef.current === canvas && paintedRef.current !== canvas) || performance.now() - input.inputAt.current < INPUT_CUT_MS) {
      liveCanvasRef.current = canvas
      const { t, frame } = quantizeTime(sharedClock().time(), sub.fps)
      sub.onFrame(t, frame, true)
    }
    const off = sharedClock().subscribe(sub), unbind = bindLive(sub)
    return () => { off(); unbind(); remote?.dispose(); kept.dispose() }
  }, [live, ready, mode, webgl, gl, layers, cols, rows, gridPitch, shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap, sizeCurve, theme, dataKey, springKey, fps, motion, play, width, height, scale, boardOrder]) // eslint-disable-line react-hooks/exhaustive-deps
}
