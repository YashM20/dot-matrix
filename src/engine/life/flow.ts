/**
 * Flow (`pond-flow`, #669): a tank of Flow-Lenia creatures (flowLenia.ts) as a physics world (physics/world.ts). The
 * state is two 64 × 64 grids, all the mass and the part of it that is tagged red, then a press tracker. Everything
 * here moves mass: the Lenia flow, a slow current that carries the creatures round the tank so they meet, and the walk
 * home at the loop's end (flowHome.ts), so the loop's mass never changes. A tap adds a blob, and once input stops the
 * world heals back onto the loop, so the tank returns to the loop's mass a few seconds later.
 *
 * The loop: the run starts from lopsided discs, which the `lead` lets settle into creatures before t = 0. They drift,
 * and two pairs meet and fuse; a still rock in the middle keeps the pairs on either side of it, so they never fuse
 * into one body (#812). Over the last `seam` seconds the mass flows back to where it was at the start, which splits each
 * pair through a neck, and the final steps ease the last of the gap away. The world heals from a tap the same way.
 * Deterministic: `dmath`, seeded streams, a fixed step; no allocation per step.
 */
import { createWorld, type StepInput, type World } from '../physics/world'
import { dcos, dexp, dsin, rngFor } from '../noise'
import { createFlowHome, flowHomeStep } from './flowHome'
import { createFlowLenia, flowMass, flowStep, type FlowLenia, type FlowLeniaParams } from './flowLenia'
import { pressAt, pressInit, pressStep, PRESS_SLOTS, PRESS_TAP } from './loop'

/** Grid side (cells) and world steps per second. */
export const FLOW_N = 64, FLOW_RATE = 36
/** A dropped blob: radius (cells) and mass; the tank takes no more once it holds MASS_MAX. */
export const DROP_R = 5, DROP_MASS = 40, MASS_MAX = 1200
/** The walls rise over the outer part of the tank (from WALL_AT of its half side), WALL_K deep in affinity; so does the rock. */
const WALL_AT = .78, WALL_K = 1.6
/** A dragging pointer pushes the water within about STIR_R cells, at STIR_K of its speed. */
const STIR_R = 6, STIR_K = .6
/**
 * Homing: cells per unit of slope, the most a cell moves in a step, the first steps (it starts gently) and the last
 * (they ease the rest of the gap away). The heal homes over HEAL_BLUR cells at HEAL_MOST. The seam moves whole bodies
 * first (SEAM_BLUR, slower, so they arrive as the loop ends and never sit still), then for its second half sorts the
 * red matter from the rest over HEAL_BLUR at SEAM_SORT times the gain.
 */
const HOME_GAIN = 2, HOME_RAMP = 24, HOME_EASE = 14, HEAL_BLUR = 2.5, HEAL_MOST = .26, SEAM_BLUR = 4, SEAM_MOST = .15, SEAM_SORT = 8

export interface FlowPatch {
  /** Centre (cells), mass, and the way it faces (radians: the side that is thickest). */
  x: number; y: number; mass: number; face: number
  /** Tagged red. */
  red?: boolean
}
export interface FlowSpec {
  seed: number
  params: FlowLeniaParams
  patches: readonly FlowPatch[]
  /** The current's speed at the tank's edge, cells per step (clockwise). */
  current: number
  /** Head start, loop, seam (seconds). */
  lead: number; period: number; seam: number
  /** The rock's radius (cells): an affinity well as deep as the walls in the tank's middle. 0 or none: no rock. */
  rock?: number
}
export interface Flow { world: World; spec: FlowSpec; lenia: FlowLenia }

/** State slots: all the mass, the red part of it, the press tracker. */
export const FLOW_A = 0, FLOW_RED = FLOW_N * FLOW_N, FLOW_PRESS = 2 * FLOW_RED

/** Fill the solver's walls, rock and current: a tank with round corners, its water turning slowly clockwise. */
function tank(L: FlowLenia, speed: number, rock: number): void {
  const n = FLOW_N, c = (n - 1) / 2
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, u = (x - c) / c, v = (y - c) / c, q = Math.sqrt(Math.sqrt(u * u * u * u + v * v * v * v)), w = Math.max(0, (q - WALL_AT) / (1 - WALL_AT))
    L.bias[i] = -WALL_K * w * w
    if (rock > 0) { const d = Math.max(0, 1 - Math.sqrt((x - c) * (x - c) + (y - c) * (y - c)) / rock); L.bias[i] -= WALL_K * d * d }
    // the stream follows the walls (ψ = ½ r² + ¼ (u⁴ + v⁴)), so it runs along them, never into them
    L.cx[i] = -speed * (.5 * v + .5 * v * v * v); L.cy[i] = speed * (.5 * u + .5 * u * u * u)
  }
}

/** Add a round bump (1 − d²/r²)² of total mass `mass` at (x, y) to the grids at `offs`. */
export function flowDrop(s: Float32Array, offs: readonly number[], x: number, y: number, r: number, mass: number): void {
  const n = FLOW_N, m = n - 1, w = (i: number, j: number) => { const d = ((i - x) * (i - x) + (j - y) * (j - y)) / (r * r); return d < 1 ? (1 - d) * (1 - d) : 0 }
  const i0 = Math.ceil(x - r), i1 = Math.floor(x + r), j0 = Math.ceil(y - r), j1 = Math.floor(y + r)
  let sum = 0
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) sum += w(i, j)
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const v = (mass * w(i, j)) / sum; for (const o of offs) s[o + (j & m) * n + (i & m)] += v }
}

