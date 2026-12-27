/**
 * WORKSHOP, the ferrofluid (#916): a dish of black magnetic liquid over a magnet. Below the critical field the surface
 * only swells; past it a crown of spikes stands up on a hexagonal lattice, tallest over the pole, leaning along the
 * field lines, and falls back with a slosh when the field lets go. The physics is `./workshop-ferro-model.ts`, the
 * look (a liquid mirror: the studio it reflects, in a matte dish) `./workshop-ferro-shade.ts`. The one red is the field
 * meter, only while the magnet is on.
 *
 * Nobody playing: an attract loop (`LOOP_S` s, a pure function of t): the magnet drifts under the dish while its field
 * rises through the swell into a crown, holds and lets go. Input: a hold switches the magnet on under the finger and a
 * drag moves it; letting go lets the spikes fall. The arrow keys move the magnet and a held Space switches it on. A tap
 * shorter than a frame still counts: it gives a short pulse where it landed. Five seconds after the last input the
 * card glides back into the loop. Reduced motion: a still of a full crown; input changes it in steps (on, off, moved).
 *
 * The magnet is card state on the main thread. While nobody has touched it the frames are the loop, which the sampling
 * worker draws (#794, as the sector light does): `localState` says when the visitor's magnet differs from it. The
 * worker's copy never reads input. A pure draw (describe, an export, X-ray) draws the magnet as it stands and changes
 * nothing.
 */
import type { Control } from '../../engine/context'
import { tonedLayer } from '../../engine/matter/surface'
import type { Layer } from '../../engine/types'
import { layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { cite, LIGHT_DEFAULTS, matLight, T, tile, type Pt } from './materials-shared'
import { FERRO, LOOP_S, STILL, forgetLiquidCells, heightField, liquidCells, liquidCellsMade, loopPose, type Pose } from './workshop-ferro-model'
import { dishReady, dishUnder, forgetShade, geo, geoReady, shadeFerro, shadeScratch, studioOf } from './workshop-ferro-shade'
import { warmSlices, type WarmRunner } from '../slices'

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** The dish as a hit box (card cells), and where a magnet may go (the liquid, a little in from its edge). */
const DISH: [number, number, number, number] = [FERRO.cx - FERRO.rim, FERRO.cy - FERRO.rim, 2 * FERRO.rim, 2 * FERRO.rim]
const REACH = FERRO.liquid - 6
/** Input beats (s): a tap's pulse, the field's rise and fall, idle before the hand-back, the glide back into the loop. */
export const FEEL = { pulse: .45, rise: .45, fall: .18, idle: 5, back: 1.5, glide: 10 }
const clampDish = (x: number, y: number): [number, number] => {
  const dx = x - FERRO.cx, dy = y - FERRO.cy, d = Math.hypot(dx, dy)
  return d <= REACH ? [x, y] : [FERRO.cx + (dx * REACH) / d, FERRO.cy + (dy * REACH) / d]
}
/** The pad's value (0 … 1 each, up is 1) to card cells over the dish. */
const padCells = (px: number, py: number): [number, number] => [FERRO.cx + (px - .5) * 2 * REACH, FERRO.cy - (py - .5) * 2 * REACH]
const smooth = (u: number) => { const x = u < 0 ? 0 : u > 1 ? 1 : u; return x * x * (3 - 2 * x) }

// ── state ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * `own`: the visitor has the magnet. `pos` / `goal`: where it is and where it is going (cells). `field`: its field
 * (0 … 1). `on`: switched on this frame. `pulse`: a quick tap keeps it on until then. `rel`: the last let-go (time,
 * field let go, where). `last`: the last input. `lastT`: the last clocked frame. `seen`: the pad's last values (starts
 * at the defaults, so a first tap on a frame drawn only here counts). `taps`: quick taps already counted.
 */
const REST = '0.5,0.5'
const fresh = () => ({ own: false, pos: [FERRO.cx, FERRO.cy] as Pt, goal: [FERRO.cx, FERRO.cy] as Pt, field: 0, on: false, pulse: -Infinity,
  rel: null as null | { t0: number; drop: number; x: number; y: number }, last: -Infinity, lastT: -Infinity, seen: REST, track: null as null | number | string, taps: new Set<string>() })
let S = fresh()
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetFerro() { S = fresh() }
const touched = () => S.own

/** Take the magnet over from the loop at board time t: its pose there becomes the visitor's. */
function takeOver(t: number, still: boolean) {
  const { pose } = still ? { pose: STILL } : loopPose(t)
  S.own = true; S.pos = [pose.mx, pose.my]; S.goal = [pose.mx, pose.my]; S.field = pose.field
  S.rel = pose.since >= 0 ? { t0: t - pose.since, drop: pose.drop, x: pose.sx, y: pose.sy } : null
}

