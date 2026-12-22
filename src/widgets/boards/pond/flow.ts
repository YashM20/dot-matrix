/**
 * 13 FLOW (#669, #812): Flow-Lenia (Plantec et al., 2023) in a tank (engine/life/flowLenia.ts, flow.ts). In Lenia a
 * growth field makes and removes matter; here it only moves it, so the creatures keep their mass when they meet. Each
 * grid cell is one dot on a lattice of 2.25 card cells, sized by the mass it holds (the sampler quantizes the size),
 * with a thin film of dots where a body encloses water. One creature's matter is the accent: when it fuses with another
 * you can see whose matter is where, and at the loop's end it gathers again. The caption is the total mass. A tap drops
 * a blob of 40 more, in red; a few seconds after the last input the tank heals back onto the loop and its mass. Drag to
 * push the water.
 */
import { createFlow, FLOW_A, FLOW_N, FLOW_RED, type Flow } from '../../../engine/life/flow'
import { flowMass, type FlowLeniaParams } from '../../../engine/life/flowLenia'
import { worldAt } from '../../../engine/physics/world'
import type { Field, Layer, Tone } from '../../../engine/types'
import { pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, surfaceFocus, tile, touch } from './shared'
import { warmSim } from '../../warm'

/**
 * The species: four ring kernels, found by a seeded search over the paper's ranges for a body that holds together and
 * swims, then pruned. It makes a cell with a wall and a nucleus; two that touch pull into one through a neck.
 */
export const FLOW_PARAMS: FlowLeniaParams = {
  R: 10.652, dt: .2, thetaA: 2, sigma: .65, reach: 4.35,
  kernels: [
    { r: .685, a: [.297, .268, .473], b: [.521, .266, .649], w: [.185, .32, .064], m: .23, s: .1074, h: .611 },
    { r: .507, a: [.26, .403, .021], b: [.318, .889, .163], w: [.03, .034, .277], m: .433, s: .0408, h: .2 },
    { r: .606, a: [.254, .521, .179], b: [1, .009, .948], w: [.181, .15, .209], m: .306, s: .1006, h: .749 },
    { r: .779, a: [.326, .026, .788], b: [.454, .352, .613], w: [.054, .277, .307], m: .356, s: .0881, h: .841 },
  ],
}
let scene: Flow | undefined
/**
 * Four creatures in two pairs, one on each side of the rock (#812). Each pair fuses, the white one at about 10 s and the
 * red one at about 18 s; the rock keeps the pairs apart, and one turn of the tank brings each pair back over its own
 * start, where the seam parts it. Every creature holds 80 or more, enough for a nucleus.
 */
export const getFlow = (): Flow => (scene ??= createFlow({
  seed: 1, params: FLOW_PARAMS, current: .1, lead: 6, period: 60, seam: 7, rock: 10,
  patches: [{ x: 16, y: 20, face: 0, mass: 100, red: true }, { x: 42, y: 16, face: 2, mass: 85 }, { x: 46, y: 44, face: 3.5, mass: 90 }, { x: 22, y: 48, face: 5, mass: 80 }],
}))
/** The reduced-motion still (s): the white pair fused, the red one fusing with its neighbour. */
export const FLOW_STILL_T = 19

/**
 * The tank on the card: K card cells per grid cell, its middle at (72, 78). The lattice starts at grid cell (I0, J0),
 * whose top-left corner is ORIGIN; the grid's outer rows lie behind the walls, where no creature goes.
 */
const K = 2.25, I0 = 1, J0 = 3, ORIGIN: [number, number] = [72 + K * (I0 - 32.5), 78 + K * (J0 - 32)]
const LC = Math.floor((144 - ORIGIN[0]) / K), LR = Math.floor((144 - ORIGIN[1]) / K)
/** Pointer map: card cells → grid cells. */
export const flowUnits = (x: number, y: number): [number, number] => [(x - ORIGIN[0]) / K + I0 - .5, (y - ORIGIN[1]) / K + J0 - .5]

const N = FLOW_N
let state: Float32Array = new Float32Array(FLOW_RED * 2)
const cellAt = (u: number, v: number) => (Math.round(v * (LR - 1)) + J0) * N + Math.round(u * (LC - 1)) + I0
/** Dots under THIN mass are left out; full size from FULL up. */
const THIN = .08, FULL = 1.5
/** The mass around each cell (two box blurs of radius 3): above FILM a cell is inside a body, so the water it encloses shows. */
const around = new Float32Array(N * N), pass = new Float32Array(N * N), FILM = .3
function blur(src: Float32Array, dst: Float32Array) {
  // along x into dst's columns: two calls of two passes blur both ways and put the rows back
  for (let y = 0; y < N; y++) {
    let sum = 0
    for (let x = -3; x <= 3; x++) sum += src[y * N + (x & (N - 1))]
    for (let x = 0; x < N; x++) { dst[x * N + y] = sum / 7; sum += src[y * N + ((x + 4) & (N - 1))] - src[y * N + ((x - 3) & (N - 1))] }
  }
}
const dot: Field = (u, v) => {
  const c = cellAt(u, v), m = state[FLOW_A + c]
  return m >= THIN ? Math.min(1, .2 + .8 * Math.sqrt(m / FULL)) : around[c] > FILM ? .4 : 0
}
/** White where a body is dense, grey where it thins out; the accent where most of the cell's matter is the red one's. */
const toneOf = (_: number, u: number, v: number): Tone => {
  const c = cellAt(u, v), m = state[FLOW_A + c]
  if (m < THIN) return 'mid'
  if (state[FLOW_RED + c] > .5 * m) return m > .35 ? 'active' : 'activeDim'
  return m > .7 ? 'value' : m > .35 ? 'idle' : 'mid'
}
const body: Layer = { field: dot, toneOf, lattice: K, origin: ORIGIN }

export const pondFlow: WidgetPreset = {
  id: 'pond-flow', name: 'Pond Flow', label: 'FLOW', numbered: true, ...tile, fps: 18, controls: touch('flow', 'Drop mass'),
  credit: { by: ['Erwan Plantec', 'Gautier Hamon', 'Mayalen Etcheverry', 'Pierre-Yves Oudeyer', 'Clément Moulin-Frier', 'Bert Wang-Chak Chan'], title: 'Flow-Lenia: towards open-ended evolution in cellular automata through mass conservation and parameter localization (2023)', source: 'https://arxiv.org/abs/2212.07906', note: 'technique' },
  prepare: (_data, rm) => warmSim(getFlow().world.sim, 8, rm ? FLOW_STILL_T : undefined),
  layers: ctx => {
    mainThread()
    state = worldAt(getFlow().world, ctx.reducedMotion ? FLOW_STILL_T : ctx.t, frameOf(ctx, 'flow', flowUnits), pureDraw(ctx), !ctx.reducedMotion)
    blur(state, pass); blur(pass, around); blur(around, pass); blur(pass, around)
    return [caption(`MASS ${Math.round(flowMass(state, FLOW_A, FLOW_N))}`), ...surfaceFocus(ctx, 'flow'), body]
  },
}
