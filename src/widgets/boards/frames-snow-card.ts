/**
 * FRAMES · the filling station in the snow (#934): input and the preset. The scene and its timelines are
 * `./frames-snow.ts`, its baked light `./frames-snow-base.ts`, a frame `./frames-snow-paint.ts`.
 *
 * Input: drag across the card to blow the snow: the flakes near the finger go with it and curl either side of its
 * path, then drift on and settle back into the fall. A tap on the canopy makes its lamps flicker out and come back;
 * a tap anywhere else puffs the snow there. Keys: the arrows set the wind (calm, or up to three steps either way),
 * Enter or Space on the station flickers the lamps. Under reduced motion the card is a still with the lamps on and no
 * headlights about; a tap or Enter switches the lamps off or on, and a drag pushes the snow and holds it there.
 *
 * On a phone (#467) the card is a 4:3 crop of the same frame from column 44 (`PHONE`, `WidgetPreset.narrow`): the
 * sign, the canopy and the shop stay in it.
 *
 * The visitor's marks are card state on the main thread; while there are none, a frame is a pure function of t mod 32
 * and the wind step, which the sample worker draws (`localState`, the worker stub re-exports the board).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { smoothstep } from '../../engine/math'
import { dcos, dsin, TAU } from '../../engine/noise/dmath'
import { layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { warmSlices } from '../slices'
import { FULL, H, PHONE, PHONE_BELOW, W, Y0, type Crop } from './frames-skyline'
import { CANOPY_BOX, FLICKER, KEYS, OUT, ON, P, PLANES, SX, WIND_DEFAULT, WIND_MAX, WIND_MIN, headAt, lampAt, windOf, windSaid, windText } from './frames-snow'
import { lightReady, stepLight } from './frames-snow-base'
import { GRID, paintSnow, snowLayers, type Gust } from './frames-snow-paint'

/** The phone crop (#467): from column 44, so the sign, the canopy and the shop stay in frame. */
const PHONE_CROP: Crop = { x0: 44, cols: PHONE.cols }
/** Loop time of board time t, on a 1/120 s grid so t and t + 32 give the same value. */
export const snowLoop = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The loop time reduced motion holds: the loop's opening, the lamps on and no headlights about. */
export const STILL = 0
/** The canopy as a tap target (scene cells): the roof, the space under it and its posts. */
export const CANOPY_HIT: [number, number, number, number] = CANOPY_BOX
const MAX_GUSTS = 160, GUST_LIFE = 9
const NO_HEADS: readonly number[] = Array.from({ length: KEYS }, () => 0)

interface Touch { x0: number; y0: number; t0: number; moved: number; lx: number; ly: number }
/**
 * `flick`: board time of the last lamp tap (null once the lamps are back); `dark`: the lamps switched off in a
 * still; `wind`: the wind step the frames were last drawn at; `off`: each plane's offset across, so a change of wind
 * carries the flakes on from where they are.
 */
