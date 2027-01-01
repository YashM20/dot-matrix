/**
 * Board · FRAMES (#457): background shots in dots, one wide 16:9 card each, like frames of a film.
 *
 * RAIN WINDOW: a city at night through rainy glass. The city is out of focus behind the glass (`./frames-city.ts`):
 * a skyline with lit window grids against a glowing sky, soft round bokeh at street level, three planes in parallax.
 * The water is on a 20 s schedule (`./frames-rain.ts`): drops grow, merge and slide, clearing streaks in the fog
 * that heal back. Each drop is a lens that shows the city flipped and sharp (`./frames-glass.ts`). The one red is
 * the traffic light down in the street: a blurred disc, and tiny flipped points in the drops near it.
 *
 * Input: drag on the glass to wipe the fog (it heals back over 12 s); tap to knock the drops there loose. Keys: the
 * wiper is an xy pad (the arrows move it and wipe as they go), and Enter or Space on the glass knocks the drops at
 * the wiper loose. Reduced motion shows a settled frame; a knock then clears its streak at once.
 *
 * On a phone (#467) the card is a 4:3 crop of the same frame (`PHONE`, `WidgetPreset.narrow`): 144 of the 192 columns,
 * from column 24. The paint is the same; the layers, the pointer and the wiper read it at the crop's offset.
 *
 * The visitor's marks are card state on the main thread (like the tree board): the worker build resolves this
 * module to `./frames-worker-stub.ts`, so the worker never samples it. Without input the card is a pure function
 * of t mod 20, so the wrap is seamless and goldens are stable.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, circle, ui } from '../dot-controls'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { warmChain } from '../warm'
import { H, P, W, Y0, lensReady, warmLens } from './frames-city'
import { V, WIPE_R, fogLevel, knock, rainBaseReady, resetRain, warmRainBase, wetAt, wipe } from './frames-rain'
import { GRID, glassLayers, glassReady, paint, warmGlass } from './frames-glass'
import { framesCity } from './frames-night-card'
import { framesCrossing } from './frames-crossing-card'
import { framesSnow } from './frames-snow-card'
import { FULL, PHONE, PHONE_BELOW, type Crop } from './frames-skyline'

/** The phone crop (#467): from column 24, so the red light and the mullion stay in frame. */
const PHONE_CROP: Crop = { x0: 24, cols: PHONE.cols }
/** Loop time of board time t, on a 1/120 s grid so t and t + P give the same value. */
export const loopTime = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The settled moment reduced motion shows: two streaks healing, a pair about to merge. */
export const SETTLED = 7.25

// ── input ─────────────────────────────────────────────────────────────────────
interface Touch { x0: number; y0: number; t0: number; moved: number; lx: number; ly: number }
const S = { lastT: -Infinity, touches: new Map<number | string, Touch>(), taps: new Set<string>(), wiper: '', held: false }
/** Forget every mark and touch (a fresh board clock, and the checks). */
export function resetFrames() { resetRain(); S.lastT = -Infinity; S.touches.clear(); S.taps.clear(); S.wiper = ''; S.held = false }
/** The wiper in glass cells: the xy pad spans the part of the glass the card shows. */
const wiperAt = (d: Record<string, number>, { x0, cols }: Crop): [number, number] => [x0 + (d.wx ?? .5) * (cols - 1), (1 - (d.wy ?? .5)) * (H - 1)]
function stroke(x0: number, y0: number, x1: number, y1: number, t: number) {
  const n = Math.max(1, Math.ceil(Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2) / 1.5))
  for (let k = 1; k <= n; k++) wipe(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, t)
}
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, lt: number, still: boolean, crop: Crop) {
  if (IN_WORKER) return
  // a call at t = 0 while the clock runs is a probe (DotCanvas asks a new form's first frame for GPU passes when the
  // card switches between its wide and phone forms): it leaves the visitor's marks alone; a real restart resets next frame
  if (ctx.t === 0 && S.lastT > .5) return
  if (ctx.t < S.lastT - .5) resetFrames()
  S.lastT = ctx.t
  const t = ctx.t, seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    const x = p.x + crop.x0, y = p.y - Y0
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { x0: x, y0: y, t0: t, moved: 0, lx: x, ly: y }))
      s.moved += Math.sqrt((x - s.lx) ** 2 + (y - s.ly) ** 2)
      if (s.moved > 2) stroke(s.lx, s.ly, x, y, t)
      s.lx = x; s.ly = y
      continue
    }
    const s = S.touches.get(p.id), tap = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && t - s.t0 < .5) knock(s.x0, s.y0, t, lt, still); S.touches.delete(p.id); S.taps.add(tap) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(tap) && y >= 0) { knock(x, y, t, lt, still); S.taps.add(tap) }
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.moved <= 2 && t - s.t0 < .5) knock(s.x0, s.y0, t, lt, still); S.touches.delete(id) }
  if (S.taps.size > 32) S.taps.clear()
  // keys: the xy pad moves the wiper and wipes along its way; Enter / Space on the glass knocks drops loose there
  const [wx, wy] = wiperAt(ctx.data, crop), key = `${wx},${wy}`
  if (ctx.focus === 'wx') { if (S.wiper && S.wiper !== key) { const [px, py] = S.wiper.split(',').map(Number); stroke(px, py, wx, wy, t) } S.wiper = key }
  const on = (ctx.data.knock ?? 0) >= .5
  // a key press only: a pointer press holds the button too, and its tap already knocked where it landed
  if (on && !S.held && ctx.focus === 'knock' && !(ctx.pointers ?? []).some(p => p.down)) knock(wx, wy, t, lt, still)
  S.held = on
}

