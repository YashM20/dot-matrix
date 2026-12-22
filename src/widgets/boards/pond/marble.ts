/**
 * 07 MARBLE (docs/living-matter/X-advanced.md #1): suminagashi, closed-form marbling, in glyph tiles. The day's ink
 * (rings of sumi and grey laid at four or five stations, raked and swirled, then one beni ring, the newest drop) is
 * combed by three pale koi swimming beneath it: each fish's last ten seconds of path is a curved tine stroke, so the
 * water keeps a fading memory of where they went. Tap to drop ink (the newest drop is the red one); drag to comb it.
 * Pristine and looped (48 s) until touched; the visitor's ink heals back into the water 6 s after the last input.
 * The date (`day`, X1 #5) picks the pattern: day 0 is the canonical pattern the goldens pin.
 */
import { createMarble, createMarbleBaker, createTileRaster, drawMarble, marbleDrops, marbleStrokes, tileLayers, type Marble, type MarbleSpec, type TileGrid } from '../../../engine/life'
import { ihash } from '../../../engine/noise/dmath'
import { worldAt } from '../../../engine/physics/world'
import { pureDraw, type WidgetPreset } from '../../types'
import { dayLabel } from './day'
import { caption, frameOf, mainThread, surfaceFocus, tile, touch } from './shared'
import { runWarm } from '../../warm'

export const MARBLE_TILES: TileGrid = { cols: 36, rows: 33, pitch: 4, ox: 0, oy: 11 }
/** The basin: a superellipse (|x−72|/66)⁴ + (|y−77|/62)⁴ − 1 (× 30), the koi pond's outline without the rocks. */
export function marbleSdf(x: number, y: number): number {
  const ex = (x - 72) / 66, ey = (y - 77) / 62, e2 = ex * ex, f2 = ey * ey
  return (e2 * e2 + f2 * f2 - 1) * 30
}
export const MARBLE_SPEC: MarbleSpec = {
  seed: 480, tiles: MARBLE_TILES, card: { cols: 144, rows: 144 }, sdf: marbleSdf,
  koi: [{ length: 42 }, { length: 38 }, { length: 34 }], period: 48,
}
/** The canonical marble (day 0), built lazily on first access so importing the pond board stays free. */
let marble0: Marble | undefined
export const getMarble = (): Marble => (marble0 ??= createMarble(MARBLE_SPEC))
let today: { day: number; m: Marble } | undefined
/** The marble of day index `day` (0 = the canonical one); the last day's is kept, one bake per day. */
export function marbleFor(day: number): Marble {
  if (!day) return getMarble()
  if (!today || today.day !== day) today = { day, m: createMarble({ ...MARBLE_SPEC, seed: ihash(480, day, 0x3a) & 0xffffff }) }
  return today.m
}
/** The marble the card drew last (the probe and the board's world list follow it). */
let marbleLast: Marble | undefined
export const currentMarble = (): Marble => (marbleLast ??= getMarble())
let rasterCache: ReturnType<typeof createTileRaster> | undefined
const getRaster = () => (rasterCache ??= createTileRaster(MARBLE_SPEC.card, MARBLE_TILES))
const bakers = new WeakMap<Marble, (budget: number) => boolean>()

export const pondMarble: WidgetPreset = {
  id: 'pond-marble', name: 'Pond Marble', label: 'MARBLE', numbered: true, ...tile, fps: 20,
  credit: { by: ['Shufang Lu', 'Aubrey Jaffer', 'Xiaogang Jin', 'Hanli Zhao', 'Xiaoyang Mao'], title: 'Mathematical marbling (2012)', source: 'https://doi.org/10.1109/MCG.2011.51', note: 'the closed-form drops and tines' },
  defaults: { day: 0, age: 0 },
  controls: touch('marble', 'Drop ink'),
  prepare: data => {
    const m = marbleFor(data.day ?? 0)
    if (m.bake) return undefined
    let step = bakers.get(m)
    if (!step) { step = createMarbleBaker(m); bakers.set(m, step) }
    return runWarm(() => step!(8))
  },
  layers: ctx => {
    mainThread()
    const day = ctx.data.day ?? 0, m = marbleFor(day), r = getRaster()
    marbleLast = m
    const s = worldAt(m.world, ctx.t, frameOf(ctx, 'marble'), pureDraw(ctx), !ctx.reducedMotion)
    drawMarble(m, s, ctx.t, r)
    return [caption(day ? dayLabel(day) : 'SUMINAGASHI'), ...surfaceFocus(ctx, 'marble'), ...tileLayers(r)]
  },
}
/** Read-outs for the checks and the browser probe. */
export const marbleProbe = {
  get m() { return currentMarble() },
  get raster() { return getRaster() },
  drops: (s: Float32Array) => marbleDrops(s),
  strokes: (s: Float32Array) => marbleStrokes(s),
}
