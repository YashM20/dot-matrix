/**
 * FRAMES · the night city card (#468): input and the preset. The scene is `./frames-night.ts`.
 *
 * Input: drag sideways to pan the skyline (nearer towers move more); tap a tower to switch its windows off, floor by
 * floor, and tap again to light it back up. Keys: the arrows on the skyline pan it; the tower picker's arrows move a
 * ring between towers, and Enter or Space on the city switches the picked one. Reduced motion shows a still frame.
 *
 * On a phone (#467) the card is a 4:3 crop of the same frame from column 48 (`PHONE`, `WidgetPreset.narrow`); taps,
 * the pick ring and the readout follow the crop.
 *
 * The switches and the drag are card state on the main thread, like the rain window's marks (the worker build never
 * samples a frames card). Without input the card is a pure function of t mod 24, so the wrap is seamless.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { warmChain } from '../warm'
import { FULL, H, PHONE, PHONE_BELOW, W, Y0, towerAt, type Crop } from './frames-skyline'
import { DEPTH, P, PAN, depthOf, driftAt, pickable, planes, type Switch } from './frames-night'
import { GRID, cityLayers, nightReady, paintCity, stepNightTables } from './frames-night-paint'

/** The phone crop (#467): from column 48, so the tallest tower stands near the middle and the right near tower frames it. */
const PHONE_CROP: Crop = { x0: 48, cols: PHONE.cols }
/** Loop time of board time t, on a 1/120 s grid so t and t + 24 give the same value. */
export const cityLoop = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The still moment reduced motion shows: the red light on, the train on the viaduct. */
export const STILL = 9.6

interface Touch { x0: number; t0: number; moved: number; lx: number; base: number }
const S = { lastT: -Infinity, drag: 0, touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: false, switches: new Map<string, Switch>() }
/** Forget every switch, drag and touch (a fresh board clock, and the checks). */
export function resetCity() { S.lastT = -Infinity; S.drag = 0; S.touches.clear(); S.taps.clear(); S.held = false; S.switches.clear() }
/** The pan in near-plane cells: the keys' share (`pan` in −1…1) plus the visitor's drag, kept in range. */
const panOf = (data: Record<string, number>) => Math.max(-PAN, Math.min(PAN, (data.pan ?? 0) * PAN + S.drag))
/** Pan offset of plane d (0 far, 1 mid, 2 near) at pan `pan` and loop time lt, drift included: where it is painted. */
const offOf = (d: number, pan: number, lt: number) => Math.round((pan + driftAt(lt)) * DEPTH[depthOf(d)])
/** The tower under scene cell (x, y): the nearest plane that has one there. */
export function towerUnder(x: number, y: number, pan: number, lt: number): [number, number] | null {
  for (let d = 2; d >= 0; d--) { const id = towerAt(planes[d], Math.round(x), Math.round(y), offOf(d, pan, lt)); if (id >= 0) return [d, id] }
  return null
}
function flip(key: string, t: number) {
  const s = S.switches.get(key)
  S.switches.set(key, { dark: !s?.dark, t })
}
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, lt: number, x0: number) {
  if (IN_WORKER) return
  // a call at t = 0 while the clock runs is a probe (DotCanvas asks a new form's first frame for GPU passes when the
  // card switches between its wide and phone forms): it leaves the visitor's marks alone; a real restart resets next frame
  if (ctx.t === 0 && S.lastT > .5) return
  if (ctx.t < S.lastT - .5) resetCity()
  S.lastT = ctx.t
  const t = ctx.t, seen = new Set<number | string>(), tap = (x: number, y: number) => { const hit = towerUnder(x + x0, y - Y0, panOf(ctx.data), lt); if (hit) flip(`${hit[0]}:${hit[1]}`, t) }
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { x0: p.x, t0: t, moved: 0, lx: p.x, base: S.drag }))
      s.moved += Math.abs(p.x - s.lx)
      // the city follows the finger cell for cell once it has moved a little (the near plane, the others less)
      // the drag stops where the pan does (keys' share included), and a drag past the end rebases, so turning back
      // moves the city at once
      if (s.moved > 2) {
        const keys = (ctx.data.pan ?? 0) * PAN, want = s.base + p.x - s.x0
        S.drag = Math.max(-PAN - keys, Math.min(PAN - keys, want))
        s.base += S.drag - want
      }
      s.lx = p.x
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && t - s.t0 < .5) tap(s.x0, p.y); S.touches.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && p.y >= Y0) { tap(p.x, p.y); S.taps.add(key) }
  }
  for (const id of [...S.touches.keys()]) if (!seen.has(id)) S.touches.delete(id)
  if (S.taps.size > 32) S.taps.clear()
  // Enter / Space on the city switches the picked tower (a key press only: a pointer press already tapped)
  const on = (ctx.data.light ?? 0) >= .5
  if (on && !S.held && ctx.focus === 'light' && !(ctx.pointers ?? []).some(p => p.down)) { const [d, id] = pickable[pickedOf(ctx.data)]; flip(`${d}:${id}`, t) }
  S.held = on
}
const pickedOf = (data: Record<string, number>) => Math.max(0, Math.min(pickable.length - 1, Math.round(data.pick ?? 0)))
/** The picked tower's outline box (card cells of `crop`) at pan `pan`, kept inside the part of the scene it shows. */
function pickBox(data: Record<string, number>, pan: number, lt: number, crop: Crop): [number, number, number, number] {
  const [d, id] = pickable[pickedOf(data)], tw = planes[d].towers[id], o = offOf(d, pan, lt) - crop.x0, cols = crop.cols
  // clamped to the grid, at least 3 cells wide, so a tower panned off the edge still shows its ring there
  const x0 = Math.max(2, Math.min(cols - 5, tw.x0 + o - 1)), x1 = Math.max(x0 + 3, Math.min(cols - 2, tw.x0 + tw.w + o)), y0 = Math.max(Y0 + 2, tw.tip[1] + Y0 - 1), y1 = Math.min(Y0 + H - 2, tw.base + Y0)
  return [x0, y0, Math.max(3, x1 - x0), Math.max(3, y1 - y0)]
}