export function createFlow(spec: FlowSpec): Flow {
  const n = FLOW_N, N = n * n, size = FLOW_PRESS + PRESS_SLOTS, dt = 1 / FLOW_RATE
  const lenia = createFlowLenia(n, spec.params), near = createFlowHome(lenia, HEAL_BLUR), far = createFlowHome(lenia, SEAM_BLUR)
  tank(lenia, spec.current, spec.rock ?? 0)
  const stillX = lenia.cx.slice(), stillY = lenia.cy.slice()
  let stirred = false

  function init(s: Float32Array) {
    const rng = rngFor(spec.seed, 0x669), R = 7
    for (const p of spec.patches) {
      const c = dcos(p.face) / R, d = dsin(p.face) / R, at: number[] = [], w: number[] = []
      let sum = 0
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
        if (x * x + y * y > R * R) continue
        const v = (.6 + .4 * rng()) * (1 + .8 * (x * c + y * d))
        at.push((p.y + y) * n + p.x + x); w.push(v); sum += v
      }
      at.forEach((i, k) => { const v = (p.mass * w[k]) / sum; s[FLOW_A + i] += v; if (p.red) s[FLOW_RED + i] += v })
    }
    pressInit(s, FLOW_PRESS)
  }

  function step(s: Float32Array, _n: number, inp: StepInput) {
    const p = inp.pointers[0], press = pressStep(s, FLOW_PRESS, p, dt)
    if (press === PRESS_TAP || inp.kick) {
      const [x, y] = press === PRESS_TAP ? pressAt(s, FLOW_PRESS) : [n / 2, n / 2], mass = Math.min(DROP_MASS, MASS_MAX - flowMass(s, FLOW_A, n))
      if (mass > 0) flowDrop(s, [FLOW_A, FLOW_RED], x, y, DROP_R, mass)
    }
    if (stirred) { lenia.cx.set(stillX); lenia.cy.set(stillY); stirred = false }
    if (p && p.down && p.vx * p.vx + p.vy * p.vy > 1) {
      stirred = true
      for (let i = 0; i < N; i++) {
        const dx = (i & (n - 1)) - p.x, dy = ((i / n) | 0) - p.y, w = STIR_K * dt * dexp(-(dx * dx + dy * dy) / (STIR_R * STIR_R))
        lenia.cx[i] += w * p.vx; lenia.cy[i] += w * p.vy
      }
    }
    flowStep(lenia, s, FLOW_A, FLOW_RED)
  }

  // the world calls this with k = 1 / (steps left + 1): the seam toward the loop's start, a heal toward the pristine run.
  // Homing carries the untagged and the red mass each to its own target, so the state is split for it and summed after
  const split = new Float32Array(size), goal = new Float32Array(size)
  const homeward = (total: number, seam: boolean) => (a: Float32Array, b: Float32Array, k: number) => {
    const left = Math.round(1 / k) - 1, most = (seam ? SEAM_MOST : HEAL_MOST) * Math.min(1, (total - left) / HOME_RAMP), sort = seam && 2 * left <= total
    for (let i = 0; i < N; i++) {
      split[FLOW_A + i] = Math.max(0, a[FLOW_A + i] - a[FLOW_RED + i]); split[FLOW_RED + i] = a[FLOW_RED + i]
      goal[FLOW_A + i] = Math.max(0, b[FLOW_A + i] - b[FLOW_RED + i]); goal[FLOW_RED + i] = b[FLOW_RED + i]
    }
    flowHomeStep(seam && !sort ? far : near, split, goal, FLOW_A, FLOW_RED, sort ? SEAM_SORT * HOME_GAIN : HOME_GAIN, most)
    const e = left <= 1 ? 1 : left <= HOME_EASE ? 1 / left : 0
    for (let i = 0; i < N; i++) {
      const red = split[FLOW_RED + i], all = split[FLOW_A + i] + red
      a[FLOW_A + i] = e === 1 ? b[FLOW_A + i] : all + (b[FLOW_A + i] - all) * e
      a[FLOW_RED + i] = e === 1 ? b[FLOW_RED + i] : red + (b[FLOW_RED + i] - red) * e
    }
    if (left <= 1) for (let i = FLOW_PRESS; i < size; i++) a[i] = b[i]
  }

  const len = Math.round(spec.period / dt), every = 72, heal = 4
  const world = createWorld({
    size, dt, lead: spec.lead, period: spec.period, seam: spec.seam, gravity: [0, 0],
    every, maxCheckpoints: Math.ceil((spec.lead / dt + len) / every) + 2, maxSteps: Math.round(spec.lead / dt) + len + every, idle: 5, heal,
    maxLiveSteps: 4, init, step, blend: homeward(Math.round(spec.seam / dt), true), healBlend: homeward(Math.round(heal / dt), false),
  })
  return { world, spec, lenia }
}
