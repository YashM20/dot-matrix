/**
 * Board · OPTICS (#459): a film camera's viewfinder, and the darkroom that prints what it shoots (`./optics-darkroom.ts`, #917).
 *
 * A halftone street inside the finder's dark border, a split-image circle in the middle ringed by a microprism collar,
 * brightline corners, and an exposure readout under the window. `./optics-scenes.ts` holds the scenes, `./optics-view.ts`
 * bakes them and composes a frame from the focus error.
 *
 * The loop (14 s a scene): the focus drifts in, overshoots, settles and holds sharp; then the shutter fires (the
 * finder blacks out top to bottom and opens on the next scene). The one red: the exposure readout and the focus dot
 * in the centre, lit only while the halves line up. Without input a frame is a pure function of t mod the loop, so the
 * wrap is seamless and goldens are stable.
 *
 * Input: drag sideways (or the arrow keys on the focus ring) to rack focus; a tap (or Space / Enter on the shutter)
 * fires the shutter and steps to the next scene. The first touch stops the drift where it is and hands the ring to
 * the visitor. Reduced motion shows the first scene held sharp; a drag racks that still, and the shutter runs the host's
 * clock for its wipe (`playing`, #495), then the card is a still again.
 *
 * The focus and the shutter are card state on the main thread (like FRAMES): the worker build resolves this module to
 * `./optics-worker-stub.ts`, so the worker never samples it.
 */
import type { Control } from '../../engine/context'
import type { Field, Layer } from '../../engine/types'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { pad2 } from '../numbered'
import { circle, marching, rr, ui, type Shape } from '../dot-controls'
import { smoothstep } from '../../engine/math'
import { CX, CY, scenes } from './optics-scenes'
import { C0, C1, COLLAR, K, NX, NY, ORIGIN, R0, R1, SHARP, at, bakeStep, collarSites, compose, isBaked, outlineSites, tone, yOf } from './optics-view'
import { warmSlices, type WarmRunner } from '../warm'
import { expose, rewind } from './optics-roll'
import { darkroomCards } from './optics-darkroom'

const T = layoutFor(TILE)
/** A scene's time (s), the loop (s), when the loop fires the shutter in a scene, and the wipe's length (s). */
export const SEG = 14, P = SEG * scenes.length, FIRE = 13.4, WIPE = SEG - FIRE
/** Loop time of board time t, on a 1/120 s grid so t and t + P give the same value. */
export const loopTime = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** The ring's offset from sharp s seconds into a scene's drift: in from one side, overshoot, settle by 8.2 s. */
const KEYS: [number, number][] = [[0, 1], [3.4, -.45], [6, .18], [8.2, 0]]
export function drift(k: number, s: number): number {
  const d0 = k % 2 ? -.42 : .5
  for (let j = 1; j < KEYS.length; j++) {
    const [t0, a] = KEYS[j - 1], [t1, b] = KEYS[j]
    if (s < t1) return d0 * (a + (b - a) * smoothstep(t0, t1, s))
  }
  return 0
}
/** The focus ring's distance scale: ring 0 to 1 in eight marks. */
const MARKS = ['0.7', '1', '1.5', '2', '3', '5', '10', 'INF']
export const distanceOf = (ring: number) => MARKS[Math.round(Math.max(0, Math.min(1, ring)) * (MARKS.length - 1))]

/** The window's box in card cells: the controls cover it. */
const BOX: [number, number, number, number] = [0, Math.floor(yOf(R0) - 2), TILE.cols, Math.ceil(yOf(R1) - yOf(R0) + 4)]
// ── input ─────────────────────────────────────────────────────────────────────
interface Touch { x0: number; t0: number; moved: number; lx: number; base: number | null; key: string }
/**
 * `own`: the visitor holds the ring (the drift has stopped). `drag`: the ring minus the keys' value. `scene`, `frame`:
 * the scene shown and the frame counter once the visitor holds it. `fire`: when the visitor's shutter fired (board
 * time); `from`: the scene it fired on; `wait`: a shutter pressed on a reduced-motion still, timed by the next clocked frame.
 */
const S = {
  lastT: -Infinity, own: false, drag: 0, scene: 0, frame: 7, fire: null as number | null, from: 0, wait: false,
  lastRing: NaN, touches: new Map<number | string, Touch>(), taps: new Set<string>(), held: false,
}
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetOptics() {
  Object.assign(S, { lastT: -Infinity, own: false, drag: 0, scene: 0, frame: 7, fire: null, from: 0, wait: false, lastRing: NaN, held: false })
  S.touches.clear(); S.taps.clear(); rewind()
}
/** The loop's own state at loop time lt: the scene, where its shutter is, the ring. Reduced motion holds STILL. */
const auto = (lt: number) => { const k = Math.floor(lt / SEG), s = lt - k * SEG; return { k, s, ring: scenes[k].sharp + drift(k, s) } }
/** The loop time reduced motion holds: the first scene, sharp. */
export const STILL = 10
/**
 * The warm-up before the first draw (`prepare`, #794): the scenes the first frame shows, baked in slices (the one at the
 * board time it draws at, `at`, read again each slice, and the next one in its shutter's wipe; the still's scene under
 * reduced motion). The first draw baked its scene in one go, 3 x 3 samples a dot and five blur levels:
 * /widget/optics-finder/'s longest task. A run that skips it draws the same frame.
 */
