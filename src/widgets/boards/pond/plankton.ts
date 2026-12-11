/**
 * 08 PLANKTON (docs/living-matter/X-advanced.md #4): Particle Lenia (Mordvintsev, Niklasson and Randazzo, 2022) in
 * a dish. Every dot is one particle sliding down an energy built from its neighbours; loose clumps pull themselves
 * into creatures that drift and glide, a stir near the loop's end shears them into arcs, and they gather again.
 * The faint dots under them are the Lenia density U, the body the particles make together. Each creature's nucleus
 * (the particle nearest its centre) is the accent. Tap to burst a creature and watch it re-form; drag to push the water.
 */
import { createPlankton, planktonUnits, type Plankton } from '../../../engine/life/plankton'
import { createDensityRaster, densityAt, planktonCreatures, planktonDensity } from '../../../engine/life/planktonView'
import { worldAt } from '../../../engine/physics/world'
import type { Field, Layer } from '../../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, T, surfaceFocus, tile, touch } from './shared'

export const PLANKTON_DISH = { x: 72, y: 78, r: 62 }
export const plankton: Plankton = createPlankton({
  seed: 480, dish: PLANKTON_DISH,
  clumps: [{ n: 130, x: 50, y: 56, r: 12 }, { n: 100, x: 102, y: 72, r: 11 }, { n: 80, x: 62, y: 110, r: 10 }],
  period: 48, seam: 3, stir: 7,
})
const raster = createDensityRaster(73, 73, 2)
/** The reduced-motion still: 6 s into the pristine run, the three creatures formed and gliding (t = 0 is loose clumps). */
export const PLANKTON_STILL_T = 6
const D2 = (PLANKTON_DISH.r - 1) ** 2
const BODY_DATA = new Float32Array(144 * 144)
const bodyField: Field = (u, v) => {
  const x = u * 143, y = v * 143, dx = x - PLANKTON_DISH.x, dy = y - PLANKTON_DISH.y
  if (dx * dx + dy * dy > D2) return 0
  const d = densityAt(raster, x, y) / .45
  return d < .18 ? 0 : Math.min(1, .25 + .55 * d)
}
const box: [number, number, number, number] = [8, 14, 136, 142]
bodyField.bounds = box
bodyField.cells = { cols: 144, rows: 144, data: BODY_DATA }

function fillBodyCells(): void {
  const [c0, r0, c1, r1] = box, rv = raster.v, rCols = raster.cols, rMax = rCols - 1, rRowsMax = raster.rows - 1
  const dx0 = PLANKTON_DISH.x, dy0 = PLANKTON_DISH.y
  for (let y = r0; y <= r1; y++) {
    const dy = y - dy0, dy2 = dy * dy, rowOff = y * 144
    const j = y >> 1, fw = (y & 1) * .5, rj = j * rCols, okY = j >= 0 && j < rRowsMax
    for (let x = c0; x <= c1; x++) {
      const dx = x - dx0
      if (!okY || dx * dx + dy2 > D2) { BODY_DATA[rowOff + x] = 0; continue }
      const i = x >> 1
      if (i < 0 || i >= rMax) { BODY_DATA[rowOff + x] = 0; continue }
      const fu = (x & 1) * .5, o = rj + i
      const den = ((rv[o] * (1 - fu) + rv[o + 1] * fu) * (1 - fw) + (rv[o + rCols] * (1 - fu) + rv[o + rCols + 1] * fu) * fw) / .45
      BODY_DATA[rowOff + x] = den < .18 ? 0 : (den * .55 + .25 < 1 ? .25 + .55 * den : 1)
    }
  }
}

export const pondPlankton: WidgetPreset = {
  id: 'pond-plankton', name: 'Pond Plankton', label: 'PLANKTON', numbered: true, ...tile, fps: 18, controls: touch('plankton', 'Burst a creature'),
  credit: { by: ['Alexander Mordvintsev', 'Eyvind Niklasson', 'Ettore Randazzo'], title: 'Particle Lenia and the energy-based formulation', source: 'https://google-research.github.io/self-organising-systems/particle-lenia/', note: 'technique' },
  layers: ctx => {
    mainThread()
    const s = worldAt(plankton.world, ctx.reducedMotion ? PLANKTON_STILL_T : ctx.t, frameOf(ctx, 'plankton', planktonUnits), pureDraw(ctx)), { n, X, Y } = plankton.layout
    planktonDensity(plankton, s, raster)
    const creatures = planktonCreatures(plankton, s), nuclei = new Set(creatures.map(c => c.nucleus))
    const dots: [number, number][] = [], loose: [number, number][] = [], red: [number, number][] = []
    box[0] = box[1] = 144; box[2] = box[3] = 0
    for (let i = 0; i < n; i++) {
      const x = s[X + i] * 2, y = s[Y + i] * 2
      if (x < box[0]) box[0] = x; if (x > box[2]) box[2] = x; if (y < box[1]) box[1] = y; if (y > box[3]) box[3] = y
      if (nuclei.has(i)) red.push([x, y])
      else (densityAt(raster, x, y) > .3 ? dots : loose).push([x, y])
    }
    // the body reaches the kernel's ring past the outermost particles
    box[0] = Math.max(8, Math.floor(box[0] - 12)); box[1] = Math.max(14, Math.floor(box[1] - 12)); box[2] = Math.min(136, Math.ceil(box[2] + 12)); box[3] = Math.min(142, Math.ceil(box[3] + 12))
    fillBodyCells()
    const out: Layer[] = [
      caption(creatures.length === 1 ? '1 CREATURE' : `${creatures.length} CREATURES`),
      ...surfaceFocus(ctx, 'plankton'),
      layer(T.dotRing(PLANKTON_DISH.x, PLANKTON_DISH.y, PLANKTON_DISH.r + 2, { spacing: 3.2, size: .8 }), 'faint'),
      layer(bodyField, 'faint'),
      layer(T.dots(loose, 1.2), 'idle'),
      layer(T.dots(dots, 1.3), 'value'),
    ]
    if (red.length) out.push(layer(T.dots(red, 1.8), 'active'))
    return out
  },
}