const S = {
  lastT: -Infinity, touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: false, keyPress: false,
  gusts: [] as Gust[], flick: null as number | null, dark: false, wind: null as number | null, off: [0, 0, 0],
  /** The near flakes' slant turning to a new wind step: from what slant, since when (board time). */
  turn: null as { from: number; at: number } | null,
}
/** Forget every mark (a fresh board clock, and the checks). */
export function resetSnow() {
  S.lastT = -Infinity; S.touches.clear(); S.taps.clear(); S.held = false; S.keyPress = false
  S.gusts.length = 0; S.flick = null; S.dark = false; S.wind = null; S.off = [0, 0, 0]; S.turn = null
}
/** How long the flakes' slant takes to turn to a new wind step (s). */
const TURN = .8
/** The slant's wind at board time t: the step itself, or on its way there from the last one. */
const slantAt = (w: number, t: number) => (S.turn ? S.turn.from + (w - S.turn.from) * smoothstep(0, TURN, t - S.turn.at) : w)
const onCanopy = (x: number, y: number) => x >= CANOPY_HIT[0] && x <= CANOPY_HIT[2] && y >= CANOPY_HIT[1] && y <= CANOPY_HIT[3]
function lamps(t: number, still: boolean) {
  if (still) { S.dark = !S.dark; return }
  // a tap while they flicker does nothing: the lamps finish their run
  if (S.flick === null || t - S.flick >= FLICKER) S.flick = t
}
function gust(g: Gust) { S.gusts.push(g); if (S.gusts.length > MAX_GUSTS) S.gusts.shift() }
/** A tap off the canopy: a small puff of snow outward from the finger. */
function puff(x: number, y: number, t: number) { for (let k = 0; k < 8; k++) { const a = TAU * k / 8; gust({ x: x + 2 * dcos(a), y: y + 2 * dsin(a), vx: 2.5 * dcos(a), vy: 2.5 * dsin(a), t }) } }
function tap(x: number, y: number, t: number, still: boolean) {
  // in a still, a press the button value already switched (it came before its pointer) is not switched back
  if (onCanopy(x, y)) { if (still && S.keyPress) S.keyPress = false; else lamps(t, still) } else if (y >= 0 && y < H) puff(x, y, t)
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/**
 * The other light states (the headlights' keys, the lamps out and dim), toned in small slices once the card has drawn
 * in a page, so the first swing or flicker finds them ready. Only in a browser page: the worker and a Node check build
 * a state when a frame first needs it.
 */
let restStarted = false
function bakeRest() {
  if (restStarted || IN_WORKER || typeof document === 'undefined') return
  restStarted = true
  warmSlices(() => stepLight(true))(() => {})
}
function input(ctx: WidgetContext, lt: number, still: boolean, crop: Crop) {
  if (IN_WORKER) return
  // a call at t = 0 while the clock runs is a probe (DotCanvas asks a new form's first frame for GPU passes when the
  // card switches between its wide and phone forms): it leaves the visitor's marks alone; a real restart resets next frame
  if (ctx.t === 0 && S.lastT > .5) return
  if (!still && ctx.t < S.lastT - .5) resetSnow()
  const t = ctx.t
  S.lastT = t
  // a new wind step: each plane's offset keeps the flakes where they are, so they turn with the wind instead of jumping
  const w = windOf(ctx.data)
  if (S.wind !== null && w !== S.wind && !still) S.turn = { from: slantAt(S.wind, ctx.t), at: ctx.t }
  if (S.turn && (ctx.t - S.turn.at >= TURN || ctx.t < S.turn.at)) S.turn = null
  if (S.wind !== null && w !== S.wind && !still) for (const [k, p] of PLANES.entries()) S.off[k] = (((S.off[k] + p.drift * (S.wind - w) * SX / P * lt) % SX) + SX) % SX
  S.wind = w
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    const x = p.x + crop.x0, y = p.y - Y0
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { x0: x, y0: y, t0: t, moved: 0, lx: x, ly: y }))
      const vx = x - s.lx, vy = y - s.ly, step = Math.sqrt(vx * vx + vy * vy)
      s.moved += step
      // once it is a drag, each frame's move is a push on the snow round the finger
      if (s.moved > 2 && step > .3) gust({ x: s.lx, y: s.ly, vx, vy, t })
      s.lx = x; s.ly = y
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && (still || t - s.t0 < .5)) tap(s.x0, s.y0, t, still); S.touches.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && y >= 0) { tap(x, y, t, still); S.taps.add(key) }
  }
  // a touch gone without a frame of its lift (a still is sampled only on a change) still counts as a tap
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.moved <= 2 && (still || t - s.t0 < .5)) tap(s.x0, s.y0, t, still); S.touches.delete(id) }
  if (S.taps.size > 32) S.taps.clear()
  // Enter / Space on the station flickers the lamps: a key press only, since a pointer press already taps. In a still
  // the press may come as the button's value alone, so a rise with no finger down switches there (`keyPress` keeps
  // that press's pointer, if it shows up after, from switching back)
  const on = (ctx.data.lamps ?? 0) >= .5, finger = (ctx.pointers ?? []).some(p => p.down)
  if (on && !S.held && !finger && (still || ctx.focus === 'lamps')) { lamps(t, still); S.keyPress = still }
  if (!on && !(ctx.pointers ?? []).length) S.keyPress = false
  S.held = on
  // the marks that are over: gusts past their life, the lamps back on
  if (!still) {
    while (S.gusts.length && t - S.gusts[0].t > GUST_LIFE) S.gusts.shift()
    if (S.flick !== null && t - S.flick >= FLICKER) S.flick = null
  }
}

