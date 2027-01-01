/**
 * Board · GPU · BLACK HOLE (#932): a Schwarzschild black hole up close, its disc of hot gas seen 11° above the plane,
 * every dot a ray traced back past the hole (`./gpu-hole-scene.ts`). The hole sits low and right, partly out of frame:
 * a pure black shadow, a razor-thin red ring where light went round the back, the near disc crossing in front and the
 * far side bent up over the top. The gas is torn into threads and clouds with dust lanes across it; the side coming
 * toward you burns white. The one red is the ring and the gas falling in inside the last stable orbit.
 *
 * Nobody playing: a slow drift, a pure function of t that loops every `LOOP` s: the view turns once round the hole,
 * while the gas flows (its own loop divides it). Input: drag to tilt the disc from nearly edge-on to nearly face-on
 * (up and down) and turn the view (sideways); the arrow keys do the same. A tap (or Enter / Space) drops a clump of gas
 * where you tap: each radius in it orbits at its own rate, so it whips round over the top, spirals in and turns red.
 * One clump at a time. Let go and the view eases back to the drift. Reduced motion: a still; the arrows or a drag step
 * the view, a tap drops a clump and the next taps step it in.
 *
 * The visitor's view and clumps live on the main thread; while they last (`localState`) the frames are drawn there.
 * Otherwise the sampling worker draws the drift, and its copy never reads input. On WebGL2 the programs run per fine
 * dot on the GPU (four per card cell each way, growing to `FINE_MAX` so white is solid) and sample the gas texture the
 * renderer builds once; without it (and in goldens, exports, describe) the CPU runs them at the card pitch on its own
 * smaller table (`./gpu-hole-cpu.ts`), one near slice instead of three.
 */
import '../../engine/noise/ir'
import '../../engine/astro/blackholeIR'
import type { Control } from '../../engine/context'
import { R_ISCO, buildLens, lensReady, lensU } from '../../engine/astro/blackhole'
import { buildDisc, discReady } from '../../engine/astro/disc'
import { hasGLSL, irGLSL } from '../../engine/ir'
import type { Layer } from '../../engine/types'
import { marching, rr, ui } from '../dot-controls'
import { runWarm, type WarmRunner } from '../slices'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetCredit, type WidgetPreset } from '../types'
import { CR, EDGE_SRC, HOLE_SRC, SPAN, SPAN_Y, SR, UC, VC } from './gpu-hole-scene'
import { holeFields } from './gpu-hole-cpu'
import { FOOT, ORIGIN, ROWS, SUB_ROWS, fineDots, kilo, windowField } from './gpu-window'

const T = layoutFor(TILE)
/** Fine dots per card cell on the GPU, and their largest radius there (card px): they grow until they touch, so white is white. */
export const DENSITY = 4, FINE_MAX = 1.55
/** The drift's loop (s), its tilt (radians from face-on), and the tilt range a visitor can reach. */
export const LOOP = 120, I0 = 1.375, I_MIN = .26, I_MAX = 1.54
/** The drift's turn at t = 0 (radians): the hot side lower left, the whip's path over the top. */
const TURN0 = .42
/** Seconds the visitor's view holds after the last touch, then the ease back (time constant, s). */
const HOLD = 2.5, EASE = 2.2
/** A clump falls in after this many seconds. */
export const FALL = 7
/** The moment reduced motion holds, and its clump stages (age in s). */
export const STILL = 9, STAGES = [1.2, 3, 4.8, 6.3]

const TAU = Math.PI * 2
const wrap = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU)
const clampI = (i: number) => Math.min(I_MAX, Math.max(I_MIN, i))
/**
 * The drift at board time t: the view turns once round the hole a loop, at a steady tilt (the CPU keeps each cell's
 * tilt-only part while the tilt holds, so the drift costs it only the texture and the sky).
 */
export const driftAt = (t: number) => ({ incl: I0, turn: wrap(TURN0 + TAU * t / LOOP) })

interface Clump { t0: number; r0: number; p0: number }
interface Touch { t0: number; moved: number; lx: number; ly: number; key: string; acc: number }
/**
 * `user`: the visitor's view at their last input (board time `t`), or null. `clumps`: newest last. `vx`, `vy`: the
 * xy pad's last values (a change is a key press). `held`: the drop button's last state. Reduced motion: `stage` of the
 * newest clump.
 */
