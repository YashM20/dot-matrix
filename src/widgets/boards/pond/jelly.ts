/**
 * 02 JELLY (docs/living-matter/L-pond.md §L2 `pond-jelly`): three moon jellies pulse, coast and sink, trailing
 * rope tentacles through a curl-noise current; their pulses drift into loose sync (Kuramoto). The gonads' red
 * horseshoes are the accent. Tap and they all pulse at once; move the pointer (or drag once engaged) to push the water.
 */
import { createJelly, createTileRaster, drawJelly, tileLayers, type Jelly, type TileGrid } from '../../../engine/life'
import { worldAt } from '../../../engine/physics/world'
import { pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, surfaceFocus, tile, touch } from './shared'
import { warmSim } from '../../warm'

export const JELLY_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
let scene: Jelly | undefined, rasterCache: ReturnType<typeof createTileRaster> | undefined
export const getJelly = (): Jelly => (scene ??= createJelly({
  seed: 480, tiles: JELLY_TILES,
  bells: [{ r: 17, period: 1.8, x: 44, y: 60 }, { r: 14, period: 2.1, x: 106, y: 44 }, { r: 11, period: 2.4, x: 90, y: 108 }],
  lead: 6, period: 40, seam: 3,
}))
const getRaster = () => (rasterCache ??= createTileRaster({ cols: 144, rows: 144 }, JELLY_TILES))

export const pondJelly: WidgetPreset = {
  id: 'pond-jelly', name: 'Pond Jelly', label: 'JELLY', numbered: true, ...tile, fps: 20, controls: touch('jelly', 'Make them pulse'),
  credit: { by: ['Yoshiki Kuramoto'], title: 'Kuramoto model', source: 'https://en.wikipedia.org/wiki/Kuramoto_model', note: 'how the pulses drift into step' },
  prepare: () => warmSim(getJelly().world.sim, 45),
  layers: ctx => {
    mainThread()
    const j = getJelly(), r = getRaster()
    const s = worldAt(j.world, ctx.t, frameOf(ctx, 'jelly'), pureDraw(ctx), !ctx.reducedMotion)
    drawJelly(j, s, ctx.t, r)
    return [caption('AURELIA'), ...surfaceFocus(ctx, 'jelly'), ...tileLayers(r)]
  },
}