/** The controls over a card `cols` cells wide. */
const controlsOf = (cols: number): Control[] => [
  { key: 'pan', kind: 'slider', min: -1, max: 1, step: .05, box: [0, Y0, cols, H], label: 'Skyline: the arrow keys pan the city' },
  { key: 'pick', kind: 'segmented', options: pickable.length, box: [0, Y0, cols, H], label: 'Tower: the arrow keys pick a tower to switch' },
  { key: 'light', kind: 'button', gesture: 'surface', box: [0, Y0, cols, H], label: 'Night city: drag to pan, tap a tower or press Enter to switch its windows' },
]
export const cityControls = controlsOf(W)
/** The card's layers, showing `crop` of the scene: the whole of it on a wide screen, the phone crop under PHONE_BELOW. */
function cityView(crop: Crop) {
  const cols = crop.cols, T = layoutFor({ ...GRID, cols })
  return (ctx: WidgetContext): Layer[] => {
    const still = !!ctx.reducedMotion, lt = still ? STILL : cityLoop(ctx.t)
    // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
    if (!pureDraw(ctx)) input(ctx, lt, crop.x0)
    const pan = panOf(ctx.data), share = paintCity(lt, pan, S.switches, ctx.t), clock = still ? 0 : ctx.t
    const [bx, by, bw, bh] = pickBox(ctx.data, pan, lt, crop)
    return [
      layer(T.text(`LIT ${String(Math.round(share * 100)).padStart(2, '0')}%`, cols - 1, 0, { align: 'right' }), 'mid'),
      ...cityLayers(crop),
      ...(ui(ctx, 'pan').focus ? [marching(rr(4, Y0 + 4, cols - 8, H - 8, 6), clock, 0)] : []),
      ...(ui(ctx, 'pick').focus || ui(ctx, 'light').focus ? [marching(rr(bx, by, bw, bh, 2), clock, 1)] : []),
    ]
  }
}
export const cityFrame = cityView(FULL)

export const framesCity: WidgetPreset = {
  id: 'frames-city', name: 'Night City', label: 'NIGHT CITY', group: 'photo', chrome: 'dots', grid: GRID, inset: 'dark', animated: true, fps: 15,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0, opacityMode: 'constant' },
  defaults: { pan: 0, pick: 0, light: 0 },
  controls: cityControls,
  narrow: { below: PHONE_BELOW, grid: PHONE, controls: controlsOf(PHONE.cols), layers: cityView(PHONE_CROP) },
  localState: () => S.drag !== 0 || S.switches.size > 0 || S.touches.size > 0 || S.held,
  prepare: () => {
    const steps: (() => boolean)[] = []
    if (!blueNoiseReady()) steps.push(() => stepBlueNoise(240))
    if (!nightReady()) steps.push(() => stepNightTables())
    return warmChain(steps)
  },
  credit: [
    { by: ['Yukino Ohmura'], title: 'Tokyo nightscapes in neon dot stickers (2014)', source: 'https://www.animenewsnetwork.com/interest/2014-02-03/artist-recreates-tokyo-nightscapes-with-neon-dots', note: 'mood: a night city made of dots' },
  ],
  layers: cityFrame,
}
/** The visitor's switches, for the checks. */
export const citySwitches: ReadonlyMap<string, Switch> = S.switches
