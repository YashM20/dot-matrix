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
import type { Layer } from '../../engine/types'
import { layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { FULL, H, PHONE, PHONE_BELOW, W, Y0, type Crop } from './frames-skyline'
import { LAMPS, P, QUIET, SEQ, XSIGN, crossingAt, loopSeq, type Crossing } from './frames-crossing'
import { GRID, crossingLayers, paintCrossing } from './frames-crossing-paint'

/** The phone crop (#467): from column 40, so the signal and the cloud's tower stay in frame. */
const PHONE_CROP: Crop = { x0: 40, cols: PHONE.cols }
/** Loop time of board time t, on a 1/120 s grid so t and t + 24 give the same value. */
export const crossLoop = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The loop time reduced motion holds: a quiet crossing. */
export const STILL = 16.5

interface Touch { x0: number; t0: number; moved: number; lx: number; base: number }
/** `call`: when the visitor's train was called (board time); `wait`: a call from a reduced-motion still, timed by the next clocked frame. */
const S = { lastT: -Infinity, drag: 0, touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: false, call: null as number | null, wait: false }
/** Forget the call, the drag and every touch (a fresh board clock, and the checks). */
export function resetCrossing() { S.lastT = -Infinity; S.drag = 0; S.touches.clear(); S.taps.clear(); S.held = false; S.call = null; S.wait = false }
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
  if (IN_WORKER) throw new Error('the railway crossing keeps its call on the main thread')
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
/** The card's layers, showing `crop` of the scene: the whole of it on a wide screen, the phone crop under PHONE_BELOW. */
function crossingView(crop: Crop) {
  const cols = crop.cols, T = layoutFor({ ...GRID, cols })
  return (ctx: WidgetContext): Layer[] => {
    const rm = !!ctx.reducedMotion, lt = rm ? STILL : crossLoop(ctx.t)
    // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
    if (!pureDraw(ctx)) input(ctx, lt, cols)
    const dusk = duskOf(ctx.data), c = crossingNow(ctx.t, lt, rm)
    paintCrossing(dusk, c, Math.floor(Math.max(0, c.s) * 15))
    const clock = rm ? 0 : ctx.t, sy = XSIGN[1]
    return [
      layer(T.text(clockOf(dusk), cols - 1, 0, { align: 'right' }), 'mid'),
      ...crossingLayers(crop),
      ...(ui(ctx, 'dusk').focus ? [marching(rr(4, Y0 + 4, cols - 8, H - 8, 6), clock, 0)] : []),
      ...(ui(ctx, 'call').focus ? [marching(rr(LAMPS[0][0] - 8 - crop.x0, sy - 14 + Y0, LAMPS[1][0] - LAMPS[0][0] + 16, LAMPS[0][1] - sy + 22, 3), clock, 1)] : []),
    ]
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
  credit: [
    { by: ['YAT'], title: 'A railway crossing with power lines (PAKUTASO)', source: 'https://www.pakutaso.com/20171105326post-14152.html', note: 'mood: a country crossing under summer clouds' },
  ],
  layers: crossingFrame,
}
/** The visitor's call, for the checks. */
export const crossingCall = () => ({ call: S.call, wait: S.wait, drag: S.drag })
