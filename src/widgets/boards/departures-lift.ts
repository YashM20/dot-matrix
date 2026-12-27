/**
 * DEPARTURES · LIFT (#534): a ten-floor building in section beside a dot-matrix floor indicator. The building is
 * `./departures-lift-scene.ts`, the indicator `./departures-lift-panel.ts`, the lift itself `./departures-lift-sim.ts`.
 *
 * Nobody playing: the attract loop (38 s), people arriving on a schedule, a pure function of t mod the loop, so the
 * wrap is seamless and goldens are stable. Its one red is a hall call: the lamp on that floor and its number on the
 * strip, lit until the car arrives.
 *
 * Input: tap a floor to call the car there (your call, in red); tap the car, then a floor or a strip button, to pick
 * where it goes; tap the panel to open the doors. Keys: the arrow keys on the building pick your floor, Enter or
 * Space on the panel opens the doors; on the card's page 0 to 9 call a floor. The first input takes the lift from the
 * loop where it is and runs it live; with nobody about, people keep arriving. Under reduced motion the card is a
 * still; an input runs the host's clock (`playing`, #495) while the car steps floor to floor with no travel, then the
 * card is a still again (nobody new arrives on their own there).
 *
 * A pure draw (`pureDraw`: `describe()` for the card's name, an export, X-ray, a bench) is not the card on screen: it
 * draws the lift as it stands and leaves the visitor's state alone.
 *
 * The live lift is card state on the main thread: in the sampling worker the card throws, so it samples on the main
 * thread (`src/workers/client.ts`), like the X-ray belt.
 */