function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t, d = ctx.data
  if (!still) {
    // a t = 0 call while the clock runs is a probe; time going back is a fresh clock or a scrub (start over) or a
    // stale frame (X-ray redraws a second old, changes nothing)
    if (t === 0 && S.lastT > .5) return
    if (t < S.lastT - .5) { if (t < 1 || t < S.lastT - 1.5) resetFerro(); else return }
  }
  const inDish = (x: number, y: number) => Math.hypot(x - FERRO.cx, y - FERRO.cy) <= FERRO.rim
  let held: Pt | null = null, tap: Pt | null = null, down = false
  for (const p of ctx.pointers ?? []) {
    if (p.down && !p.up) {
      down = true
      // a press a frame saw down is a hold, never a quick tap after it lifts
      if (inDish(p.x, p.y) || p.id === S.track) { held = clampDish(p.x, p.y); S.track = p.id; S.taps.add(`${p.id}:${p.tDown}`) }
      continue
    }
    // a tap over before any frame saw it down: a short pulse where it landed, once
    const key = `${p.id}:${p.tDown}`
    if (p.up && p.id !== S.track && !S.taps.has(key) && p.tUp - p.tDown < .45 && inDish(p.x, p.y) && (still || p.tUp >= t - 1)) { tap = clampDish(p.x, p.y); S.taps.add(key) }
  }
  if (!held) S.track = null
  if (S.taps.size > 32) S.taps.clear()
  // Space held on the magnet (a key, so no pointer is down: a pointer's press sets the same value)
  const key = (d.on ?? 0) >= .5 && !down && (ctx.pressed === 'on' || ctx.focus === 'on')
  // the arrow keys move the magnet by the pad's change (the pad never follows a drag, so its value is only a delta)
  const pad = `${d.mx ?? .5},${d.my ?? .5}`, moved = pad !== S.seen
  const acted = !!held || !!tap || key || moved
  if (acted && !S.own) takeOver(t, still)
  if (moved) {
    const [px, py] = S.seen.split(',').map(Number), a = padCells(px, py), b = padCells(d.mx ?? .5, d.my ?? .5)
    S.goal = clampDish(S.goal[0] + b[0] - a[0], S.goal[1] + b[1] - a[1])
  }
  S.seen = pad
  if (!S.own) { if (!still) S.lastT = t; return }
  if (tap) { S.pulse = t + FEEL.pulse; S.goal = tap; S.pos = tap }
  if (held) { S.goal = held; S.pos = held }
  const was = S.on
  S.on = !!held || key || (!still && t < S.pulse) || (still && !!tap)
  if (S.on || acted) S.last = t
  const dt = still ? Infinity : Math.max(0, Math.min(.1, t - S.lastT))
  const k = 1 - Math.exp(-FEEL.glide * dt)
  S.pos = [S.pos[0] + (S.goal[0] - S.pos[0]) * k, S.pos[1] + (S.goal[1] - S.pos[1]) * k]
  const target = S.on ? 1 : 0, tau = S.on ? FEEL.rise : FEEL.fall
  // let go: the crown falls and a slosh runs out from where it stood (reduced motion: straight to flat, no slosh)
  if (was && !S.on && !still) S.rel = { t0: t, drop: S.field, x: S.pos[0], y: S.pos[1] }
  S.field = still ? (S.on ? STILL.field : 0) : S.field + (target - S.field) * (1 - Math.exp(-dt / tau))
  if (still && !S.on) S.rel = null
  if (!still) S.lastT = t
  // glided all the way back: the loop has the card again (and the worker its frames); the pad keeps its last value
  if (!still && !S.on && t - S.last >= FEEL.idle + FEEL.back) { const seen = S.seen; S = fresh(); S.seen = seen; S.lastT = t }
}

/** The pose drawn at t: the loop's, the visitor's, or the visitor's gliding back into the loop. And whether the magnet is on. */
function poseAt(t: number, still: boolean): { pose: Pose; on: boolean } {
  const loop = still ? { pose: STILL, on: true } : loopPose(t)
  if (!S.own) return loop
  const rel = S.rel, since = rel && !still ? t - rel.t0 : -1
  const mine: Pose = { mx: S.pos[0], my: S.pos[1], field: S.field, since, drop: rel?.drop ?? 0, sx: rel?.x ?? S.pos[0], sy: rel?.y ?? S.pos[1] }
  const w = still || S.on ? 0 : smooth((t - S.last - FEEL.idle) / FEEL.back)
  if (w <= 0) return { pose: mine, on: S.on }
  const L = loop.pose, mix = (a: number, b: number) => a + (b - a) * w
  const pose: Pose = { mx: mix(mine.mx, L.mx), my: mix(mine.my, L.my), field: mix(mine.field, L.field), ...(L.since >= 0 ? { since: L.since, drop: L.drop * w, sx: L.sx, sy: L.sy } : { since: -1, drop: 0, sx: L.mx, sy: L.my }) }
  return { pose, on: loop.on && w > .5 }
}