export function prepareOptics(_data: Record<string, number>, rm: boolean, at?: () => number): WarmRunner | undefined {
  const want = () => {
    if (S.own) return [S.scene]
    const a = auto(rm ? STILL : loopTime(at?.() ?? 0))
    return a.s >= FIRE ? [a.k, (a.k + 1) % scenes.length] : [a.k]
  }
  if (want().every(isBaked)) return undefined
  return warmSlices(() => { for (const k of want()) if (bakeStep(k)) return true; return false })
}
/** The visitor takes the ring where the loop has it (no jump), keyed to the keys' value `keys`. */
function own(lt: number, keys: number) {
  if (S.own) return
  const a = auto(lt), next = a.s >= FIRE
  S.own = true; S.scene = next ? (a.k + 1) % scenes.length : a.k; S.frame = 7 + (next ? a.k + 1 : a.k)
  S.drag = (next ? scenes[S.scene].sharp + drift(S.scene, 0) : a.ring) - keys
}
const clampRing = (keys: number) => { S.drag = Math.max(-keys, Math.min(1 - keys, S.drag)) }
/** Fire the shutter at board time t. */
function fire(t: number, lt: number, keys: number, clocked: boolean) {
  own(lt, keys)
  if (!clocked) { S.wait = true; return }
  if (S.fire !== null && t - S.fire < WIPE) return
  // the frame goes on the roll for the darkroom (`./optics-darkroom.ts`) to print, as sharp as it was focused
  expose({ scene: S.scene, d: Math.max(0, Math.min(1, keys + S.drag)) - scenes[S.scene].sharp, frame: S.frame, t })
  S.fire = t; S.from = S.scene; S.scene = (S.scene + 1) % scenes.length; S.frame = S.frame % 36 + 1
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, lt: number): void {
  if (IN_WORKER) throw new Error('the viewfinder keeps its focus on the main thread')
  const rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing, t = ctx.t, keys = ctx.data.ring ?? scenes[0].sharp
  if (clocked) {
    // a call at t = 0 while the clock runs is a probe (DotCanvas asks a new form's first frame for GPU passes): it
    // leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    if (!rm && t < S.lastT - .5) resetOptics()
    // the first clocked frame after a shutter pressed on a still: the wipe starts now
    if (S.wait) { S.wait = false; S.fire = null; fire(t, lt, keys, true) }
    S.lastT = t
  }
  // the keys moved the ring: the visitor holds it from where the loop had it
  if (!Number.isNaN(S.lastRing) && keys !== S.lastRing && !S.own) own(lt, S.lastRing)
  S.lastRing = keys
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { x0: p.x, t0: t, moved: 0, lx: p.x, base: null, key: `${p.id}:${p.tDown}` }))
      s.moved += Math.abs(p.x - s.lx)
      // a sideways drag racks the ring: the card's width is the whole scale, from where the ring was when the drag
      // began; past an end it rebases, so turning back racks at once
      if (s.moved > 2) {
        own(lt, keys)
        if (s.base === null) s.base = S.drag - (p.x - s.x0) / TILE.cols
        const want = s.base + (p.x - s.x0) / TILE.cols
        S.drag = want; clampRing(keys); s.base += S.drag - want
      }
      s.lx = p.x
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (clocked && s.moved <= 2 && t - s.t0 < .5) fire(t, lt, keys, true); S.touches.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && p.y >= BOX[1]) { if (clocked) fire(t, lt, keys, true); S.taps.add(key) }
  }
  // a touch gone without a frame of its lift still counts as a tap, once
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (clocked && s.moved <= 2 && t - s.t0 < .5) fire(t, lt, keys, true); S.touches.delete(id); S.taps.add(s.key) }
  if (S.taps.size > 32) S.taps.clear()
  // Space / Enter on the shutter (a key press only: a pointer press already tapped). In a still the clock stands, so
  // there a press is only the button's value going up, which a pointer press sets too (like ARCADE, #495): a still
  // never fires from the pointer, so one tap fires once
  const on = (ctx.data.shutter ?? 0) >= .5
  // and only while the shutter has the focus or the press: a caller that draws the card with its defaults (the page's
  // stats, an export) resets `held`, and its next frame must not read as a second press
  const mine = ctx.focus === 'shutter' || ctx.pressed === 'shutter'
  if (on && !S.held && mine && (!clocked || !(ctx.pointers ?? []).some(p => p.down || t - p.tDown < .35))) fire(t, lt, keys, clocked)
  S.held = on
  if (S.own) clampRing(keys)
}
/** Under reduced motion the host runs the clock while the visitor's shutter wipes (#495). */
export const opticsPlaying = () => S.wait || (S.fire !== null && S.lastT - S.fire < WIPE)

