/**
 * 05 MURMUR (docs/living-matter/L-pond.md §L2 `pond-murmur`): 400 starlings, each watching its seven nearest
 * (topological boids, Ballerini et al. 2008), fold and turn as one flock, a dot per bird. A falcon (the accent) hunts
 * on a Lissajous path; birds near it flee and the alarm runs through the flock as a dark band (Procaccini et al.).
 * On a desktop the cursor is the falcon and a click is a swoop; on touch a tap swoops, a held drag steers it.
 */
import { createMurmur, createTileRaster, drawMurmur, tileLayers, type Murmur, type TileGrid } from '../../../engine/life'
import { worldAt } from '../../../engine/physics/world'
import { pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, surfaceFocus, tile, touch } from './shared'
import { warmSim } from '../../warm'

export const MURMUR_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
let scene: Murmur | undefined, rasterCache: ReturnType<typeof createTileRaster> | undefined
export const getMurmur = (): Murmur => (scene ??= createMurmur({ seed: 480, tiles: MURMUR_TILES, lead: 8, period: 40, seam: 3 }))
const getRaster = () => (rasterCache ??= createTileRaster({ cols: 144, rows: 144 }, MURMUR_TILES))

export const pondMurmur: WidgetPreset = {
  id: 'pond-murmur', name: 'Pond Murmur', label: 'MURMUR', numbered: true, ...tile, fps: 24, controls: touch('murmur', 'Swoop'),
  credit: [
    { by: ['Craig W. Reynolds'], title: 'Boids (1987)', source: 'https://www.red3d.com/cwr/boids/', note: 'the flock' },
    { by: ['Michele Ballerini', 'Andrea Cavagna', 'Irene Giardina'], title: 'Interaction ruling animal collective behavior depends on topological rather than metric distance (2008)', source: 'https://doi.org/10.1073/pnas.0711437105', note: 'seven nearest neighbours, from a team of twelve; the alarm wave after Procaccini and others (2011)' },
  ],
  prepare: () => warmSim(getMurmur().world.sim, 8),
  layers: ctx => {
    mainThread()
    const m = getMurmur(), r = getRaster()
    const s = worldAt(m.world, ctx.t, frameOf(ctx, 'murmur'), pureDraw(ctx), !ctx.reducedMotion)
    drawMurmur(m, s, r)
    return [caption('400 BIRDS'), ...surfaceFocus(ctx, 'murmur'), ...tileLayers(r)]
  },
}
/** Read-outs for the checks (scripts/life-pond-dots.ts): the raster the card drew last. */
export const murmurProbe = { get raster() { return getRaster() } }