import type { Control } from '../../engine/context'
import type { CellBounds, Layer } from '../../engine/types'
import { hash01 } from '../../engine/math'
import { stampDirty } from '../../engine/sampler/dirty'
import { TILE, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { BUILDING, carBox, floorAt, floorY, buildingLayer, resetBuildingDirty } from './departures-lift-scene'
import { PANEL, STRIP, panelLayers, stripHit } from './departures-lift-panel'
import { DT, FLOORS, LOOP, Phase, arrive, attractAt, callYou, carCall, copyLift, openDoors, step, type Lift } from './departures-lift-sim'

/** Loop time of board time t, on a 1/120 s grid so t and t + LOOP give the same value. */
export const loopTime = (t: number) => Math.round((((t % LOOP) + LOOP) % LOOP) * 120) / 120 % LOOP
/** The loop time reduced motion holds: the car at 6 with its doors open, a call lit red on 1. */
export const STILL = 8
/** Most sim steps one frame takes; seconds a pick waits for its floor; quiet seconds before people arrive again. */
const MAX_STEPS = 45, PICK_S = 6, QUIET_S = 7, ARRIVE_S = 6

/** A press being followed: where it went down (cells, board time and page ms), how far it moved, and its pointer's id and press time. */
interface Touch { x0: number; y0: number; t0: number; at: number; moved: number; lx: number; ly: number; key: string }
/** Page milliseconds (0 where there is no clock), to drop a press left over from another page. */
const nowMs = () => globalThis.performance?.now() ?? 0
/** A press whose lift never got a frame still counts as a tap if it went down this recently (ms). */
const LOST_TAP_MS = 600
const S = {
  lastT: -Infinity, live: null as Lift | null, acc: 0, wait: false, picking: false, pickT: 0, lastInput: 0, nextArrive: 0, arrivals: 0,
  touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: new Map<string, number>(),
}
/** Back to the loop (a fresh board clock, and the checks). */
export function resetLift() {
  Object.assign(S, { lastT: -Infinity, live: null, acc: 0, wait: false, picking: false, pickT: 0, lastInput: 0, nextArrive: 0, arrivals: 0 })
  S.touches.clear(); S.taps.clear(); S.held.clear()
  liftDirty.id = 0; liftDirty.panel = ''; liftDirty.focus = true
  resetBuildingDirty()
}
const busy = (s: Lift) => s.phase !== Phase.Idle || s.you >= 0 || s.riders.length > 0 || s.calls.length > 0 || s.walkers.length > 0 || s.waiting.some(w => w.length > 0)
/** Under reduced motion the host runs the clock while the visitor's lift has work to do (#495). */
export const liftPlaying = () => S.wait || (S.live !== null && busy(S.live))

/** The visitor takes the lift where the loop has it. */
function own(ctx: WidgetContext, clocked: boolean): Lift {
  if (!S.live) {
    const rm = !!ctx.reducedMotion
    S.live = copyLift(attractAt(rm && !ctx.playing ? STILL : loopTime(ctx.t)))
    S.acc = 0
  }
  if (!clocked) S.wait = true
  S.lastInput = ctx.t; S.nextArrive = ctx.t + QUIET_S
  return S.live
}
/** Where someone who answers a call on floor f is going: another floor, varied per call. */
const destOf = (f: number) => { const k = 1 + Math.floor(hash01(f, S.arrivals++, 534) * (FLOORS - 1)); return (f + k) % FLOORS }

type Act = { kind: 'hall' | 'car' | 'pick' | 'doors'; f: number }
function act(ctx: WidgetContext, clocked: boolean, a: Act) {
  const s = own(ctx, clocked)
  if (a.kind === 'pick') { S.picking = true; S.pickT = ctx.t; return }
  if (a.kind === 'doors') { openDoors(s); return }
  if (a.kind === 'car' || (a.kind === 'hall' && S.picking)) { carCall(s, a.f); S.picking = false; return }
  callYou(s, a.f, destOf(a.f), !!ctx.reducedMotion)
}
/** What a tap at (x, y) does. */
function tapAt(x: number, y: number, car: number): Act | null {
  const [cx, cy, cw, ch] = carBox(car)
  if (x >= cx && x <= cx + cw && y >= cy && y <= cy + ch) return { kind: 'pick', f: -1 }
  const f = stripHit(x, y)
  if (f >= 0) return { kind: 'car', f }
  const [bx, by, bw, bh] = BUILDING
  if (x >= bx && x <= bx + bw && y >= by && y <= by + bh) return { kind: 'hall', f: floorAt(y) }
  if (x >= PANEL.x0 && x <= PANEL.x1 && y >= PANEL.y0 && y <= PANEL.y1) return { kind: 'doors', f: -1 }
  return null
}
/** A data key went up since the last frame. */
function rose(ctx: WidgetContext, key: string): boolean {
  const v = ctx.data[key] ?? 0, was = S.held.get(key) ?? v
  S.held.set(key, v)
  return v >= .5 && was < .5
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext): void {
  if (IN_WORKER) throw new Error('the lift keeps its calls on the main thread')
  const rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing, t = ctx.t
  if (clocked) {
    // a call at t = 0 while the clock runs is a probe: it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    if (!rm && t < S.lastT - .5) resetLift()
  }
  const car = S.live ? S.live.car : attractAt(rm && !ctx.playing ? STILL : loopTime(t)).car
  // taps: a press that lifts without moving far, judged where it went down
  const seen = new Set<number | string>()
  const tap = (s: Touch) => { const a = tapAt(s.x0, s.y0, car); if (a) act(ctx, clocked, a) }
  const now = nowMs()
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    const key = `${p.id}:${p.tDown}`
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (s && s.key !== key) s = undefined
      if (!s) S.touches.set(p.id, (s = { x0: p.x, y0: p.y, t0: t, at: now, moved: 0, lx: p.x, ly: p.y, key }))
      s.moved += Math.hypot(p.x - s.lx, p.y - s.ly); s.lx = p.x; s.ly = p.y
      continue
    }
    // the lift of the press being followed (same pointer, same press); a record from another press (a page the card
    // left mid-press) is dropped without a tap
    const s = S.touches.get(p.id)
    if (s && s.key === key) { if (s.moved <= 3 && (!clocked || t - s.t0 < .6)) tap(s); S.touches.delete(p.id); S.taps.add(key) }
    else if (s) S.touches.delete(p.id)
    else if (p.up && p.tUp - p.tDown < .6 && !S.taps.has(key)) { tap({ x0: p.x, y0: p.y, t0: t, at: now, moved: 0, lx: p.x, ly: p.y, key }); S.taps.add(key) }
  }
  // a press gone without a frame of its lift (a still is sampled only on a change) still counts, if it is recent
  for (const [id, s] of S.touches) if (!seen.has(id)) {
    if (s.moved <= 3 && now - s.at < LOST_TAP_MS && (!clocked || t - s.t0 < .6)) tap(s)
    S.touches.delete(id); S.taps.add(s.key)
  }
  if (S.taps.size > 32) S.taps.clear()
  // keys: the building's control takes no pointer input (its `map` keeps the value), so a change here is a key press
  const floor = Math.round(ctx.data.floor ?? FLOORS - 1), last = S.held.get('floor')
  S.held.set('floor', floor)
  if (last !== undefined && floor !== last) act(ctx, clocked, { kind: 'hall', f: FLOORS - 1 - floor })
  // the doors button pressed with no pointer down: Enter or Space, or a screen reader's click (no visible focus then).
  // A pointer on the panel raises it too, but that press is a tap, read above
  if (rose(ctx, 'doors') && !(ctx.pointers ?? []).some(p => p.down)) act(ctx, clocked, { kind: 'doors', f: -1 })
  for (let f = 0; f < FLOORS; f++) if (rose(ctx, `k${f}`)) act(ctx, clocked, { kind: 'hall', f })
  if (S.picking && clocked && t - S.pickT > PICK_S) S.picking = false
}

