/**
 * PHYSICS · 02 INK: stable fluids; ink drops sink and bloom into vortex mushrooms, the pointer stirs (press = ink).
 */
import { STABLE_FLUIDS } from '../creditSources'
import { createFluid, createWorld, fluidSize, fluidSplat, fluidStep, worldAt, worldStep, type StepInput } from '../../engine/physics'
import type { Field, Tone } from '../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../types'
import { T, TILT, clamp, frameOf, mainThread, prepareWorld, siteLayers, tile, touch, type Map2, type Site } from './physics-kit'

// ── 02 INK ──────────────────────────────────────────────────────────────────
// A 48×38 tank on a 3-cell lattice. Each drop lands with downward speed and sinks (ink is heavier than
// water), so it rolls up into a vortex mushroom. Dots are density: size steps, faint → mid → value.
const FW = 48, FH = 38, FL = 3, FY = 30
export const fluid = createFluid({ w: FW, h: FH, iterations: 8, vorticity: 7, dissipation: .08, damping: .22, sink: 20 })
const I_DT = 1 / 24, I_PERIOD = 10, I_LEN = Math.round(I_PERIOD / I_DT), FALL = .45
const DROPS = [{ at: .4, x: .32 }, { at: 2.9, x: .66 }, { at: 5.4, x: .45 }, { at: 7.9, x: .74 }]
const toTank: Map2 = (x, y) => [(x + .5) / FL - .5, (y - FY + .5) / FL - .5]
function inkStep(s: Float32Array, n: number, inp: StepInput) {
  const cyc = n % I_LEN
  for (const d of DROPS) if (cyc === Math.round(d.at / I_DT)) fluidSplat(fluid, s, d.x * FW, 1.5, 2, 0, 30, 2.6, 2.6)
  if (inp.kick) fluidSplat(fluid, s, FW / 2, 1.5, 2.6, 0, 45, 2.6, 2.6)
  for (const p of inp.pointers) {
    if (p.y < -1.5 || p.y > FH || p.x < -1 || p.x > FW) continue
    fluidSplat(fluid, s, p.x, p.y, 2.2, clamp(p.vx, -60, 60) * .6, clamp(p.vy, -60, 60) * .6, p.down ? .3 : 0)
  }
  fluidStep(fluid, s, I_DT, inp.gx, inp.gy)
}
export const inkWorld = createWorld({ size: fluidSize(fluid), dt: I_DT, lead: 3, period: I_PERIOD, seam: 1.2, every: 12, maxSteps: 720, maxLiveSteps: 4, init: () => {}, step: inkStep })
const inkTone = (v: number): Tone => (v >= .86 ? 'value' : v >= .68 ? 'idle' : v >= .48 ? 'mid' : 'faint')
export const physicsInk: WidgetPreset = {
  id: 'phys-ink', name: 'Physics Ink', label: 'INK', numbered: true, ...tile, controls: touch('ink', 'Stir the ink'), defaults: { ...TILT },
  prepare: prepareWorld(inkWorld),
  credit: STABLE_FLUIDS,
  layers: ctx => {
    mainThread()
    const s = worldAt(inkWorld, ctx.t, frameOf(ctx, 'ink', toTank), pureDraw(ctx), !ctx.reducedMotion), tau = ((worldStep(inkWorld, ctx.t) % I_LEN) * I_DT), D = fluid.D
    const field: Field = (u, v) => {
      const d = s[D + Math.round(v * (FH - 1)) * FW + Math.round(u * (FW - 1))]
      return d < .035 ? 0 : Math.min(1, .2 + Math.sqrt(d) * .85)
    }
    const drops: Site[] = []
    for (const d of DROPS) {
      const k = (tau - d.at + FALL) / FALL
      if (k >= 0 && k < 1) drops.push({ x: (d.x * FW + .5) * FL - .5, y: 12 + (FY - 16) * k * k, size: 3, tone: 'value' })
    }
    return [
      { ...T.lattice(FL, 0, FY).at(field), toneOf: inkTone },
      layer(T.dotLine(1, FY - 3, 142, FY - 3, { spacing: 3, size: .9 }), 'faint'),
      ...siteLayers(drops),
    ]
  },
}