// ── drawing ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The meter: ten steps of three dots under the dish, and the critical field's tick above its step. */
const STEPS = 10, STEP_X = 40, STEP_DX = 4, CRIT_STEP = Math.ceil(FERRO.crit * STEPS) - 1
const stepDots = (from: number, to: number): Pt[] => {
  const out: Pt[] = []
  for (let k = from; k < to; k++) for (const y of [136, 138, 140]) out.push([STEP_X + STEP_DX * k, y])
  return out
}
/** The state in a word: spikes past the critical field, the slosh settling, a swell, or flat. */
export function stateWord(pose: Pose, on: boolean): string {
  if (pose.field > FERRO.crit) return 'SPIKES'
  if (!on && pose.since >= 0 && pose.since < 2.5 && pose.drop > .05) return 'SETTLE'
  return pose.field > .04 ? 'SWELL' : 'FLAT'
}

/** Scratch for live frames, and one for pure draws (so a describe() between two frames never overwrites a frame's layers). */
interface Scratch { h: Float32Array | null; out: ReturnType<typeof shadeScratch> | null }
const scratch: { live: Scratch; pure: Scratch } = { live: { h: null, out: null }, pure: { h: null, out: null } }
/** The last drawn pose, for the checks. */
let drawn: { pose: Pose; on: boolean } = { pose: STILL, on: true }

export function ferroLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, pure = pureDraw(ctx)
  if (!pure && !IN_WORKER) input(ctx, still)
  const { pose, on } = poseAt(still ? 0 : ctx.t, still)
  drawn = { pose, on }
  const sc = pure ? scratch.pure : scratch.live
  const { h } = heightField(pose, sc.h ?? undefined)
  sc.h = h
  sc.out ??= shadeScratch()
  const out = shadeFerro(h, studioOf(matLight(ctx, { sky: true })), sc.out)
  const lit = Math.max(on ? 1 : 0, Math.min(STEPS, Math.round(pose.field * STEPS)))
  const layers: Layer[] = [cite('ROSENSWEIG'), tonedLayer(out.values, out.tones)]
  if (lit < STEPS) layers.push(layer(T.dots(stepDots(lit, STEPS), 1.1), 'faint'))
  if (lit > 0) layers.push(layer(T.dots(stepDots(0, lit), 1.3), on ? 'active' : 'idle'))
  layers.push(
    layer(T.dots([[STEP_X + STEP_DX * CRIT_STEP, 133]], 1.1), 'mid'),
    layer(T.text('FIELD', 6, 135), 'mid'),
    layer(T.text(stateWord(pose, on), 138, 135, { align: 'right' }), 'mid'),
  )
  return layers
}

/**
 * The warm-up before the first draw (`prepare`): the liquid's cells, the cells' geometry and the dish under the board
 * light, a slice each, so the first frame only draws. Skipping it draws the same frame.
 */
export function prepareFerro(data: Record<string, number>): WarmRunner | undefined {
  const studio = studioOf(matLight({ t: 0, data }, { sky: true }))
  if (liquidCellsMade() && geoReady() && dishReady(studio)) return undefined
  const steps = [liquidCells, geo, () => dishUnder(studio)]
  let i = 0
  return warmSlices(() => { steps[i++](); return i < steps.length })
}

export const ferroControls: Control[] = [
  { key: 'mx', keyY: 'my', kind: 'xy', box: DISH, step: .02, label: 'Magnet: move it under the dish with the arrow keys', valueText: (v, _d, k) => `${Math.round(v * 100)}% ${k === 'mx' ? 'across' : 'up'}` },
  { key: 'on', kind: 'button', gesture: 'surface', box: DISH, label: 'Magnet: hold to switch it on under your finger and drag to move it, or hold Space' },
]

export const matFerro: WidgetPreset = {
  ...tile, id: 'mat-ferro', name: 'Ferrofluid', fps: 24,
  credit: [
    { by: ['M. D. Cowley', 'R. E. Rosensweig'], title: 'The interfacial stability of a ferromagnetic fluid (1967)', source: 'https://doi.org/10.1017/S0022112067001697', note: 'the spikes past a critical field, on a hexagonal lattice' },
    { by: ['ChemGeeks'], title: 'Ferrofluid spikes, a magnet placed underneath the fluid (Wikimedia Commons, CC BY-SA 2.0)', source: 'https://commons.wikimedia.org/wiki/File:Ferrofluid_spikes_(magnet_placed_underneath_the_fluid).jpg', note: 'mood only' },
  ],
  defaults: { ...LIGHT_DEFAULTS, mx: .5, my: .5, on: 0 },
  controls: ferroControls,
  prepare: prepareFerro,
  localState: touched,
  layers: ferroLayers,
}

/** The board's internals, for the checks (`scripts/materials/ferro.ts`). */
export const ferroHooks = { FEEL, LOOP_S, resetFerro, forgetTables: () => { forgetLiquidCells(); forgetShade() }, stateWord, ferroState: () => ({ own: S.own, on: S.on, field: S.field, pos: [...S.pos] as Pt }), ferroDrawn: () => drawn }
if (typeof location !== 'undefined' && /[?&]probe=1(&|$)/.test(location.search)) {
  (globalThis as { __ferro?: unknown }).__ferro = { own: () => S.own, on: () => S.on, field: () => S.field }
}
