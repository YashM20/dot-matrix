/**
 * Flow (`pond-flow`, #669): Flow-Lenia (flowLenia.ts) on a 64 × 64 torus as a physics world (physics/world.ts).
 * The state is the mass grid plus a press tracker; the step is one Flow-Lenia step, and a tap drops a blob of new
 * mass where it lands (a kick drops one in the middle). The pristine run starts from seeded noise patches, which
 * the `lead` lets settle into creatures before t = 0; the loop's `seam` lerps its last seconds onto its start,
 * and a lerp between two grids of equal mass keeps that mass, so the pristine run's mass never changes.
 * Deterministic: `dmath`, seeded streams, a fixed step; no allocation per step.
 */
import { createWorld, type StepInput, type World } from '../physics/world'
import { rngFor } from '../noise'
import { createFlowLenia, flowDrop, flowStep, type FlowLenia, type FlowLeniaParams } from './flowLenia'
import { pressAt, pressDiscrete, pressInit, pressStep, PRESS_TAP, seamBlend } from './loop'

/** Grid side (cells), world steps per second, and card cells per grid cell. */
export const FLOW_N = 64 as const, FLOW_RATE = 18, FLOW_K = 2
/** The grid's top-left card cell (the lattice origin): 128 × 128 card cells under the label row. */
export const FLOW_ORIGIN: [number, number] = [8, 14]
/** A dropped blob: radius (grid cells) and mass. */
export const DROP_R = 5, DROP_MASS = 40

export interface FlowSpec {
  seed: number
  params: FlowLeniaParams
  /** Seeded noise patches the run starts from: centre and side (grid cells). */
  patches: { x: number; y: number; side: number }[]
  /** Head start, loop and seam (seconds). */
  lead: number; period: number; seam: number
}
export interface FlowLayout { n: number; A: number; G: number; size: number }
export interface Flow { world: World; spec: FlowSpec; lenia: FlowLenia; layout: FlowLayout }

export function createFlow(spec: FlowSpec): Flow {
  const n = FLOW_N, A = 0, G = n * n, size = G + 4, dt = 1 / FLOW_RATE
  const lenia = createFlowLenia(n, spec.params)

  function init(s: Float32Array) {
    // one seeded stream over the patches in order; each patch ramps from thin on its left to full on its right,
    // a lopsided start so the creatures that form are lopsided too, and travel
    const rng = rngFor(spec.seed, 2)
    for (const p of spec.patches) {
      const h = p.side >> 1
      for (let y = 0; y < p.side; y++) for (let x = 0; x < p.side; x++) s[A + (((p.y + y - h) & (n - 1)) * n) + ((p.x + x - h) & (n - 1))] = rng() * (x + 1) / p.side
    }
    pressInit(s, G)
  }
  function step(s: Float32Array, _n: number, inp: StepInput) {
    const press = pressStep(s, G, inp.pointers[0], dt)
    if (press === PRESS_TAP || inp.kick) {
      const [x, y] = press === PRESS_TAP ? pressAt(s, G) : [n / 2, n / 2]
      flowDrop(s, A, n, x, y, DROP_R, DROP_MASS)
    }
    flowStep(lenia, s, A)
  }

  const len = Math.round(spec.period / dt), every = 72
  const world = createWorld({
    size, dt, lead: spec.lead, period: spec.period, seam: spec.seam, gravity: [0, 0],
    every, maxCheckpoints: 32, maxSteps: Math.round(spec.lead / dt) + len + every, idle: 4, heal: 2.5, maxLiveSteps: 3,
    init, step, blend: seamBlend({ size, discrete: pressDiscrete(G) }),
  })
  return { world, spec, lenia, layout: { n, A, G, size } }
}

/** Card cell of grid cell (i, j)'s dot: the lattice puts it at origin + K (i + ½). */
export const flowCard = (i: number, j: number): [number, number] => [FLOW_ORIGIN[0] + FLOW_K * (i + .5), FLOW_ORIGIN[1] + FLOW_K * (j + .5)]
/** Pointer map for a card: card cells → grid cells. */
export const flowUnits = (x: number, y: number): [number, number] => [(x - FLOW_ORIGIN[0]) / FLOW_K - .5, (y - FLOW_ORIGIN[1]) / FLOW_K - .5]

/** A creature: its cell count, mass and heaviest cell. */
export interface FlowCreature { cells: number; mass: number; peak: number }
let lab: Int32Array | undefined, stack: Int32Array | undefined
/**
 * The creatures of a state: 4-connected cells (on the torus) holding at least `min` mass, groups of `minCells` or
 * more, heaviest first (ties by peak index). Module scratch; no allocation beyond the list.
 */
export function flowCreatures(f: Flow, s: Float32Array, min = .15, minCells = 12): FlowCreature[] {
  const { n, A } = f.layout, N = n * n, m = n - 1
  if (!lab) { lab = new Int32Array(N); stack = new Int32Array(N) }
  const st = stack!, out: FlowCreature[] = []
  lab.fill(-1)
  for (let c0 = 0; c0 < N; c0++) {
    if (lab[c0] !== -1 || s[A + c0] < min) continue
    let top = 0, cells = 0, mass = 0, peak = c0
    st[top++] = c0; lab[c0] = c0
    while (top) {
      const c = st[--top], x = c & m, y = c >> 6, v = s[A + c]
      cells++; mass += v
      if (v > s[A + peak] || (v === s[A + peak] && c < peak)) peak = c
      for (let k = 0; k < 4; k++) {
        const q = k === 0 ? y * n + ((x + 1) & m) : k === 1 ? y * n + ((x + m) & m) : k === 2 ? ((y + 1) & m) * n + x : ((y + m) & m) * n + x
        if (lab[q] === -1 && s[A + q] >= min) { lab[q] = c0; st[top++] = q }
      }
    }
    if (cells >= minCells) out.push({ cells, mass, peak })
  }
  return out.sort((a, b) => b.mass - a.mass || a.peak - b.peak)
}
