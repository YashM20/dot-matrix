import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { sampleField, sampleLayers, sampleLayersSteps } from '../engine/sampler/gridSampler'
import { createDotBuffer, toDots, type DotBuffer } from '../engine/buffer/dotBuffer'
import { hasGPULayers } from '../engine/renderer/webgl/tag'
import type { DotInstance, DotStyle, Field, FrameContext, GridConfig, Layer, ThemeTokens } from '../engine'
import type { WidgetContext } from '../widgets/types'
import { staticLayers } from '../widgets/registry'
import { postTask } from '../widgets/slices'
import { BAND_MS, BAND_ROWS, estimateDots, runSteps } from '../components/firstFrame'
import { BAND_DRAW_DOTS, maybeLoadCanvasBands, noteStaticBuffer } from '../components/bandsLoader'
import { gpuCache } from '../components/renderMode'
import { BAND_STATIC_DOTS, WORKER_ENTER_DOTS, deferStaticSample, nextStillGen, type StillGen } from '../components/staticFrame'
import { INPUT_CUT_MS } from '../components/transients'
import { heldKeyTime } from './heldKey'

export type DotSource = { field: Field } | { layers: (ctx: WidgetContext) => Layer[] }
/** Interaction fields of the frame context (P2), filled by the input layer in `DotCanvas`. */
export type InteractionContext = Pick<FrameContext, 'hover' | 'pressed' | 'focus' | 'pointers' | 'reducedMotion'>

export interface DotFieldOptions {
  /** Worker-settled frame for `settled.key` (skips re-sampling when the current inputs match). */
  settled?: { key: string; dots: DotInstance[] } | null
  /** Direct input timestamp ref (`input.inputAt`): a recent user edit samples before paint (`useLayoutEffect`). */
  inputAt?: { readonly current: number }
  /** Called when `layers()` returns GPU passes, so `DotCanvas` switches to WebGL2 without calling `layers()` in render. */
  onGPU?: (layers: (ctx: WidgetContext) => Layer[]) => void
  /** Called during an entrance when the card's dot estimate exceeds `WORKER_ENTER_DOTS`, to start the worker (#794). */
  onDense?: (layers: (ctx: WidgetContext) => Layer[]) => void
  /** Called when a deferred static sample estimates past `BAND_DRAW_DOTS`, so `<canvas>` mounts and resolves backing scale during sampling (#794). */
  onCanvas?: (layers: (ctx: WidgetContext) => Layer[]) => void
  /**
   * Ref to a direct-from-`DotBuffer` painter (`useStaticFrames`): when set, paints the sampled buffer onto the mounted
   * `<canvas>` (directly at 1x or in strips at 4x) before `toDots(buf)` and the React re-render (#794).
   */
  onBufferRef?: { current: ((buf: DotBuffer, key: string, done: (canvas: HTMLCanvasElement, bw: number, bh: number) => void) => (() => void) | null) | undefined }
  /** Called with the materialized `dots` and already-painted canvas surface so `useStaticFrames` skips a duplicate draw. */
  onBufferSettled?: (frame: { key: string; dots: DotInstance[]; canvas: HTMLCanvasElement; bw: number; bh: number }) => void
  /** Solo card page refs: once the page painted and `<canvas>` mounted, remaining sample slices use `postAhead`. */
  sampleAhead?: { readonly canvas: { readonly current: HTMLCanvasElement | null }; readonly painted: { readonly current: boolean } }
  /** The card keeps state of its own (`playing`, `localState`): no frame is reused by key across its inputs (#892). */
  stateful?: boolean
}

export interface DotFieldResult {
  dots: DotInstance[]
  /** True once `dots` matches the current inputs (cache hit, sync sample, worker-settled, or finished effect). */
  ready: boolean
  /** Stable key of the current inputs (empty when disabled). */
  key: string
}

