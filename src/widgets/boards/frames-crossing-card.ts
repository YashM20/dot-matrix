/**
 * FRAMES · the summer railway crossing (#458): input and the preset. The scene is `./frames-crossing.ts`, a frame of
 * it `./frames-crossing-paint.ts`.
 *
 * The loop (24 s): a quiet crossing under the cloud, then the lamps and the bell start, the barrier drops, a train
 * passes, and the barrier lifts. Without input a frame is a pure function of t mod 24, so the wrap is seamless and
 * goldens are stable.
 *
 * Input: a tap (or Space / Enter on the crossing) calls a train when the crossing is quiet: the same timeline runs
 * from that moment, and the loop's own train waits its turn. Drag sideways to move the light from noon to dusk; the
 * arrow keys do the same. Under reduced motion the card is a still of the quiet crossing; a call runs the host's
 * clock for the one train (`playing`, #495), then the card is a still again.
 *
 * On a phone (#467) the card is a 4:3 crop of the same frame from column 40 (`PHONE`, `WidgetPreset.narrow`), so
 * the signal and the cloud's tower stay in it.
 *
 * The call and the drag are card state on the main thread, like the other FRAMES cards (the worker build never
 * samples a frames card).
 */
import type { Control } from '../../engine/context'
import type { CellBounds, Layer } from '../../engine/types'
import { clamp } from '../../engine/math'
import { stampDirty } from '../../engine/sampler/dirty'
import { layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { warmChain } from '../warm'
import { FULL, H, PHONE, PHONE_BELOW, W, Y0, type Crop } from './frames-skyline'
import { ARM, BELL, FLOOR, LAMPS, P, PIVOT, QUIET, ROOF, SEQ, TRAIN, XSIGN, cloudReady, crossingAt, loopSeq, stepCloud, type Crossing } from './frames-crossing'
import { GRID, crossingBaseReady, crossingLayers, paintCrossing, warmCrossingBase } from './frames-crossing-paint'

/** The phone crop (#467): from column 40, so the signal and the cloud's tower stay in frame. */
const PHONE_CROP: Crop = { x0: 40, cols: PHONE.cols }
/** Loop time of board time t, on a 1/120 s grid so t and t + 24 give the same value. */
export const crossLoop = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The loop time reduced motion holds: a quiet crossing. */
export const STILL = 16.5

interface Touch { x0: number; t0: number; moved: number; lx: number; base: number }
/** `call`: when the visitor's train was called (board time); `wait`: a call from a reduced-motion still, timed by the next clocked frame. */
const S = { lastT: -Infinity, drag: 0, touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: false, call: null as number | null, wait: false }
let crossingGen = 0
/** Forget the call, the drag and every touch (a fresh board clock, and the checks). */
export function resetCrossing() { S.lastT = -Infinity; S.drag = 0; S.touches.clear(); S.taps.clear(); S.held = false; S.call = null; S.wait = false; crossingGen++ }
/** The time of day, 0 noon to 1 dusk: the keys' share plus the visitor's drag. */
const duskOf = (data: Record<string, number>) => Math.max(0, Math.min(1, (data.dusk ?? 0) + S.drag))
/** Is the visitor's train under way at board time t? */
const calledAt = (t: number) => S.call !== null && t - S.call >= 0 && t - S.call < SEQ
/**
 * The crossing at board time t, loop time lt: the visitor's train while it runs, else the loop's own, unless the
 * loop's one started while the visitor's ran (it waits for the next loop). `still`: no loop train (reduced motion).
 */
function crossingNow(t: number, lt: number, still: boolean): Crossing {
  if (S.wait) return crossingAt(0)
  if (calledAt(t)) return crossingAt(t - S.call!)
  if (still) return QUIET
  const s = loopSeq(lt), start = t - s
  if (S.call !== null && start >= S.call - .01 && start < S.call + SEQ) return QUIET
  return crossingAt(s)
}
/** Call a train at board time t, if the crossing is quiet. */
function call(t: number, lt: number, still: boolean, clocked: boolean) {
  if (!clocked) { if (!calledAt(t)) S.wait = true; return }
  if (crossingNow(t, lt, still).s < 0) S.call = t
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, lt: number, cols: number): void {
  if (IN_WORKER) return
  const rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing, t = ctx.t
  if (clocked) {
    // a call at t = 0 while the clock runs is a probe (DotCanvas asks a new form's first frame for GPU passes when
    // the card switches between its wide and phone forms): it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    if (!rm && t < S.lastT - .5) resetCrossing()
    // the first clocked frame after a call from a still: the train starts now
    if (S.wait) { S.wait = false; S.call = t }
    S.lastT = t
  }
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { x0: p.x, t0: t, moved: 0, lx: p.x, base: S.drag }))
      s.moved += Math.abs(p.x - s.lx)
      // a sideways drag moves the light: the card's width is the whole way from noon to dusk; past an end it rebases,
      // so turning back moves the light at once
      if (s.moved > 2) {
        const keys = ctx.data.dusk ?? 0, want = s.base + (p.x - s.x0) / cols
        S.drag = Math.max(-keys, Math.min(1 - keys, want))
        s.base += S.drag - want
      }
      s.lx = p.x
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && (!clocked || t - s.t0 < .5)) call(t, lt, rm, clocked); S.touches.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && p.y >= Y0) { call(t, lt, rm, clocked); S.taps.add(key) }
  }
  // a touch gone without a frame of its lift (a still is sampled only on a change) still counts as a tap
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.moved <= 2 && (!clocked || t - s.t0 < .5)) call(t, lt, rm, clocked); S.touches.delete(id) }
  if (S.taps.size > 32) S.taps.clear()
  // Space / Enter on the crossing calls a train (a key press only: a pointer press already tapped). In a still the
  // press may come only as the button's value, so any rise of it calls there
  const on = (ctx.data.call ?? 0) >= .5
  if (on && !S.held && (!clocked || (ctx.focus === 'call' && !(ctx.pointers ?? []).some(p => p.down)))) call(t, lt, rm, clocked)
  S.held = on
}

