/**
 * PHYSICS · 03 FLAG: a PBD banner hung from six rings, waving in a gusting wind, folds shaded by their normals; grab it.
 */
import { PBD } from '../creditSources'
import { clothInit, clothNearest, clothNormals, clothSize, clothStep, createCloth, createWorld, worldAt, type StepInput } from '../../engine/physics'
import { layer, pureDraw, type WidgetPreset } from '../types'
import { T, TILT, blendHead, clamp, frameOf, hint, mainThread, prepareWorld, siteLayers, tile, touch, type Pt, type Site } from './physics-kit'
import { flagPrint } from './physics-flag-print'

// ── 03 FLAG ─────────────────────────────────────────────────────────────────
// A 22×15 banner hung from six rings on a rail; the wind gusts toward the viewer with a travelling wave, so
// the sheet billows and folds, calm enough that the print bends without a letter going edge-on (#535).
const FC = 22, FR = 15, FSP = 108 / (FC - 1), FX0 = 72 - ((FC - 1) * FSP) / 2, FY0 = 26
const RINGS = new Set(Array.from({ length: 6 }, (_, r) => Math.round((r * (FC - 1)) / 5)))
export const cloth = createCloth({ cols: FC, rows: FR, spacing: FSP, origin: [FX0, FY0, 0], pin: (i, j) => j === 0 && RINGS.has(i), iterations: 6, g: 150, lift: 6, drag: .99, shear: .7, bend: .2 })
export const C_GRAB = clothSize(cloth), F_DT = 1 / 30, F_PERIOD = 10, PRINT = flagPrint('480', FC, FR)
let windT = 0
const W = (2 * Math.PI) / F_PERIOD
const wind = (_p: number, x: number, y: number, _z: number, out: Float32Array) => {
  out[0] = 7 * Math.sin(W * windT); out[1] = 0
  out[2] = 16 + 8 * Math.sin(2 * W * windT) + 15 * Math.sin(.11 * x - 4 * W * windT + .08 * y)
}
const grabTarget = { p: 0, x: 0, y: 0, z: 0 }
function flagStep(s: Float32Array, n: number, inp: StepInput) {
  windT = n * F_DT
  let grab = s[C_GRAB]
  const p0 = inp.pointers[0]
  if (!p0 || !p0.down) grab = -1
  else if (grab < 0) { const g = clothNearest(cloth, s, p0.x, p0.y, 12); if (g >= 0 && cloth.invMass[g] > 0) { grab = g; s[C_GRAB + 1] = s[cloth.Z + g] + 6 } }
  if (p0 && !p0.down) {
    // a moving hand blows the cloth away from the viewer under it
    const v = Math.hypot(p0.vx, p0.vy)
    for (let p = 0; p < cloth.n; p++) {
      const d = Math.hypot(s[cloth.X + p] - p0.x, s[cloth.Y + p] - p0.y)
      if (d < 14 && cloth.invMass[p]) s[cloth.PZ + p] += Math.min(2, v * .004) * (1 - d / 14)
    }
  }
  if (inp.kick) for (let p = 0; p < cloth.n; p++) if (cloth.invMass[p]) s[cloth.PZ + p] -= 2.5 * (s[cloth.Y + p] - FY0) / (FR * FSP)
  if (grab >= 0 && p0) { grabTarget.p = grab; grabTarget.x = p0.x; grabTarget.y = p0.y; grabTarget.z = s[C_GRAB + 1] }
  clothStep(cloth, s, F_DT, { gx: inp.gx, gy: inp.gy, wind, grab: grab >= 0 ? grabTarget : undefined })
  s[C_GRAB] = grab
}
export const flagWorld = createWorld({
  size: C_GRAB + 2, dt: F_DT, lead: 4, period: F_PERIOD, seam: 1, every: 15, maxSteps: 600, maxLiveSteps: 4,
  init: s => { clothInit(cloth, s); s[C_GRAB] = -1 }, step: flagStep, blend: blendHead(C_GRAB),
})
const LIGHT = (() => { const v = [-.75, -.35, .55], l = Math.hypot(...v); return v.map(x => x / l) })()
const FOCAL = 170
// the rings hang under a rail on a pole; rail and pole sit behind the cloth, none of their dots within CLEAR of the cloth's
const RAIL_Y = FY0 - 3, POLE_X = FX0 - 8, RAIL_X1 = FX0 + (FC - 1) * FSP + 8, CLEAR = 2.6, RAIL = { spacing: 2.4, size: 1 }
export const physicsFlag: WidgetPreset = {
  id: 'phys-flag', name: 'Physics Flag', label: 'FLAG', numbered: true, ...tile, controls: touch('flag', 'Grab the flag'), defaults: { ...TILT },
  prepare: prepareWorld(flagWorld),
  credit: PBD,
  layers: ctx => {
    mainThread()
    const s = worldAt(flagWorld, ctx.t, frameOf(ctx, 'flag'), pureDraw(ctx), !ctx.reducedMotion)
    clothNormals(cloth, s)
    const sites: Site[] = [], rings: Pt[] = [], behind: Pt[] = []
    for (let p = 0; p < cloth.n; p++) {
      // perspective can swing a corner past the card edge: keep the dot on the card
      const k = clamp(FOCAL / (FOCAL - s[cloth.Z + p]), .7, 1.5), x = clamp(72 + (s[cloth.X + p] - 72) * k, 1, 143), y = clamp(20 + (s[cloth.Y + p] - 20) * k, 1, 143)
      behind.push([x, y])
      if (!cloth.invMass[p]) { rings.push([x, y]); continue }
      const shade = Math.abs(cloth.nx[p] * LIGHT[0] + cloth.ny[p] * LIGHT[1] + cloth.nz[p] * LIGHT[2])
      // the print keeps its size on every fold and a fold away from the light only dims it a step, so a letter
      // bends with the cloth and never breaks; the cloth's dots stay well under it
      if (PRINT[p]) sites.push({ x, y, size: 4 * k * (.92 + .12 * shade), tone: shade > .25 ? 'value' : 'idle' })
      else sites.push({ x, y, size: 2 * k * (.65 + .45 * shade), tone: shade > .3 ? 'mid' : 'faint' })
    }
    return [
      layer(T.knockout(T.dotLine(POLE_X, RAIL_Y, RAIL_X1, RAIL_Y, RAIL), behind, CLEAR), 'faint'),
      layer(T.knockout(T.dotLine(POLE_X, RAIL_Y + RAIL.spacing, POLE_X, 142, RAIL), behind, CLEAR), 'faint'),
      ...siteLayers(sites),
      layer(T.dots(rings, 2.6), 'idle'),
      ...hint(flagWorld, s, 'GRAB'),
    ]
  },
}