/**
 * Static sample cache across board visits. A static preset (not `animated`, no `clock`) is a pure
 * function of its grid, style, theme and data, so returning to a board reuses the dots it sampled last
 * time instead of re-sampling every card. Keyed by the layers function (as `withChrome` hands it out),
 * the theme object and a JSON key of grid + style + t + data; LRU, bounded to `CACHE_LIMIT` entries.
 * Cached arrays are shared between mounts: treat them as read-only (the renderers and motion helpers do).
 */
const CACHE_LIMIT = 200
const cache = new Map<string, DotInstance[]>()
/** Layers functions of the static presets (registered as their boards load: `widgets/registry`). */
const isStatic = (layers: object) => staticLayers.has(layers)
const ids = new WeakMap<object, number>()
let nextId = 1
const idOf = (o: object) => { let id = ids.get(o); if (id === undefined) ids.set(o, (id = nextId++)); return id }

function peekCache(key: string): DotInstance[] | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  cache.delete(key); cache.set(key, hit) // most recently used goes last
  return hit
}
function putCache(key: string, dots: DotInstance[]): DotInstance[] {
  cache.set(key, dots)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
  return dots
}

/** Plain style fields for keying and worker requests (omits any `sizeCurve` function). */
export const plainStyle = ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }: DotStyle): DotStyle =>
  ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap })

/** Key identifying one static frame's inputs (shared by `useDotField` and worker-settled entrance handoff). */
export function staticFrameKey(src: object, theme: ThemeTokens, g: GridConfig, s: DotStyle, t: number, dataKey: string, ixKey = '', gen = 0): string {
  return `${idOf(src)}|${idOf(theme)}|${JSON.stringify([g, s, t])}|${dataKey}|${ixKey}${gen ? `|g${gen}` : ''}`
}

/** Seed the cross-visit static cache with a frame sampled in the worker, so revisiting a board is an instant hit. */
export function seedStaticCache(layers: object, theme: ThemeTokens, g: GridConfig, s: DotStyle, t: number, dataKey: string, dots: DotInstance[], still = false): void {
  if (!isStatic(layers)) return
  putCache(`${idOf(layers)}|${idOf(theme)}|${JSON.stringify([g, s, t])}|${dataKey}${still ? '|still' : ''}`, dots)
}

const NONE: DotInstance[] = []

/** One frame of the source. A module function, so error handling stays isolated per card. */
function sampleSource(field: Field | undefined, layers: ((ctx: WidgetContext) => Layer[]) | undefined, g: GridConfig, s: DotStyle, theme: ThemeTokens, t: number, dataKey: string, extra: InteractionContext | undefined, cacheKey: string, onGPU?: (l: (ctx: WidgetContext) => Layer[]) => void): DotInstance[] | null {
  try {
    if (!layers) return sampleField(field!, g, s, theme)
    const all = layers({ t, data: JSON.parse(dataKey), grid: g, ...extra })
    if (gpuCache.get(layers) === undefined) {
      const has = hasGPULayers(all); gpuCache.set(layers, has)
      if (has && onGPU) { onGPU(layers); return null }
    }
    const dots = sampleLayers(all, g, s, theme)
    return cacheKey ? putCache(cacheKey, dots) : dots
  } catch (error) { console.error('useDotField: sampling failed', error); return [] }
}

/**
 * Sample a field or layer-set onto the grid. Cache hits, worker-settled frames and tiny surfaces (like DotName)
 * resolve synchronously; full cards defer their sampling out of React render (#794) — before paint for direct user
 * edits (`useLayoutEffect`), or after paint in row bands for heavy first draws (`useEffect` + `sampleLayersSteps`).
 */
