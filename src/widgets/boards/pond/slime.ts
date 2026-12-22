/**
 * 03 SLIME (docs/living-matter/L-pond.md §L2 `pond-slime`): 1,200 physarum agents (Jones 2010) find the network
 * between five food dots. The trail shows through the tile grid as veins (line glyphs along the trail where it is
 * coherent) and density glyphs; the food dots are the accent. The loop (40 s) adds a sixth food at 14 s and takes it
 * away at 30 s, so the network re-routes and heals. Tap to add or remove food.
 */
import { createSlime, createTileRaster, drawSlime, slimeFoods, slimeSalt, tileLayers, type Slime, type TileGrid } from '../../../engine/life'
import { worldAt } from '../../../engine/physics/world'
import { layer, pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, mainThread, T, surfaceFocus, tile, touch } from './shared'
import { warmSim } from '../../warm'

export const SLIME_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
let scene: Slime | undefined, rasterCache: ReturnType<typeof createTileRaster> | undefined
export const getSlime = (): Slime => (scene ??= createSlime({
  seed: 480, tiles: SLIME_TILES,
  foods: [[24, 34], [118, 30], [70, 84], [26, 126], [116, 122]],
  extra: { x: 120, y: 76, on: 14, off: 30 },
  lead: 20, period: 40, seam: 3,
}))
const getRaster = () => (rasterCache ??= createTileRaster({ cols: 144, rows: 144 }, SLIME_TILES))

export const pondSlime: WidgetPreset = {
  id: 'pond-slime', name: 'Pond Slime', label: 'SLIME', numbered: true, ...tile, fps: 15, controls: touch('slime', 'Add or remove food'),
  credit: { by: ['Jeff Jones'], title: 'Characteristics of pattern formation and evolution in approximations of Physarum transport networks (2010)', source: 'https://doi.org/10.1162/artl.2010.16.2.16202', note: 'the agent model' },
  prepare: () => warmSim(getSlime().world.sim, 40),
  layers: ctx => {
    mainThread()
    const sl = getSlime(), r = getRaster()
    const s = worldAt(sl.world, ctx.t, frameOf(ctx, 'slime'), pureDraw(ctx), !ctx.reducedMotion)
    drawSlime(sl, s, r, slimeSalt(sl, s))
    const food = slimeFoods(sl, s).filter(f => f.on).map(f => [f.x, f.y] as [number, number])
    return [caption(`${food.length} FOOD`), ...surfaceFocus(ctx, 'slime'), ...tileLayers(r), layer(T.dots(food, 2.6), 'active')]
  },
}