const fresh = () => ({
  lastT: -Infinity, user: null as null | { incl: number; turn: number; t: number }, clumps: [] as Clump[], vx: .5, vy: .5, held: false,
  stage: 0, touches: new Map<number | string, Touch>(), taps: new Set<string>(),
})
let S = fresh()
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetHole() { S = fresh() }

/** The view at board time t: the drift, plus the visitor's offset easing away after `HOLD` s. Changes nothing. */
export function viewAt(t: number, rm: boolean): { incl: number; turn: number } {
  const d = driftAt(rm ? STILL : t), u = S.user
  if (!u) return d
  if (rm) return { incl: u.incl, turn: u.turn }
  const d0 = driftAt(u.t), k = Math.exp(-Math.max(0, t - u.t - HOLD) / EASE)
  return { incl: clampI(d.incl + (u.incl - d0.incl) * k), turn: wrap(d.turn + wrap(u.turn - d0.turn) * k) }
}
const settled = (t: number) => !S.user || t - S.user.t > HOLD + 7 * EASE
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'

/** Screen cell (card col, row) → rs, as the scene maps it. */
const screenOf = (col: number, row: number): [number, number] => {
  const u = col / (TILE.cols - 1), v = (row - ORIGIN[1]) / (SUB_ROWS - 1), x0 = (u - UC) * SPAN, y0 = (VC - v) * SPAN_Y
  return [CR * x0 + SR * y0, CR * y0 - SR * x0]
}
/** The disc point (radius, material azimuth) under a screen cell for a view: the near image first, else a guess near it. */
export function discAt(col: number, row: number, view: { incl: number; turn: number }): { r: number; p: number } {
  const [x, y] = screenOf(col, row), b = Math.max(Math.hypot(x, y), 1e-4), ca = x / b, sa = y / b
  const ci = Math.cos(view.incl), si = Math.sin(view.incl), p0 = Math.atan2(ci, -sa * si)
  const at = (p: number, r: number) => ({ r, p: wrap(Math.atan2(ci * Math.sin(p) * sa - si * Math.cos(p), Math.sin(p) * ca) + view.turn) })
  for (const p of [p0, p0 + Math.PI]) { const r = 1 / Math.max(lensU(b, p), 1e-4); if (r > R_ISCO + 1.5 && r < 11) return at(p, r) }
  return at(p0, Math.min(9, Math.max(5, b)))
}

function drop(t: number, rm: boolean, col: number, row: number) {
  const c = discAt(col, row, viewAt(t, rm))
  S.clumps = [{ t0: rm ? STILL : t, r0: c.r, p0: c.p }] // one at a time: a new drop replaces the last
  S.stage = 0
}
/** Reduced motion: a tap with a clump on the disc steps it in; past the last stage the next tap drops a new one. */
function tapStill(col: number, row: number) {
  if (S.clumps.length && S.stage < STAGES.length - 1) S.stage++
  else drop(STILL, true, col, row)
}
function turnBy(t: number, rm: boolean, dTurn: number, dIncl: number) {
  const v = viewAt(t, rm)
  S.user = { incl: clampI(v.incl + dIncl), turn: wrap(v.turn + dTurn), t }
}

const BOX: [number, number, number, number] = [0, ORIGIN[1], TILE.cols, ROWS]
const inBox = (x: number, y: number) => x >= BOX[0] && x <= BOX[0] + BOX[2] && y >= BOX[1] && y <= BOX[1] + BOX[3]
/** Drag: a card width turns the view 1.2 times round; the window's height tips the disc through its whole range. */
const TURN_PER_CELL = 1.2 * TAU / TILE.cols, TILT_PER_CELL = (I_MAX - I_MIN) / ROWS
/** A key press turns the view 15° or tips it 6°; reduced motion steps a drag every 14 cells. */
const KEY_STEP = 1 / 24, TILT_KEY = .105, STEP_CELLS = 14