// ── a frame ───────────────────────────────────────────────────────────────────
/** What the card shows now: the scene(s), the ring, and the shutter curtain. */
export interface Shot { scene: number; ring: number; frame: number; wipe: null | { u: number; next: number; nextRing: number } }
export function shotAt(ctx: WidgetContext, lt: number): Shot {
  const keys = ctx.data.ring ?? scenes[0].sharp
  if (S.own) {
    // a wipe shows on clocked frames only: a still's t stands at 0, before the fire
    const still = !!ctx.reducedMotion && !ctx.playing, u = S.fire === null || still ? Infinity : ctx.t - S.fire
    const ring = Math.max(0, Math.min(1, keys + S.drag))
    return u >= 0 && u < WIPE ? { scene: S.from, ring, frame: S.frame, wipe: { u, next: S.scene, nextRing: ring } } : { scene: S.scene, ring, frame: S.frame, wipe: null }
  }
  const a = auto(lt), frame = 7 + a.k
  if (a.s < FIRE) return { scene: a.k, ring: a.ring, frame, wipe: null }
  const next = (a.k + 1) % scenes.length
  return { scene: a.k, ring: a.ring, frame: next ? frame + 1 : 7, wipe: { u: a.s - FIRE, next, nextRing: scenes[next].sharp + drift(next, 0) } }
}
/** The curtain u seconds into a wipe: rows above `edge` show `top`, the rest `bottom` (null: black). */
function curtain(u: number): { edge: number; top: 'old' | 'new' | null; bottom: 'old' | 'new' | null } {
  const rows = R1 - R0 + 1
  if (u < .22) return { edge: R0 + Math.round(rows * u / .22), top: null, bottom: 'old' }
  if (u < .3) return { edge: R1 + 1, top: null, bottom: null }
  return { edge: R0 + Math.round(rows * Math.min(1, (u - .3) / .28)), top: 'new', bottom: null }
}

const buf = new Float32Array(NX * NY), other = new Float32Array(NX * NY), view = new Float32Array(NX * NY)
const ring = new Float32Array(collarSites.length), ringNext = new Float32Array(collarSites.length), ringView = new Float32Array(collarSites.length)
/** The brightline frame: four corners inside the window, on the lattice. */
const BRIGHT = new Uint8Array(NX * NY)
{
  const x0 = C0 + 3, x1 = C1 - 3, y0 = R0 + 2, y1 = R1 - 2, arm = 4
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    for (let k = 0; k < arm; k++) { BRIGHT[cy * NX + cx + sx * k] = 1; BRIGHT[(cy + sy * k) * NX + cx] = 1 }
  }
}
/** The lattice row a card row falls in (the curtain covers whole rows, the collar's sites with them). */
const rowOf = (y: number) => Math.round((y - ORIGIN[1] + .5) / K - .5)
/** A sites layer whose value is looked up per site: `vals[j]` for site j (keyed by position to a tenth of a cell). */
function sitesLayer(sites: [number, number][], vals: ArrayLike<number>, size: number, tn: Layer['tone']): Layer {
  const index = new Map(sites.map(([x, y], j) => [Math.round(x * 10) * 1e5 + Math.round(y * 10), j]))
  const field: Field = (u, v) => vals[index.get(Math.round(u * (TILE.cols - 1) * 10) * 1e5 + Math.round(v * (TILE.rows - 1) * 10)) ?? -1] ?? 0
  return layer({ field, sites, size }, tn)
}
const outlineOn = new Float32Array(outlineSites.length)
/** A line under the distance caption (card row 8.5, between the label row and the window). */
const UNDER: Shape = (_d, sp) => Array.from({ length: Math.floor(34 / sp) + 1 }, (_, k): [number, number] => [109 + k * sp, 8.5])
const latticeLayer = (field: Field, tn: Layer['tone']): Layer => layer({ field, lattice: K, origin: ORIGIN }, tn)
/** The readout's row: one line of 5 × 7 type under the window. */
const READ = 132