/** Run the live lift up to board time t. */
function advance(ctx: WidgetContext) {
  const s = S.live!, t = ctx.t, rm = !!ctx.reducedMotion
  if (S.wait || !Number.isFinite(S.lastT)) { S.wait = false; S.lastT = t; S.acc = 0; return }
  const gap = t - S.lastT
  S.lastT = t
  if (gap <= 0 || gap > 1) return
  S.acc += gap
  let n = Math.min(MAX_STEPS, Math.floor(S.acc / DT + 1e-6))
  S.acc = n === MAX_STEPS ? 0 : S.acc - n * DT
  while (n-- > 0) {
    // with nobody about, people keep arriving (not under reduced motion, where the clock runs only for the visitor)
    if (!rm && !busy(s) && t >= S.nextArrive && t - S.lastInput > QUIET_S) {
      const f = Math.floor(hash01(S.arrivals, 7, 534) * FLOORS)
      arrive(s, f, [destOf(f)]); S.nextArrive = t + ARRIVE_S
    }
    step(s, rm)
  }
}

const PANEL_BOX: CellBounds = [PANEL.x0, PANEL.y0, PANEL.x1, PANEL.y1]
let nextLiftDirtyId = 1
const liftDirty = { id: 0, panel: '', focus: true }
function panelKey(s: Lift, motion: boolean, picking: boolean, blink: boolean): string {
  const moving = s.v > 0 || s.phase === 1
  const arrow = s.dir === 0 ? '0' : `${s.dir}:${motion && moving ? Math.floor(s.arrow) % 30 : 0}`
  const u = motion ? Math.min(1, s.roll / .28) : 1
  const roll = s.dir === 0 || u >= 1 || s.prev === s.shown ? '1' : `${u}`
  let strip = 0
  for (let f = 0; f < FLOORS; f++) if (s.riders.includes(f) || s.calls.includes(f)) strip |= 1 << f
  return `${arrow}|${s.prev}|${s.shown}|${roll}|${s.you}|${strip}|${picking ? (blink ? 2 : 1) : 0}`
}