function input(ctx: WidgetContext, rm: boolean) {
  const t = ctx.t, d = ctx.data
  if (!rm) {
    // a t = 0 call while the clock runs is a probe (a new form's first frame); time going far back is a fresh clock
    if (t === 0 && S.lastT > .5) return
    if (t < S.lastT - 1.5) { const { vx, vy, held } = S; resetHole(); Object.assign(S, { vx, vy, held }) }
  }
  // the arrows: the xy pad's value moves a step (Left / Right turn, Up tips toward edge-on)
  const vx = d.vx ?? .5, vy = d.vy ?? .5, dx = vx - S.vx, dy = vy - S.vy
  if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) turnBy(t, rm, (dx / KEY_STEP) * TAU / 24, (dy / KEY_STEP) * TILT_KEY)
  S.vx = vx; S.vy = vy
  const seen = new Set<number | string>(), quick = (s: Touch) => s.moved <= 2 && t - s.t0 < .5
  const tap = (x: number, y: number) => (rm ? tapStill(x, y) : drop(t, rm, x, y))
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { t0: t, moved: 0, lx: p.x, ly: p.y, key: `${p.id}:${p.tDown}`, acc: 0 }))
      const mx = p.x - s.lx, my = p.y - s.ly
      s.moved += Math.hypot(mx, my)
      if (s.moved > 2 && (mx || my)) {
        if (!rm) turnBy(t, rm, mx * TURN_PER_CELL, -my * TILT_PER_CELL)
        else {
          // a still steps: every STEP_CELLS of drag is one key press along its main axis
          s.acc += Math.hypot(mx, my)
          while (s.acc >= STEP_CELLS) { s.acc -= STEP_CELLS; if (Math.abs(mx) >= Math.abs(my)) turnBy(t, rm, Math.sign(mx) * TAU / 24, 0); else turnBy(t, rm, 0, -Math.sign(my) * TILT_KEY) }
        }
      }
      s.lx = p.x; s.ly = p.y
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (quick(s)) tap(p.x, p.y); S.touches.delete(p.id); S.taps.add(key) }
    // a tap that went down and up between two frames, or before this thread drew its first frame
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && inBox(p.x, p.y)) { tap(p.x, p.y); S.taps.add(key) }
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (quick(s)) tap(s.lx, s.ly); S.touches.delete(id); S.taps.add(s.key) }
  if (S.taps.size > 32) S.taps.clear()
  // Enter / Space on the window drops a clump on the near side of the disc (a pointer press already tapped)
  const on = (d.drop ?? 0) >= .5, mine = ctx.focus === 'drop' || ctx.pressed === 'drop'
  if (on && !S.held && mine && !(ctx.pointers ?? []).some(p => p.down || t - p.tDown < .35)) tap(52, 88)
  S.held = on
  if (!rm) S.clumps = S.clumps.filter(c => t - c.t0 < FALL)
  S.lastT = t
}

/** The programs' data at board time t: the view and the newest clump (age < 0: none); `hi` 1 for the GPU's fine dots. */
export function dataAt(t: number, rm: boolean, hi = 1): Record<string, number> {
  const v = viewAt(t, rm), out: Record<string, number> = { hi, incl: v.incl, turn: v.turn, k1g: -1, k1r: 6, k1p: 0 }
  const c = S.clumps.filter(c => (rm ? true : t >= c.t0 && t - c.t0 < FALL)).at(-1)
  if (c) { out.k1g = rm ? STAGES[S.stage] : t - c.t0; out.k1r = c.r0; out.k1p = c.p0 }
  return out
}

