/**
 * 06 TERRARIUM (docs/living-matter/L-pond.md §L2 `pond-terrarium`): a floor seen from above. A creeper grows toward
 * the sun by space colonisation (Runions et al. 2007; its sunny side follows the hour), thick stems as lattice dots,
 * the newest growth in red (the accent); ninety ants lay home and food trails between their nest and the crumbs.
 * Tap to drop a crumb; hold to light a lamp the ants shy away from.
 */
import { antViews, createTerrarium, createTileRaster, creeperFor, crumbViews, drawTerrarium, nightness, terraLamp, tileLayers, type Terrarium, type TileGrid } from '../../../engine/life'
import { sunAt } from '../../../engine/light/material'
import { worldAt } from '../../../engine/physics/world'
import type { Layer } from '../../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, hourNow, mainThread, surfaceFocus, T, tile, timeOfDay, touch } from './shared'
import { runWarm, warmSim } from '../../warm'

export const TERRA_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
let scene: Terrarium | undefined, rasterCache: ReturnType<typeof createTileRaster> | undefined
export const getTerrarium = (): Terrarium => (scene ??= createTerrarium({
  seed: 480, tiles: TERRA_TILES, nest: [34, 116], root: [12, 20],
  crumbs: [[104, 112], [70, 58], [126, 46]],
  drops: [[14, 120, 82], [30, 64, 40], [44, 96, 128]],
  lead: 10, period: 60, seam: 3,
}))
const getRaster = () => (rasterCache ??= createTileRaster({ cols: 144, rows: 144 }, TERRA_TILES))
/** The sun's direction on the floor for an hour (x right, y down), from the light hub's sun path. */
export function sunOnFloor(hour: number): [number, number] {
  const d = sunAt(hour), l = Math.hypot(d[0], d[1]) || 1
  return [d[0] / l, d[1] / l]
}
/** The creeper of the current hour bucket (cached in grow.ts, two buckets kept). */
export const creeperNow = (hour: number) => creeperFor(getTerrarium(), Math.floor(hour), sunOnFloor(Math.floor(hour) + .5))

let warmedHour = -1
export const pondTerrarium: WidgetPreset = {
  id: 'pond-terrarium', name: 'Pond Terrarium', label: 'TERRARIUM', numbered: true, ...tile, fps: 12, controls: touch('terra', 'Drop a crumb'),
  credit: { by: ['Adam Runions', 'Brendan Lane', 'Przemyslaw Prusinkiewicz'], title: 'Modeling trees with a space colonization algorithm (2007)', source: 'https://algorithmicbotany.org/papers/colonization.egwnp2007.html', note: 'how the creeper grows' },
  prepare: () => {
    const simStep = warmSim(getTerrarium().world.sim, 30), hb = Math.floor(hourNow())
    let needCreeper = warmedHour !== hb
    if (!simStep && !needCreeper) return undefined
    let simDone = !simStep
    return runWarm(() => {
      if (!simDone) { simDone = !simStep!.step(); return !simDone || needCreeper }
      if (needCreeper) { creeperNow(hb); warmedHour = hb; needCreeper = false }
      return false
    })
  },
  layers: ctx => {
    mainThread()
    const tr = getTerrarium(), r = getRaster()
    const s = worldAt(tr.world, ctx.t, frameOf(ctx, 'terra'), pureDraw(ctx), !ctx.reducedMotion), hour = hourNow()
    warmedHour = Math.floor(hour)
    drawTerrarium(tr, s, creeperNow(hour), ctx.t, r, terraLamp(tr, s), nightness(hour))
    const ants = antViews(tr, s), crumbs = crumbViews(tr, s).filter(c => c.bites >= 1)
    const out: Layer[] = [caption(timeOfDay(hour)), ...surfaceFocus(ctx, 'terra'), ...tileLayers(r, { bigOnTile: true })]
    if (crumbs.length) out.push(layer(T.dots(crumbs.map(c => [c.x, c.y]), 2.2, undefined, 0), 'value'))
    out.push(layer(T.dots(ants.map(a => [a.x, a.y]), 1, undefined, 0), 'idle')) // a simulation: ants may crowd
    const loads = ants.filter(a => a.carrying).map(a => [a.x, a.y - 1.5] as [number, number])
    if (loads.length) out.push(layer(T.dots(loads, .8, undefined, 0), 'value'))
    return out
  },
}
