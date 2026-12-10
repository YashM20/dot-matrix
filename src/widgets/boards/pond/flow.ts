/**
 * 10 FLOW (#669): Flow-Lenia (Plantec et al., 2023) on the CPU, a 64 × 64 torus stepped 18 times a second
 * (engine/life/flowLenia.ts, flow.ts). Lenia's growth field moves the mass instead of making or removing it, so
 * the creatures keep their mass: they wobble, drift and push on each other, and none of them blows up or fades out.
 * Each grid cell is one dot on a 2-cell lattice, sized by the mass it holds (the sampler quantizes the size). Each
 * creature's heaviest cell is the accent. The caption is the total mass, which only a tap changes: a tap drops a
 * blob of 40 more where it lands, and the creatures take it in.
 */
import { createFlow, flowCreatures, flowUnits, FLOW_K, FLOW_N, FLOW_ORIGIN, type Flow } from '../../../engine/life/flow'
import { flowMass, type FlowLeniaParams } from '../../../engine/life/flowLenia'
import { worldAt } from '../../../engine/physics/world'
import type { Field, Layer } from '../../../engine/types'
import { pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, surfaceFocus, tile, touch } from './shared'

/**
 * The species: two ring kernels from a seeded search over the paper's ranges (rings at 0 to 1 of the reach, growth
 * centres .08 to .3), kept for what it does from three lopsided patches: they break into six small creatures of
 * about 25 mass each that drift, then three meet and fuse into one of about 80 and it splits apart again. The
 * 60 s loop runs from the six formed (step 144) to about when they have come apart again (step 1224).
 */
export const FLOW_PARAMS: FlowLeniaParams = {
  R: 8.8924, dt: .2, thetaA: 2, nA: 2, dd: 5, sigma: .65,
  kernels: [
    { r: .865, a: [.3615, .6473, .2087], b: [1, .3914, .111], w: [.07993, .02746, .06392], m: .26394, s: .029765, h: .9193 },
    { r: .8601, a: [.4587, .4526, .8729], b: [1, .4681, .0525], w: [.0787, .012236, .012171], m: .21903, s: .021558, h: .9559 },
  ],
}
export const flow: Flow = createFlow({
  seed: 30, params: FLOW_PARAMS,
  patches: [{ x: 16, y: 18, side: 14 }, { x: 44, y: 22, side: 14 }, { x: 28, y: 46, side: 14 }],
  lead: 8, period: 60, seam: 4,
})
/** The reduced-motion still (s): the creatures formed, apart. */
export const FLOW_STILL_T = 6

/** The lattice the grid sits on: 68 × 65 lattice cells from the origin, the grid in the first 64 × 64. */
const LC = Math.floor((144 - FLOW_ORIGIN[0]) / FLOW_K), LR = Math.floor((144 - FLOW_ORIGIN[1]) / FLOW_K)
let state: Float32Array = new Float32Array(FLOW_N * FLOW_N)
const peaks = new Set<number>()
const cellAt = (u: number, v: number) => { const i = Math.round(u * (LC - 1)), j = Math.round(v * (LR - 1)); return i < FLOW_N && j < FLOW_N ? j * FLOW_N + i : -1 }
/** Dot size from mass: nothing under .04, then √ so thin mass still shows, full at 2 (the critical mass θ_A). */
const sizeOf = (m: number) => (m < .04 ? 0 : Math.min(1, .2 + .8 * Math.sqrt(m / 2)))
/** Mass at or above this draws in the body's tone; below it, the thin film around the bodies. */
const BODY = .5
const massField = (keep: (m: number, c: number) => boolean): Field => {
  const f: Field = (u, v) => { const c = cellAt(u, v); if (c < 0) return 0; const m = state[c]; return keep(m, c) ? sizeOf(m) : 0 }
  f.bounds = [0, 0, FLOW_N - 1, FLOW_N - 1]
  return f
}
const onLattice = (field: Field, tone: Layer['tone']): Layer => ({ field, tone, lattice: FLOW_K, origin: FLOW_ORIGIN })
const thin = onLattice(massField(m => m < BODY), 'idle')
const body = onLattice(massField((m, c) => m >= BODY && !peaks.has(c)), 'value')
const core = onLattice(massField((_, c) => peaks.has(c)), 'active')

export const pondFlow: WidgetPreset = {
  id: 'pond-flow', name: 'Pond Flow', label: 'FLOW', numbered: true, ...tile, fps: 18, controls: touch('flow', 'Drop mass'),
  credit: { by: ['Erwan Plantec', 'Gautier Hamon', 'Mayalen Etcheverry', 'Pierre-Yves Oudeyer', 'Clément Moulin-Frier', 'Bert Wang-Chak Chan'], title: 'Flow-Lenia: towards open-ended evolution in cellular automata through mass conservation and parameter localization (2023)', source: 'https://arxiv.org/abs/2212.07906', note: 'technique' },
  layers: ctx => {
    mainThread()
    state = worldAt(flow.world, ctx.reducedMotion ? FLOW_STILL_T : ctx.t, frameOf(ctx, 'flow', flowUnits), pureDraw(ctx))
    peaks.clear()
    for (const c of flowCreatures(flow, state)) peaks.add(c.peak)
    return [
      caption(`MASS ${Math.round(flowMass(state, flow.layout.A, FLOW_N))}`),
      ...surfaceFocus(ctx, 'flow'),
      thin, body, core,
    ]
  },
}