/** Under reduced motion the host runs the clock while the visitor's train is under way (#495). */
export const crossingPlaying = () => S.wait || (S.call !== null && S.lastT - S.call < SEQ)

/** The time of day as a clock: 12:00 at noon to 19:00 at dusk, in steps of ten minutes. */
export const clockOf = (s: number) => { const m = 720 + Math.round(s * 42) * 10; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` }

/** The controls over a card `cols` cells wide. */
const controlsOf = (cols: number): Control[] => [
  { key: 'dusk', kind: 'slider', min: 0, max: 1, step: .05, box: [0, Y0, cols, H], label: 'Time of day: the arrow keys move the light from noon to dusk' },
  { key: 'call', kind: 'button', gesture: 'surface', box: [0, Y0, cols, H], label: 'Railway crossing: tap or press Space to call a train, drag sideways to move toward dusk' },
]
export const crossingControls = controlsOf(W)
let nextDirtyId = 1
/** The card's layers, showing `crop` of the scene: the whole of it on a wide screen, the phone crop under PHONE_BELOW. */
function crossingView(crop: Crop) {
  const cols = crop.cols, T = layoutFor({ ...GRID, cols })
  const live = { id: 0, gen: -1, dusk: -1, clock: '', lamp: -2, bell: -2, arm: -1, front: null as number | null, fi: -1, focus: true }
  return (ctx: WidgetContext): Layer[] => {
    const rm = !!ctx.reducedMotion, lt = rm ? STILL : crossLoop(ctx.t), pure = pureDraw(ctx)
    // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
    if (!pure) input(ctx, lt, cols)
    const dusk = duskOf(ctx.data), duskKey = Math.round(clamp(dusk) * 40), clockStr = clockOf(dusk), c = crossingNow(ctx.t, lt, rm)
    const fi = Math.floor(Math.max(0, c.s) * 15)
    paintCrossing(dusk, c, fi)
    const clock = rm ? 0 : ctx.t, sy = XSIGN[1], focusDusk = ui(ctx, 'dusk').focus, focusCall = ui(ctx, 'call').focus, focused = focusDusk || focusCall
    const scene = crossingLayers(crop), clockLayer = layer(T.text(clockStr, cols - 1, 0, { align: 'right' }), 'mid')
    const out: Layer[] = [
      clockLayer,
      ...scene,
      ...(focusDusk ? [marching(rr(4, Y0 + 4, cols - 8, H - 8, 6), clock, 0)] : []),
      ...(focusCall ? [marching(rr(LAMPS[0][0] - 8 - crop.x0, sy - 14 + Y0, LAMPS[1][0] - LAMPS[0][0] + 16, LAMPS[0][1] - sy + 22, 3), clock, 1)] : []),
    ]
    if (!pure) {
      const prevId = live.gen === crossingGen ? live.id : 0, id = nextDirtyId++
      if (prevId > 0 && !focused && !live.focus && live.dusk === duskKey && live.clock === clockStr) {
        let x0 = W, y0 = GRID.rows, x1 = -1, y1 = -1
        const add = (a: number, b: number, e: number, f: number) => {
          if (a < x0) x0 = a; if (b < y0) y0 = b; if (e > x1) x1 = e; if (f > y1) y1 = f
        }
        if (c.bell !== live.bell) add(BELL[0] - 11, BELL[1] - 6 + Y0, BELL[0] + 11, BELL[1] + 6 + Y0)
        if (c.lamp !== live.lamp) add(LAMPS[0][0] - 4, LAMPS[0][1] - 4 + Y0, LAMPS[1][0] + 4, LAMPS[1][1] + 4 + Y0)
        if (c.arm !== live.arm) add(PIVOT[0] - 8, PIVOT[1] - 48 + Y0, PIVOT[0] + ARM + 4, PIVOT[1] + 13 + Y0)
        if ((c.front !== null || live.front !== null) && (c.front !== live.front || fi !== live.fi)) {
          const fMin = Math.min(c.front ?? Infinity, live.front ?? Infinity), fMax = Math.max(c.front ?? -Infinity, live.front ?? -Infinity)
          add(Math.floor(fMin) - 3, ROOF - 2 + Y0, Math.ceil(fMax + TRAIN + 40) + 2, FLOOR + 4 + Y0)
        }
        let dbox: CellBounds | null = null
        if (x0 <= x1 && y0 <= y1) {
          const sx0 = Math.max(0, x0 - crop.x0), sx1 = Math.min(cols - 1, x1 - crop.x0)
          const sy0 = Math.max(0, y0), sy1 = Math.min(GRID.rows - 1, y1)
          if (sx0 <= sx1 && sy0 <= sy1) dbox = [sx0, sy0, sx1, sy1]
        }
        clockLayer.dirty = null
        for (const l of scene) l.dirty = dbox
      }
      live.id = id; live.gen = crossingGen; live.dusk = duskKey; live.clock = clockStr; live.lamp = c.lamp; live.bell = c.bell; live.arm = c.arm; live.front = c.front; live.fi = fi; live.focus = focused
      stampDirty(out, prevId, id)
    }
    return out
  }
}
export const crossingFrame = crossingView(FULL)

export const framesCrossing: WidgetPreset = {
  id: 'frames-crossing', name: 'Summer Crossing', label: 'SUMMER CROSSING', group: 'photo', chrome: 'dots', grid: GRID, inset: 'dark', animated: true, fps: 15,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0, opacityMode: 'constant' },
  defaults: { dusk: 0, call: 0 },
  controls: crossingControls,
  narrow: { below: PHONE_BELOW, grid: PHONE, controls: controlsOf(PHONE.cols), layers: crossingView(PHONE_CROP) },
  playing: crossingPlaying,
  localState: () => S.drag !== 0 || S.call !== null || S.wait || S.touches.size > 0 || S.held,
  prepare: data => {
    const dusk = duskOf(data), steps: (() => boolean)[] = []
    if (!blueNoiseReady()) steps.push(() => stepBlueNoise(240))
    if (!cloudReady()) steps.push(() => stepCloud())
    if (!crossingBaseReady(dusk)) steps.push(() => (warmCrossingBase(dusk), false))
    return warmChain(steps)
  },
  credit: [
    { by: ['YAT'], title: 'A railway crossing with power lines (PAKUTASO)', source: 'https://www.pakutaso.com/20171105326post-14152.html', note: 'mood: a country crossing under summer clouds' },
  ],
  layers: crossingFrame,
}
/** The visitor's call, for the checks. */
export const crossingCall = () => ({ call: S.call, wait: S.wait, drag: S.drag })
