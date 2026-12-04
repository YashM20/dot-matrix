/**
 * Kinetic board, 08 CROWD (#460), part 3: what frames the stand. The roof's edge over the back rows with its
 * floodlights, the wall in front of the first row, and the pitch below with its mowing stripes. Fixed, so built once.
 */
import type { Field, Layer } from '../../engine/types'

/** Card rows: the roof's fascia, the front wall, the pitch. */
export const ROOF = { top: 14, bottom: 20 }, WALL = { top: 110, bottom: 112 }, PITCH = { top: 116, bottom: 126 }

const band = (top: number, bottom: number, value: (col: number, row: number) => number): Field => (u, v) => {
  const col = Math.round(u * 143), row = Math.round(v * 143)
  return row < top || row > bottom ? 0 : value(col, row)
}
let built: Layer[] | undefined
export function groundLayers(): Layer[] {
  if (built) return built
  // the roof: a lit fascia line under a dark underside
  const roof = band(ROOF.top, ROOF.bottom, (_c, r) => (r >= ROOF.bottom - 1 ? .7 : .35))
  // floodlights hung from the fascia
  const lights: [number, number][] = []
  for (let x = 12; x < 140; x += 24) lights.push([x, ROOF.bottom - 3])
  // the wall in front of the first row: a solid band
  const wall = band(WALL.top, WALL.bottom, () => .6)
  // mowing bands along the touchline, wider toward the front
  const pitch = band(PITCH.top, PITCH.bottom, (_c, r) => (r < 118 || (r >= 122 && r < 126) ? .35 : .7))
  const coarse = { lattice: 2, origin: [0, 0] as [number, number] }
  built = [
    { field: roof, ...coarse, tone: 'faint' },
    { field: () => 1, sites: lights, size: 2.25, tone: 'idle' },
    { field: wall, ...coarse, tone: 'mid' },
    { field: pitch, ...coarse, tone: 'faint' },
  ]
  return built
}
