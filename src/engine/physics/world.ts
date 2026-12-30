/**
 * Physics worlds: a fixed-dt simulation that is a pure function of t until someone touches it.
 *
 * A world has two runs over the same flat `Float32Array` state (everything persistent lives in it; solvers
 * keep only scratch outside, so a replay from a checkpoint is exact):
 * - **pristine**: no input, a `SimField` (`src/engine/sim`) with checkpoints and a `lead` / `period` loop, so
 *   goldens, films and t = 3600 s cost and look the same. An optional `seam` pulls the last seconds of the loop
 *   onto the loop start, so the wrap is invisible even for chaotic states (fluids, cloth).
 * - **live**: the first frame with input (a pointer that moves or is down, tilted gravity, a kick) copies the
 *   pristine state and steps it forward with the input, at the same fixed dt. A slow frame never takes a bigger
 *   step: at most `maxLiveSteps` per frame, the rest of the time is dropped. Autopilot schedules keep reading
 *   the loop-folded step, so a live world keeps its rhythm. After `idle` seconds without input (and without the
 *   optional `busy` hook saying the live state is mid-action) it `heal`s: each step blends onto the pristine state
 *   at the same step (`healBlend`, else `blend`), and once there the world is pristine again.
 *   A non-finite time, or a touch at a time before the live run (remount, scrub), drops back to pristine at once. A
 *   read before the live run with no input (a still, a description at t 0) shows the pristine run and keeps the live state.
 * - **resume** (a card's own clock, `worldAt(…, resume)`, #794): board time runs on while a card is away (scrolled off,
 *   or the visitor on another page). A pristine run that came back would replay the whole gap in one frame (hundreds of
 *   ms). Instead, when a live frame lands more than `RESUME_GAP` from the last one it showed (or before it), the world
 *   goes on one step from where it was: its time runs `skew` seconds behind the board's. Nobody saw the gap, so there
 *   is nothing to jump. A heal that ends behind the board's time (frames too slow) rejoins the pristine run where it is.
 *   A touch leaves the pristine run where it started, and the heal blends onto that run at the live step: its first
 *   step replayed the whole touch in one frame (1265 steps after 10 s on plankton). On the card's clock a heal starts
 *   when it always did, but if the pristine run is more than `RESUME_GAP` of steps behind the live step, the live step
 *   goes back to where the run can get in that time (`reach`), and the heal's end picks the clock up there (`rejoin`).
 *   The live state does not move; only the step its schedules read and the heal aims at.
 *   Draw-only calls (X-ray, a description, an export) and calls without `resume` (reduced motion, Node checks) read
 *   board time as it is, so a pure frame does not depend on where the card has been.
 *   The first live frame on the card's clock starts where the pristine run already stands when board time is more than
 *   `RESUME_GAP` of steps past it (#936): a warm-up that stopped at the loop start left it there. Nobody has seen the
 *   card yet, so starting there jumps nothing, and that frame replays no steps; it read up to 4 s of steps in one task
 *   (murmur's 60 steps at 2 s took 35 ms at 1x, 140 at 4x). A warm-up that chased the clock is already there, so that
 *   first frame shows what a cold draw at board time shows.
 *
 * Input is handed over per frame in the world's own units (the card maps card cells to world units); the runner
 * interpolates each pointer across the steps of a frame and derives its velocity from the motion, so strokes
 * are smooth at 12 fps and a still mouse has zero velocity. Framework-free; no allocation per step.
 *
 * GPU note: a world only sees `step(state, n, input)`. A GPU backend can keep the state in buffers and read it
 * back for checkpoints; the runner's contract (fixed dt, folded n, blend) does not change.
 */
import { createSim, simAtStep, simCost, simLoop, simStep, simView, type Sim } from '../sim'