const deg = (a: number) => `${Math.round(a * 180 / Math.PI)}°`
let foot: Layer | null = null
export function holeLayers(ctx: WidgetContext): Layer[] {
  const rm = !!ctx.reducedMotion
  if (!pureDraw(ctx) && !IN_WORKER) input(ctx, rm)
  const t = rm ? STILL : ctx.t, data = dataAt(ctx.t, rm), env = { t, data }, cpu = holeFields(t, { ...data, hi: 0 })
  const fine = windowField(HOLE_SRC, env, DENSITY, cpu.ink)
  fine.gpu!.sizeMax = FINE_MAX
  const ink: Layer = { field: fine, lattice: 1, origin: ORIGIN, tone: 'value' }
  const edge: Layer = { field: windowField(EDGE_SRC, env, DENSITY, cpu.edge), lattice: 1, origin: ORIGIN, tone: 'active' }
  if (!foot) foot = layer(T.text(`${kilo(2 * fineDots(ink))} DOTS  ${irGLSL(HOLE_SRC).nodes + irGLSL(EDGE_SRC).nodes} NODES`, 0, FOOT), 'idle')
  const clock = rm ? 0 : ctx.t
  return [
    ink, edge,
    layer(T.text(`TILT ${deg(Math.PI / 2 - data.incl)}`, 143, 0, { align: 'right' }), 'mid'),
    foot,
    ...(ui(ctx, 'vx').focus || ui(ctx, 'drop').focus ? [marching(rr(BOX[0] + 1, BOX[1], BOX[2] - 2, BOX[3], 8), clock, 0)] : []),
  ]
}

export const holeControls: Control[] = [
  { key: 'vx', keyY: 'vy', kind: 'xy', box: BOX, min: 0, max: 1, step: KEY_STEP, label: 'Black hole view: Left and Right turn it, Up and Down tip the disc', valueText: (_v, _d, k) => (k === 'vy' ? `tilt ${deg(Math.PI / 2 - viewAt(S.lastT, false).incl)}` : 'turning') },
  { key: 'drop', kind: 'button', gesture: 'surface', box: BOX, label: 'Black hole: drag to tilt and turn it, tap or press Enter to drop a clump of gas on the disc' },
]

export const HOLE_CREDIT: readonly WidgetCredit[] = [
  { by: ['Jean-Pierre Luminet'], title: 'Image of a spherical black hole with thin accretion disk (1979)', source: 'https://ui.adsabs.harvard.edu/abs/1979A%26A....75..228L', note: 'the first simulated photograph of a black hole; the ray method and the redshift of the disc follow it; the code is our own' },
  { by: ['Alex Vlachos'], title: 'Water Flow in Portal 2 (SIGGRAPH 2010)', source: 'https://advances.realtimerendering.com/s2010/', note: 'two copies of a flowing texture, half a period apart, cross-fade so the flow loops without a seam' },
  { by: ['F. Kenton Musgrave'], title: 'Texturing and Modeling: A Procedural Approach (1994), ridged multifractal', source: 'https://doi.org/10.1016/B978-0-12-228730-5.X5000-6', note: 'the gas\'s threads are ridged noise, each octave weighted by the one before; the noise itself is our own' },
]

/**
 * Before the first frame, in slices (`prepare`, #794): the two programs' GLSL one per slice, then the lens table and the
 * gas table the CPU draws with. Skipping it does all of that in the first frame.
 */
const SOURCES = [HOLE_SRC, EDGE_SRC]
export function prepareHole(): WarmRunner | undefined {
  const src = () => SOURCES.find(s => !hasGLSL(s))
  if (!src() && lensReady() && discReady()) return undefined
  return runWarm(() => { const s = src(); return s ? (irGLSL(s), true) : lensReady() ? !buildDisc(8) : (buildLens(24), true) })
}

export const gpuHole: WidgetPreset = {
  id: 'gpu-hole', name: 'Black hole', label: 'BLACK HOLE', group: 'photo', chrome: 'dots', grid: TILE, inset: 'dark', animated: true,
  // a rendered picture with its own tones (DESIGN.md: raster scenes skip quantization)
  style: { ...tileStyle, quantizeSteps: 0 }, credit: HOLE_CREDIT,
  defaults: { vx: .5, vy: .5, drop: 0 },
  controls: holeControls,
  prepare: prepareHole,
  localState: () => !settled(S.lastT) || S.clumps.length > 0 || S.touches.size > 0,
  layers: holeLayers,
}
/** Set the visitor's view as of board time t (the checks and the screenshots). */
export function setHoleView(incl: number, turn: number, t: number) { S.user = { incl: clampI(incl), turn: wrap(turn), t }; S.lastT = t }
/** The visitor's state, for the checks. */
export const holeState = () => ({ user: S.user && { ...S.user }, clumps: S.clumps.map(c => ({ ...c })), stage: S.stage, lastT: S.lastT })