export function liftLayers(ctx: WidgetContext): Layer[] {
  const rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing, probe = pureDraw(ctx)
  if (!probe) {
    ;(globalThis as any).__T892?.push(['lift', Math.round(globalThis.performance?.now() ?? 0), rm, !!ctx.playing, ctx.data.k9, S.held.get('k9'), S.live ? S.live.you : 'none', S.wait])
    input(ctx)
    if (S.live && clocked) advance(ctx)
  }
  const s = S.live ?? attractAt(rm && !ctx.playing ? STILL : loopTime(ctx.t))
  const clock = rm ? 0 : ctx.t, fu = ui(ctx, 'floor'), du = ui(ctx, 'doors'), focused = fu.focus || du.focus
  const blink = rm || ctx.t % .8 < .5
  const bLayer = buildingLayer(s, ctx.t, !rm, !probe)
  const pLayers = panelLayers(s, { motion: !rm, picking: S.picking, blink })
  const out = [bLayer, ...pLayers]
  if (fu.focus) {
    const f = FLOORS - 1 - Math.round(ctx.data.floor ?? FLOORS - 1)
    out.push(marching(rr(BUILDING[0] - 1, floorY(f + 1) + 1, BUILDING[2] - 2, floorY(f) - floorY(f + 1), 2), clock, 0))
  }
  if (du.focus) out.push(marching(rr(STRIP[0] - 3, PANEL.y0 + 3, STRIP[2] + 6, PANEL.y1 - PANEL.y0 - 6, 5), clock, 0))
  if (!probe) {
    const prevId = liftDirty.id, id = nextLiftDirtyId++, pk = panelKey(s, !rm, S.picking, blink)
    if (prevId > 0 && !focused && !liftDirty.focus && bLayer.dirty !== undefined) {
      const pDirty = pk === liftDirty.panel ? null : PANEL_BOX
      for (const l of pLayers) l.dirty = pDirty
    } else {
      bLayer.dirty = undefined
    }
    liftDirty.id = id; liftDirty.panel = pk; liftDirty.focus = focused
    stampDirty(out, prevId, id)
  }
  return out
}

/** Pointers are read raw (taps), so the building's control keeps its value under a pointer and changes only by key. */
const hold = (_x: number, _y: number, v: number) => v
export const liftControls: Control[] = [
  {
    key: 'floor', kind: 'segmented', options: FLOORS, orientation: 'vertical', box: BUILDING, map: hold,
    optionLabels: Array.from({ length: FLOORS }, (_, i) => (i === FLOORS - 1 ? 'Ground floor' : `Floor ${FLOORS - 1 - i}`)),
    label: 'Building: tap a floor or use the arrow keys to call the lift; tap the car, then a floor, to send it there',
  },
  // a plain button, so Enter, Space and a screen reader's click press it (`input` skips a press with a pointer down)
  { key: 'doors', kind: 'button', box: [PANEL.x0, PANEL.y0, PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0], label: 'Floor indicator: press Enter to open the doors; tap a number to send the car there' },
]
/** The card page's keys: 0 to 9 call a floor (Enter stays with the page's buttons and links). */
const KEYS: Record<string, string> = {}
for (let f = 0; f < FLOORS; f++) { KEYS[`Digit${f}`] = `k${f}`; KEYS[`Numpad${f}`] = `k${f}` }

export const lift: WidgetPreset = {
  id: 'lift', name: 'Lift', label: 'LIFT', group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, fps: 24, inset: 'dark',
  defaults: { floor: FLOORS - 1, doors: 0, ...Object.fromEntries(Array.from({ length: FLOORS }, (_, f) => [`k${f}`, 0])) },
  controls: liftControls,
  keys: KEYS,
  playing: liftPlaying,
  credit: { by: ['Elisha Otis'], title: 'Elevator patent drawing, 1861 (US National Archives, Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Elisha_Otis%27s_Elevator_Patent_Drawing_-_NARA_-_305889.jpg', note: 'mood and mechanics: the car on its ropes over the sheave' },
  layers: liftLayers,
}
/** The visitor's lift, for the checks. */
export const liftState = () => ({ live: S.live, picking: S.picking, wait: S.wait })