export function opticsLayers(ctx: WidgetContext): Layer[] {
  const rm = !!ctx.reducedMotion, lt = rm && !ctx.playing ? STILL : loopTime(ctx.t)
  // a pure draw (#565: describe(), an export, X-ray) draws the visitor's state as it stands and takes no input
  if (!pureDraw(ctx)) input(ctx, lt)
  const shot = shotAt(ctx, rm && !ctx.playing && !S.own ? STILL : lt), sc = scenes[shot.scene]
  const d = shot.ring - sc.sharp, sharp = !shot.wipe && Math.abs(d) < SHARP, shimmer = rm ? 0 : Math.floor(ctx.t * 6) & 1
  compose({ scene: shot.scene, d, shimmer }, buf, ring)
  ringView.set(ring); outlineOn.fill(1)
  if (shot.wipe) {
    const w = shot.wipe, cu = curtain(w.u), pick = (r: number) => (r < cu.edge ? cu.top : cu.bottom)
    if (cu.top === 'new' || cu.bottom === 'new') compose({ scene: w.next, d: w.nextRing - scenes[w.next].sharp, shimmer }, other, ringNext)
    for (let r = R0; r <= R1; r++) {
      const src = pick(r)
      for (let c = C0; c <= C1; c++) { const i = r * NX + c; buf[i] = src === 'old' ? buf[i] : src === 'new' ? other[i] : -1 }
    }
    // the reticle is on the screen behind the mirror: the curtain hides it with the picture
    collarSites.forEach(([, y], j) => { const src = pick(rowOf(y)); ringView[j] = src === 'old' ? ring[j] : src === 'new' ? ringNext[j] : 0 })
    outlineSites.forEach(([, y], j) => { outlineOn[j] = pick(rowOf(y)) ? 1 : 0 })
  }
  for (let i = 0; i < buf.length; i++) view[i] = BRIGHT[i] ? 0 : tone(buf[i])
  const black = !!shot.wipe && curtain(shot.wipe.u).top === null && curtain(shot.wipe.u).bottom === null
  const readTone = sharp ? 'active' : 'faint', clock = rm ? 0 : ctx.t
  return [
    layer(T.text(`${distanceOf(shot.ring)} M`, 143, 0, { align: 'right' }), 'mid'),
    latticeLayer((u, v) => view[at(u, v)], 'value'),
    sitesLayer(collarSites, ringView, 3.4, 'value'),
    sitesLayer(outlineSites, outlineOn, 1.1, 'mid'),
    ...(black ? [] : [latticeLayer((u, v) => BRIGHT[at(u, v)], 'mid')]),
    ...(sharp ? [layer(T.dots([[CX, CY]], 2.2), 'active')] : []),
    // the exposure readout: one LED line under the window, lit only while the halves line up; the frame counter
    layer(T.text(`${sc.shutter} ${sc.stop}`, 3, READ), readTone),
    layer(T.text(`${pad2(shot.frame)}/36`, 140, READ, { align: 'right' }), 'idle'),
    // the focus ring's focus: round the collar, and under the distance it sets, in the clear row above the window
    ...(ui(ctx, 'ring').focus ? [marching(circle(CX, CY, COLLAR + 3), clock, 0), marching(UNDER, clock, 0)] : []),
    // the shutter's focus ring frames the exposure readout, clear of the window's dots
    ...(ui(ctx, 'shutter').focus ? [marching(rr(1, READ - 2.5, 142, 12, 4), clock, 0)] : []),
  ]
}

export const opticsControls: Control[] = [
  { key: 'ring', kind: 'slider', min: 0, max: 1, step: .02, box: BOX, label: 'Focus ring: the arrow keys rack focus near and far', valueText: v => `${distanceOf(v)} metres` },
  { key: 'shutter', kind: 'button', gesture: 'surface', box: BOX, label: 'Viewfinder: drag sideways to focus, tap or press Space to fire the shutter' },
]

export const opticsViewfinder: WidgetPreset = {
  id: 'optics-finder', name: 'Viewfinder', label: 'VIEWFINDER', group: 'photo', chrome: 'dots', grid: TILE, inset: 'dark', animated: true,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0 },
  defaults: { ring: scenes[0].sharp, shutter: 0 },
  controls: opticsControls,
  playing: opticsPlaying,
  prepare: prepareOptics,
  credit: [
    { by: ['Dave Fischer'], title: 'A split-image screen and prism ring, out of focus, seen through an SLR viewfinder (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Focus-screen-1.jpg', note: 'mechanics: the split circle and its microprism collar' },
  ],
  layers: opticsLayers,
}
export const opticsBoard: WidgetPreset[] = [opticsViewfinder, ...darkroomCards]
/** The visitor's state, for the checks. */
export const opticsState = () => ({ own: S.own, drag: S.drag, scene: S.scene, frame: S.frame, fire: S.fire, wait: S.wait })