export function useDotField(source: DotSource, grid: GridConfig, style: DotStyle, theme: ThemeTokens, t = 0, data: Record<string, number> = {}, enabled = true, ix?: InteractionContext, opts?: DotFieldOptions): DotFieldResult {
  'use no memo'
  const { cols, rows, pitch } = grid
  const { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap, sizeCurve } = style
  const dataKey = JSON.stringify(data)
  const ixKey = ix ? JSON.stringify(ix) : ''
  const field = 'field' in source ? source.field : undefined
  const layers = 'layers' in source ? source.layers : undefined
  const src: object = layers ?? field!
  const g: GridConfig = { cols, rows, pitch }
  const s: DotStyle = { shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }
  const ls: DotStyle = sizeCurve ? { ...s, sizeCurve } : s
  // a card with state of its own: a new generation per input, so the frame kept from before a press isn't shown after it
  const genIn = `${enabled}|${dataKey}|${ixKey}`, [gen, setGen] = useState<StillGen>({ key: genIn, n: 0 })
  const stillGen = nextStillGen(gen, genIn, !!opts?.stateful)
  if (stillGen !== gen) setGen(stillGen)
  const reqKey = enabled ? staticFrameKey(src, theme, g, s, t, dataKey, ixKey, stillGen.n) : ''
  const rest = !ix || (ix.reducedMotion === true && Object.keys(ix).length === 1)
  const cacheKey = enabled && layers && rest && isStatic(layers) && !opts?.stateful ? `${idOf(layers)}|${idOf(theme)}|${JSON.stringify([g, s, t])}|${dataKey}${ix ? '|still' : ''}` : ''

  const [asyncRes, setAsyncRes] = useState<{ key: string; src: object; dots: DotInstance[] } | null>(null)
  const settledHit = enabled && opts?.settled && opts.settled.key === reqKey ? opts.settled.dots : undefined
  const cacheHit = settledHit ? undefined : (cacheKey ? peekCache(cacheKey) : undefined)
  const asyncHit = !settledHit && !cacheHit && enabled && asyncRes && asyncRes.key === reqKey ? asyncRes.dots : undefined
  const hit = settledHit ?? cacheHit ?? asyncHit
  const hasHit = !!hit
  const defer = deferStaticSample({ enabled, cached: hasHit, cells: cols * rows })

  // tiny surfaces (DotName, LiveBand) sample synchronously in render; full cards never sample in render
  const syncDots = useMemo(() => {
    if (cols === 144) (globalThis as any).__T892?.push(['ldf-sync', Math.round(performance.now()), enabled, settledHit ? 'settled' : cacheHit ? 'cache' : asyncHit ? 'async' : 'miss', defer, dataKey.includes('"k9":1'), stillGen.n])
    if (!enabled || hasHit || defer) return NONE
    const extra = ixKey ? JSON.parse(ixKey) as InteractionContext : undefined
    return sampleSource(field, layers, g, ls, theme, t, dataKey, extra, cacheKey, opts?.onGPU) ?? NONE
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, hasHit, defer, reqKey])

  const inputAt = opts?.inputAt, onGPU = opts?.onGPU, onDense = opts?.onDense, onCanvas = opts?.onCanvas, onBufferRef = opts?.onBufferRef, onBufferSettled = opts?.onBufferSettled, sampleAhead = opts?.sampleAhead
  // track whether `useLayoutEffect` actually sampled `reqKey`: a parent `useLayoutEffect` (WidgetPage's `noteHeldKey`)
  // runs after this child's `useLayoutEffect`, so `direct` can flip true between `useLayoutEffect` and `useEffect`.
  const layoutRanRef = useRef('')
  // direct user edits on a static card sample before paint (still out of render) so input feedback has zero frame delay
  useLayoutEffect(() => {
    if (!defer) return
    const direct = !rest || performance.now() - Math.max(inputAt?.current ?? -Infinity, heldKeyTime()) < INPUT_CUT_MS
    if (cols === 144) (globalThis as any).__T892?.push(['ldf-layout', Math.round(performance.now()), direct, dataKey.includes('"k9":1')])
    if (!direct) return
    layoutRanRef.current = reqKey
    const extra = ixKey ? JSON.parse(ixKey) as InteractionContext : undefined
    const dots = sampleSource(field, layers, g, ls, theme, t, dataKey, extra, cacheKey, onGPU)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sampling moved out of render on purpose (#794)
    if (dots !== null) setAsyncRes({ key: reqKey, src, dots })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defer, reqKey])

  // first draws and non-direct updates sample after paint, in row bands when heavy so no task blocks taps (#794)
  useEffect(() => {
    if (!defer || layoutRanRef.current === reqKey) return
    const directNow = !rest || performance.now() - Math.max(inputAt?.current ?? -Infinity, heldKeyTime()) < INPUT_CUT_MS
    if (cols === 144) (globalThis as any).__T892?.push(['ldf-effect', Math.round(performance.now()), directNow, dataKey.includes('"k9":1'), enabled])
    const extra = ixKey ? JSON.parse(ixKey) as InteractionContext : undefined
    if (!layers) {
      const dots = sampleSource(field, undefined, g, ls, theme, t, dataKey, extra, '', onGPU)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sampling moved out of render on purpose (#794)
      if (dots !== null) setAsyncRes({ key: reqKey, src, dots })
      return
    }
    let all: Layer[]
    try { all = layers({ t, data: JSON.parse(dataKey), grid: g, ...extra }) }
    catch (error) { console.error('useDotField: sampling failed', error); setAsyncRes({ key: reqKey, src, dots: [] }); return }
    if (gpuCache.get(layers) === undefined) {
      const has = hasGPULayers(all); gpuCache.set(layers, has)
      if (has && onGPU) { onGPU(layers); return }
    }
    const est = !directNow ? estimateDots(all, g) : 0
    if (onDense && est > WORKER_ENTER_DOTS) onDense(layers)
    if (!directNow && est > BAND_STATIC_DOTS) {
      const buf = createDotBuffer(cols * rows)
      const step = sampleLayersSteps(all, g, ls, theme, buf)
      let stopDraw: (() => void) | null = null, alive = true
      if (est > BAND_DRAW_DOTS) {
        onCanvas?.(layers)
        if (!onDense) postTask(() => { if (alive) maybeLoadCanvasBands(est) })
      }
      const finish = (settledCanvas?: HTMLCanvasElement, sbw?: number, sbh?: number) => {
        if (!alive) return
        const dots = toDots(buf)
        noteStaticBuffer(dots, buf)
        if (cacheKey) putCache(cacheKey, dots)
        if (settledCanvas && sbw && sbh) onBufferSettled?.({ key: reqKey, dots, canvas: settledCanvas, bw: sbw, bh: sbh })
        setAsyncRes({ key: reqKey, src, dots })
      }
      const stopSample = runSteps(() => step(BAND_ROWS), () => {
        if (!alive) return
        if (buf.n > BAND_DRAW_DOTS && onBufferRef?.current) {
          stopDraw = onBufferRef.current(buf, reqKey, (c, sbw, sbh) => postTask(() => finish(c, sbw, sbh)))
          if (stopDraw) return
        }
        finish()
      }, sampleAhead ? () => sampleAhead.painted.current && sampleAhead.canvas.current !== null : false, BAND_MS)
      return () => { alive = false; stopSample(); stopDraw?.() }
    }
    try {
      const dots = sampleLayers(all, g, ls, theme)
      if (cacheKey) putCache(cacheKey, dots)
      setAsyncRes({ key: reqKey, src, dots })
    } catch (error) { console.error('useDotField: sampling failed', error); setAsyncRes({ key: reqKey, src, dots: [] }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defer, reqKey])

  if (!enabled) return { dots: NONE, ready: false, key: '' }
  if (hit) return { dots: hit, ready: true, key: reqKey }
  if (!defer) return { dots: syncDots, ready: true, key: reqKey }
  return { dots: asyncRes && asyncRes.src === src ? asyncRes.dots : NONE, ready: false, key: reqKey }
}