// ── the card ──────────────────────────────────────────────────────────────────
/** The controls over a card `cols` cells wide. */
const controlsOf = (cols: number): Control[] => [
  { key: 'wx', keyY: 'wy', kind: 'xy', box: [0, Y0, cols, H], label: 'Wiper: the arrow keys move it across the glass and wipe the fog' },
  { key: 'knock', kind: 'button', gesture: 'surface', box: [0, Y0, cols, H], label: 'Rainy window: drag to wipe the fog, tap or press Enter to knock drops loose' },
]
export const framesControls = controlsOf(W)
/** The card's layers, showing `crop` of the glass: the whole of it on a wide screen, the phone crop under PHONE_BELOW. */
function rainView(crop: Crop) {
  const cols = crop.cols, T = layoutFor({ ...GRID, cols })
  return (ctx: WidgetContext): Layer[] => {
    const still = !!ctx.reducedMotion, lt = still ? SETTLED : loopTime(ctx.t)
    // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
    const pure = pureDraw(ctx)
    if (!pure) input(ctx, lt, still, crop)
    const wet = wetAt(lt, ctx.t, !pure)
    paint(lt, wet)
    const fog = Math.round(fogLevel(wet.fog) * 100), [wx, wy] = wiperAt(ctx.data, crop), clock = still ? 0 : ctx.t
    return [
      layer(T.text(`FOG ${String(fog).padStart(2, '0')}%`, cols - 1, 0, { align: 'right' }), 'mid'),
      ...glassLayers(crop),
      ...(ui(ctx, 'wx').focus ? [marching(circle(wx - crop.x0, wy + Y0, WIPE_R), clock, 1)] : []),
      ...(ui(ctx, 'knock').focus ? [marching(rr(4, Y0 + 4, cols - 8, H - 8, 6), clock, 0)] : []),
    ]
  }
}
export const rainLayers = rainView(FULL)

export const framesRain: WidgetPreset = {
  id: 'frames-rain', name: 'Rain Window', label: 'RAIN WINDOW', group: 'photo', chrome: 'dots', grid: GRID, inset: 'dark', animated: true, fps: 15,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0, opacityMode: 'constant' },
  defaults: { wx: .5, wy: .5, knock: 0 },
  controls: framesControls,
  narrow: { below: PHONE_BELOW, grid: PHONE, controls: controlsOf(PHONE.cols), layers: rainView(PHONE_CROP) },
  localState: () => V.wiped || V.knocks.length > 0 || S.touches.size > 0 || S.held || !!S.wiper,
  prepare: () => {
    const steps: (() => boolean)[] = []
    if (!blueNoiseReady()) steps.push(() => stepBlueNoise(240))
    if (!lensReady()) steps.push(() => (warmLens(), false))
    if (!rainBaseReady()) steps.push(() => (warmRainBase(), false))
    if (!glassReady()) steps.push(() => (warmGlass(), false))
    return warmChain(steps)
  },
  credit: [
    { by: ['Susipaku'], title: 'Neon through raindrops on a window (PAKUTASO)', source: 'https://www.pakutaso.com/20210426098post-34208.html', note: 'mood: drops as lenses over city bokeh' },
    { by: ['DP Singh Bhullar'], title: 'Raindrops on a window with bokeh lights (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Raindrops_on_a_window_with_vibrant_bokeh_lights_creating_an_artistic,_abstract_effect.jpg', note: 'mood: runs and bokeh on wet glass' },
    { by: ['Yukino Ohmura'], title: 'Tokyo nightscapes in neon dot stickers (2014)', source: 'https://www.animenewsnetwork.com/interest/2014-02-03/artist-recreates-tokyo-nightscapes-with-neon-dots', note: 'mood: a night city made of dots' },
  ],
  layers: rainLayers,
}
export const framesBoard: WidgetPreset[] = [framesRain, framesCity, framesCrossing, framesSnow]
/** The visitor's marks, for the checks. */
export { V as framesMarks }