/** The controls over a card `cols` cells wide. */
const controlsOf = (cols: number): Control[] => [
  { key: 'wind', kind: 'slider', min: WIND_MIN, max: WIND_MAX, step: 1, box: [0, Y0, cols, H], label: 'Wind: the arrow keys turn it from left to right', valueText: v => windSaid(Math.round(v)) },
  { key: 'lamps', kind: 'button', gesture: 'surface', box: [0, Y0, cols, H], label: 'Filling station in the snow: drag to blow the snow, tap the canopy or press Enter to flicker its lamps' },
]
export const snowControls = controlsOf(W)
/** The card's layers, showing `crop` of the scene: the whole of it on a wide screen, the phone crop under PHONE_BELOW. */
function snowView(crop: Crop) {
  const cols = crop.cols, T = layoutFor({ ...GRID, cols })
  return (ctx: WidgetContext): Layer[] => {
    const still = !!ctx.reducedMotion, lt = still ? STILL : snowLoop(ctx.t)
    // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
    if (!pureDraw(ctx)) { input(ctx, lt, still, crop); bakeRest() }
    // the worker has no idle slices of its own: it warms the other light states a small phase a frame
    if (IN_WORKER) stepLight(true)
    const wind = windOf(ctx.data), lamp = still ? (S.dark ? OUT : ON) : S.flick === null ? ON : lampAt(ctx.t - S.flick)
    const heads = still ? NO_HEADS : headAt(lt)
    paintSnow(lt, { wind, slant: still ? wind : slantAt(wind, ctx.t), lamp, heads, gusts: S.gusts, off: still ? [0, 0, 0] : S.off, now: ctx.t, still })
    const clock = still ? 0 : ctx.t, [hx0, hy0, hx1, hy1] = CANOPY_HIT
    return [
      layer(Object.assign(T.text(windText(wind), cols - 1, 0, { align: 'right' }), { text: windSaid(wind) }), 'mid'),
      ...snowLayers(crop),
      ...(ui(ctx, 'wind').focus ? [marching(rr(4, Y0 + 4, cols - 8, H - 8, 6), clock, 0)] : []),
      ...(ui(ctx, 'lamps').focus ? [marching(rr(Math.max(2, hx0 - crop.x0), hy0 + Y0, Math.min(cols - 4, hx1 - hx0), hy1 - hy0, 3), clock, 1)] : []),
    ]
  }
}
export const snowFrame = snowView(FULL)

export const framesSnow: WidgetPreset = {
  id: 'frames-snow', name: 'Snow Station', label: 'SNOW STATION', group: 'photo', chrome: 'dots', grid: GRID, inset: 'dark', animated: true, fps: 15,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0, opacityMode: 'constant' },
  defaults: { wind: WIND_DEFAULT, lamps: 0 },
  controls: snowControls,
  narrow: { below: PHONE_BELOW, grid: PHONE, controls: controlsOf(PHONE.cols), layers: snowView(PHONE_CROP) },
  localState: () => S.touches.size > 0 || S.held || S.gusts.length > 0 || S.flick !== null || S.dark || S.turn !== null || S.off.some(v => v !== 0),
  // the light decoded and the lamps-on state toned in slices before the first draw; the other states after it (`bakeRest`)
  prepare: () => (blueNoiseReady() && lightReady() ? undefined : warmSlices(() => (!blueNoiseReady() ? (stepBlueNoise(240), true) : stepLight()))),
  credit: [
    { by: ['Edward Hopper'], title: 'Gas (1940, The Museum of Modern Art)', source: 'https://www.moma.org/collection/works/80000', note: 'mood: a lone filling station lit at night against dark woods' },
  ],
  layers: snowFrame,
}
/** The visitor's marks, for the checks. */
export const snowState = () => ({ gusts: S.gusts.length, flick: S.flick, dark: S.dark, off: [...S.off], wind: S.wind })