/** A pointer as the step sees it: position and velocity in world units (per second). */
export interface StepPointer {
  id: number
  x: number; y: number
  vx: number; vy: number
  down: boolean
  /** Went down on this step / came up on this step. */
  pressed: boolean; released: boolean
}
export interface StepInput {
  pointers: StepPointer[]
  /** Gravity direction × strength in g (default [0, 1] = down, 1 g). */
  gx: number; gy: number
  /** A one-shot impulse (keyboard / button), true on the first step after it was triggered. */
  kick: boolean
  /** Live steps since the world was touched (0 on the first live step; -1 in the pristine run). */
  live: number
  /** Seconds since the last frame with input (Infinity in the pristine run): autopilots wait while a hand is busy. */
  quiet: number
  /** This frame's pokes (`FrameInput.pokes`) on its first step, else undefined (always undefined in the pristine run). */
  pokes?: readonly number[]
}
/** One frame of input, in world units. Pointers that are absent are treated as gone. */
export interface FrameInput {
  pointers?: { id: number; x: number; y: number; down: boolean }[]
  gx?: number; gy?: number
  kick?: boolean
  /**
   * Live-only impulses with no pointer behind them (the camera's optical flow, a mic onset), packed `POKE` floats each:
   * x, y, vx, vy (world units, per second) and a strength 0..1. What a poke does is up to the world's step.
   */
  pokes?: readonly number[]
}
/** Floats per poke in `FrameInput.pokes`: x, y, vx, vy, strength. */
export const POKE = 5

export interface WorldSpec {
  /** Floats of state. */
  size: number
  /** Fixed step, seconds. */
  dt: number
  /** Fill the seeded initial state (a zeroed array is passed in). */
  init: (state: Float32Array) => void
  /**
   * Advance one step in place. `n` is the loop-folded step index (schedules read it); `input` is the
   * pristine default (no pointers, default gravity) in the pristine run.
   */
  step: (state: Float32Array, n: number, input: StepInput) => void
  /** Blend `a` toward `b` by `k` in place (default: lerp every float). Keep discrete parts (indices, modes) out of it. */
  blend?: (a: Float32Array, b: Float32Array, k: number) => void
  lead?: number
  period?: number
  every?: number
  maxSteps?: number
  maxCheckpoints?: number
  /** Seconds at the end of the loop pulled onto the loop start (default 0: a hard wrap). */
  seam?: number
  /** Default gravity in the pristine run (default [0, 1]). */
  gravity?: [number, number]
  /** Seconds without input before a live world heals back (default 3; Infinity = stays live). */
  idle?: number
  /** Seconds the heal takes (default 1.5). */
  heal?: number
  /**
   * A heal now would cut something short (the pond: food in the water, a fish eating) or run into a stretch of the
   * pristine run it can't follow (the pond: the loop's seam). `n` is the live state's loop-folded step. While this is
   * true the heal does not start, and `idle` counts from the last busy step as from the last input. Optional.
   */
  busy?: (state: Float32Array, n: number) => boolean
  /** Blend used by the heal (default `blend`): k = 1/(heal steps left), so the last step lands on the pristine state. */
  healBlend?: (a: Float32Array, b: Float32Array, k: number) => void
  /** Most steps one live frame takes (default 8). */
  maxLiveSteps?: number
}

export type WorldMode = 'pristine' | 'live' | 'heal'
export interface World {
  readonly spec: WorldSpec
  readonly sim: Sim
  mode: WorldMode
  /** The live state (valid while mode ≠ pristine). */
  live: Float32Array
  /** Loop-folded step of the live state, and the board time it stands for. */
  liveN: number; liveT: number
  /** Board time of the last frame with input, and of the last frame the live state was `busy`. */
  lastInput: number
  lastBusy: number
  /** Heal steps still to go. */
  healLeft: number
  /** Live steps since touched (cost accounting, `StepInput.live`). */
  liveSteps: number
  /** Total live steps dropped because frames were too slow (never a bigger dt). */
  dropped: number
  /** Times the world fell back to pristine because a value went non-finite. */
  resets: number
  /** Last frame's pointers (for interpolation and edges) and kick state. */
  prev: Map<number, { x: number; y: number; down: boolean }>
  prevKick: boolean
  /** Pokes that came on a frame with no step (the touching frame, a repeat of the same t): handed to the next step. */
  held: number[]
  /** Reused per-step pointer records. */
  pool: StepPointer[]
  input: StepInput
  /** Board time minus world time, for calls on the card's clock (`resume`); 0 until a gap. */
  skew: number
  /** World time of the last `resume` live frame (NaN before the first). */
  lastT: number
  /** The skew the last `worldAt` call used (`worldStep` reads it). */
  shift: number
}

/** Seconds between two live frames past which a `resume` frame goes on from where it was instead of catching up. */
export const RESUME_GAP = .25

const lerpAll = (a: Float32Array, b: Float32Array, k: number) => { for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * k }
const finite = (s: Float32Array) => { for (let i = 0; i < s.length; i++) if (s[i] - s[i] !== 0) return false; return true }

