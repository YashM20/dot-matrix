/**
 * 04 FIREFLIES (docs/living-matter/L-pond.md §L2 `pond-fireflies`): 160 fireflies over a meadow of L-system grass
 * fall into step flash by flash (Mirollo–Strogatz pulse coupling, local). A gust scrambles a patch of them every
 * 20 s and the re-sync wave crosses the meadow. The flash is the accent. Hover to scatter their rhythm, tap to set
 * off a burst. The caption is the swarm's order parameter (100 % = all in step).
 */
import { createFireflies, createTileRaster, drawFireflies, flySync, tileLayers, type Fireflies, type TileGrid } from '../../../engine/life'
import { worldAt } from '../../../engine/physics/world'
import { pureDraw, type WidgetPreset } from '../../types'
import { caption, frameOf, hourNow, mainThread, surfaceFocus, tile, touch } from './shared'
import { warmSim } from '../../warm'

export const FLY_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
let scene: Fireflies | undefined, rasterCache: ReturnType<typeof createTileRaster> | undefined
export const getFireflies = (): Fireflies => (scene ??= createFireflies({ seed: 480, tiles: FLY_TILES, lead: 24, period: 40, seam: 3 }))
const getRaster = () => (rasterCache ??= createTileRaster({ cols: 144, rows: 144 }, FLY_TILES))
/** The reduced-motion still: a flash peak of the pristine run, 145 of the 160 flies lit in step (t = 0 shows two). */
export const FLY_STILL_T = 25.167

export const pondFireflies: WidgetPreset = {
  id: 'pond-fireflies', name: 'Pond Fireflies', label: 'FIREFLIES', numbered: true, ...tile, fps: 20, controls: touch('flies', 'Set off a flash'),
  credit: { by: ['Renato E. Mirollo', 'Steven H. Strogatz'], title: 'Synchronization of pulse-coupled biological oscillators (1990)', source: 'https://doi.org/10.1137/0150098', note: 'the flash coupling' },
  prepare: (_data, rm) => warmSim(getFireflies().world.sim, 30, rm ? FLY_STILL_T : undefined),
  layers: ctx => {
    mainThread()
    const fl = getFireflies(), r = getRaster()
    const t = ctx.reducedMotion ? FLY_STILL_T : ctx.t, s = worldAt(fl.world, t, frameOf(ctx, 'flies'), pureDraw(ctx), !ctx.reducedMotion)
    drawFireflies(fl, s, t, hourNow(), r)
    return [caption(`SYNC ${Math.round(100 * flySync(fl, s))}%`), ...surfaceFocus(ctx, 'flies'), ...tileLayers(r)]
  },
}
/** Read-outs for the checks (scripts/life-pond-dots.ts): the raster the card drew last. */
export const firefliesProbe = { get raster() { return getRaster() } }