export function createWorld(spec: WorldSpec): World {
  const blend = spec.blend ?? lerpAll, [gx, gy] = spec.gravity ?? [0, 1]
  const pristineInput: StepInput = { pointers: [], gx, gy, kick: false, live: -1, quiet: Infinity }
  let sim: Sim
  const seamSteps = Math.max(0, Math.round((spec.seam ?? 0) / spec.dt))
  sim = createSim({
    w: spec.size, h: 1, dt: spec.dt, every: spec.every ?? 30, lead: spec.lead, period: spec.period,
    maxSteps: spec.maxSteps ?? 2400, maxCheckpoints: spec.maxCheckpoints ?? 48,
    init: g => spec.init(g),
    step: (src, dst, _w, _h, n) => {
      dst.set(src)
      spec.step(dst, n, pristineInput)
      if (!seamSteps) return
      // the loop's last `seam` steps close the remaining gap to the loop start linearly (1/(rem+1) per step)
      const [start, len] = simLoop(sim)
      if (len === Infinity) return
      const rem = start + len - (n + 1)
      if (rem < 1 || rem > seamSteps) return
      const s0 = sim.checkpoints.get(start)
      if (s0) blend(dst, s0, 1 / (rem + 1))
    },
  })
  return {
    spec, sim, mode: 'pristine', live: new Float32Array(spec.size), liveN: 0, liveT: 0, lastInput: -Infinity, lastBusy: -Infinity, healLeft: 0,
    liveSteps: 0, dropped: 0, resets: 0, prev: new Map(), prevKick: false, pool: [], held: [],
    input: { pointers: [], gx, gy, kick: false, live: 0, quiet: 0 }, skew: 0, lastT: NaN, shift: 0,
  }
}

/** Loop-folded step index (identity for an unlooped world). */
export function worldFold(w: World, n: number): number {
  const [start, len] = simLoop(w.sim)
  return len === Infinity || n < start ? n : start + (((n - start) % len) + len) % len
}

/** Back to the pristine run (drops the live state), on the clock the world keeps. */
function dropLive(w: World): void {
  w.mode = 'pristine'; w.healLeft = 0; w.liveSteps = 0; w.prev.clear(); w.prevKick = false; w.lastInput = -Infinity; w.lastBusy = -Infinity; w.held.length = 0
}
/** A fresh start: back to the pristine run at board time (drops the live state and the card's clock). */
export function worldReset(w: World): void {
  dropLive(w); w.skew = 0; w.lastT = NaN; w.shift = 0
}

/** Does this frame carry input that changes the world? (A still pointer that is not down does not.) */
function engaged(w: World, f: FrameInput | undefined): boolean {
  if (!f) return false
  const [gx, gy] = w.spec.gravity ?? [0, 1]
  if (f.gx !== undefined && Math.abs(f.gx - gx) > .02) return true
  if (f.gy !== undefined && Math.abs(f.gy - gy) > .02) return true
  if (f.kick && !w.prevKick) return true
  if (f.pokes?.length) return true
  for (const p of f.pointers ?? []) {
    if (p.down) return true
    const q = w.prev.get(p.id)
    if (q && (Math.abs(p.x - q.x) > 1e-3 || Math.abs(p.y - q.y) > 1e-3)) return true
  }
  return false
}
function remember(w: World, f: FrameInput | undefined) {
  w.prev.clear()
  for (const p of f?.pointers ?? []) w.prev.set(p.id, { x: p.x, y: p.y, down: p.down })
  w.prevKick = !!f?.kick
}

/**
 * The world as it stands at board time `t`, for a call that only draws (#565: a description, an export, X-ray): the
 * pristine run there, or the live state as it is. It steps nothing and keeps nothing, so the live run goes on as if
 * the call never came.
 */
export function worldPeek(w: World, t: number): Float32Array {
  return w.mode === 'pristine' || !Number.isFinite(t) || t - w.skew < w.liveT - .25 ? simView(w.sim, t) : w.live
}

/**
 * The world time a live frame on the card's clock would show at board time `t`, without moving anything: past a gap,
 * one step on from the last one shown; a first frame more than `RESUME_GAP` of steps short of it, where the run stands.
 */
export function worldTime(w: World, t: number): number {
  const tw = worldGoal(w, t)
  return w.mode === 'pristine' && Number.isNaN(w.lastT) && simCost(w.sim, simStep(w.sim, tw)) * w.spec.dt > RESUME_GAP ? standing(w) : tw
}
/**
 * The same with no first-frame rule: board time for a first frame. A warm-up that chases the clock reads it, to step the
 * run to where the card's next frame will be (#794); then that frame is in reach and shows what a cold draw there shows.
 */
export function worldGoal(w: World, t: number): number {
  // a gap a hair below 0 is rounding in t - skew (a skewed frame at the same board time), not a frame back (#936)
  const tw = t - w.skew, gap = tw - w.lastT
  return w.mode === 'pristine' && (gap > RESUME_GAP || gap < -1e-9) ? w.lastT + w.spec.dt : tw
}
/** The world time of the step the pristine run stands at, or of the loop start when it stands before it. */
function standing(w: World): number {
  const [start, len] = simLoop(w.sim), n = w.sim.head.n, at = n > start && n < start + len ? n : start
  return ((len === Infinity ? at : at - start) + .5) * w.spec.dt
}
/** The same for a live frame, which moves the clock there. */
function resumeAt(w: World, t: number): number {
  const tw = worldTime(w, t)
  if (tw !== t - w.skew) w.skew = t - tw
  return (w.lastT = tw)
}

/**
 * The world's state at board time `t` with this frame's input. The array is owned by the world: read it
 * this frame, do not keep it. With no input ever, this is `simView` of the pristine run (pure in t).
 * `peek`: the call only draws (`worldPeek`).
 * `resume`: a live frame on the card's own clock (see the header): past a gap it goes on from where the world was. Leave
 * it off for reduced motion, whose still is a fixed board time. A draw-only call reads board time either way.
 */
export function worldAt(w: World, t: number, frame?: FrameInput, peek = false, resume = false): Float32Array {
  w.shift = 0
  if (resume && !peek && Number.isFinite(t)) { const tw = resumeAt(w, t); w.shift = t - tw; t = tw }
  if (peek) return worldPeek(w, t)
  const touch = engaged(w, frame)
  if (w.mode === 'pristine') {
    if (!touch) { remember(w, frame); return simView(w.sim, t) }
    w.live.set(simAtStep(w.sim, simStep(w.sim, t)))
    w.liveN = simStep(w.sim, t); w.liveT = t; w.mode = 'live'; w.liveSteps = 0
    // the touching frame's pointers become the interpolation start, so the first step sees their motion
  }
  if (!Number.isFinite(t)) { dropLive(w); return simView(w.sim, t) }
  if (t < w.liveT - .25) {
    // a still read from before the live run (no input: the card's text described at t 0, a reduced-motion frame)
    // shows the pristine run there and leaves the live state alone; a touch back there starts over
    if (!touch) return simView(w.sim, t)
    dropLive(w); return simView(w.sim, t)
  }
  const { dt } = w.spec, maxLive = w.spec.maxLiveSteps ?? 8
  let steps = Math.floor((t - w.liveT) / dt + 1e-9)
  if (steps > maxLive) { w.dropped += steps - maxLive; w.liveT = t - maxLive * dt; steps = maxLive }
  if (touch) { w.lastInput = t; if (w.mode === 'heal') { w.mode = 'live'; w.healLeft = 0 } }
  if (steps > 0) {
    const input = w.input, ps = frame?.pointers ?? [], span = steps * dt
    input.gx = frame?.gx ?? (w.spec.gravity ?? [0, 1])[0]; input.gy = frame?.gy ?? (w.spec.gravity ?? [0, 1])[1]
    input.pointers.length = 0
    for (let k = 0; k < ps.length; k++) input.pointers.push(w.pool[k] ??= { id: 0, x: 0, y: 0, vx: 0, vy: 0, down: false, pressed: false, released: false })
    for (let s = 0; s < steps; s++) {
      const a = (s + 1) / steps
      for (let k = 0; k < ps.length; k++) {
        const p = ps[k], q = w.prev.get(p.id) ?? p, r = input.pointers[k]
        r.id = p.id; r.x = q.x + (p.x - q.x) * a; r.y = q.y + (p.y - q.y) * a
        r.vx = (p.x - q.x) / span; r.vy = (p.y - q.y) / span; r.down = p.down
        r.pressed = s === 0 && p.down && !(w.prev.get(p.id)?.down ?? false)
        r.released = s === 0 && !p.down && (w.prev.get(p.id)?.down ?? false)
      }
      input.kick = s === 0 && !!frame?.kick && !w.prevKick
      if (s === 0 && w.held.length) { if (frame?.pokes) for (const v of frame.pokes) w.held.push(v); input.pokes = w.held }
      else input.pokes = s === 0 && frame?.pokes?.length ? frame.pokes : undefined
      input.live = w.liveSteps++; input.quiet = Math.max(0, t - w.lastInput - (steps - 1 - s) * dt)
      w.spec.step(w.live, w.liveN, input)
      w.liveN = worldFold(w, w.liveN + 1)
      if (w.mode === 'heal') {
        const target = simAtStep(w.sim, w.liveN);
        (w.spec.healBlend ?? w.spec.blend ?? lerpAll)(w.live, target, 1 / Math.max(1, w.healLeft))
        if (--w.healLeft <= 0) { dropLive(w); return simView(w.sim, resume ? rejoin(w, t) : t) }
      }
    }
    w.liveT += steps * dt
    w.held.length = 0; input.pokes = undefined
    remember(w, frame)
  } else if (touch) {
    // same quantized t (a pointer event between ticks): keep the old pointer as the interpolation start
    for (const p of frame?.pointers ?? []) if (!w.prev.has(p.id)) w.prev.set(p.id, { x: p.x, y: p.y, down: false })
    if (frame?.pokes) for (const v of frame.pokes) w.held.push(v)
  }
  if (!finite(w.live)) { w.resets++; dropLive(w); return simView(w.sim, t) }
  if (w.mode === 'live') {
    if (w.spec.busy?.(w.live, w.liveN)) w.lastBusy = t
    if (t - Math.max(w.lastInput, w.lastBusy) > (w.spec.idle ?? 3)) {
      w.mode = 'heal'; w.healLeft = Math.max(1, Math.round((w.spec.heal ?? 1.5) / dt))
      if (resume) reach(w)
    }
  }
  return w.live
}

/**
 * A heal that starts on the card's clock: the pristine run stayed where the touch started (or the frames dropped time),
 * and the heal's first frame would step it all the way to the live step. When that is more than `RESUME_GAP` of steps
 * less one frame's own (`maxLiveSteps`), the live step goes back to the step the run gets to in that budget, so no heal
 * frame takes more than `RESUME_GAP` of steps. The heal's end rejoins the clock there.
 */
function reach(w: World): void {
  const room = Math.max(1, Math.ceil(RESUME_GAP / w.spec.dt) - (w.spec.maxLiveSteps ?? 8)), need = simCost(w.sim, w.liveN)
  if (need > room) w.liveN -= need - room
}

/**
 * A heal that ended on the card's clock: when frames were too slow the live run dropped time, so its step is behind
 * the one the world time `tw` reads. The pristine run picks up at the live run's step (no jump, no replay of the
 * dropped time); returns the world time to show.
 */
function rejoin(w: World, tw: number): number {
  const [, len] = simLoop(w.sim), d = simStep(w.sim, tw) - w.liveN, back = len === Infinity ? d : ((d % len) + len) % len
  if (back <= 1) return tw // the usual step's rounding, as without `resume`
  // the middle of the live step, `back` steps before the one tw reads (the same loop pass, so the skew stays that small)
  const at = (Math.floor(tw / w.sim.dt + 1e-9) - back + .5) * w.sim.dt
  w.skew += tw - at; w.shift = w.skew; w.lastT = at
  return at
}

/** The loop-folded step the last `worldAt(w, t)` showed (schedules drawn outside the state, e.g. a falling drop). */
export const worldStep = (w: World, t: number): number => (w.mode === 'pristine' ? simStep(w.sim, t - w.shift) : w.liveN)

/** Numeric id for a pointer; the camera hand (`'hand'`) gets a fixed id that touch/mouse ids never use. */
export const pointerNum = (id: number | 'hand'): number => (id === 'hand' ? -1 : id)

/** Pointer records from a frame context (released touches dropped), mapped into world units. */
export function framePointers(pointers: readonly { id: number | 'hand'; x: number; y: number; down: boolean; up?: boolean }[] | undefined, map: (x: number, y: number) => [number, number]): FrameInput['pointers'] {
  if (!pointers?.length) return undefined
  const out: NonNullable<FrameInput['pointers']> = []
  for (const p of pointers) { if (p.up) continue; const [x, y] = map(p.x, p.y); out.push({ id: pointerNum(p.id), x, y, down: p.down }) }
  return out
}
