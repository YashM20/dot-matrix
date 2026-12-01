/**
 * Builds the world board's land mask (#130) from Natural Earth's 1:110m land polygons (public domain):
 * a 2° grid, 180 columns × 90 rows from 90°N and 180°W, one bit per cell (land when at least 4 of 9 sample points
 * in the cell fall on land), packed six bits to a character. Run once by hand; the board never fetches it.
 *
 *   curl -sSLo land.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson
 *   pnpm exec tsx scripts/world-land.ts land.geojson   → rewrites src/widgets/boards/world-land.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { LAND_COLS, LAND_ROWS, LAND_STEP, PACK } from '../src/widgets/boards/world-land'

type Ring = [number, number][]
const file = process.argv[2]
if (!file) { console.error('usage: pnpm exec tsx scripts/world-land.ts <ne_110m_land.geojson>'); process.exit(1) }
const geo = JSON.parse(readFileSync(file, 'utf8')) as { features: { geometry: { type: string; coordinates: unknown } }[] }
const rings: Ring[] = []
for (const f of geo.features) {
  const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][]
  for (const p of polys) rings.push(...p)
}
/** Even-odd rule over every ring: holes (lakes) and islands come out right without tracking which is which. */
function onLand(lon: number, lat: number): boolean {
  let inside = false
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const bits: number[] = []
for (let row = 0; row < LAND_ROWS; row++) for (let col = 0; col < LAND_COLS; col++) {
  let hits = 0
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (onLand(-180 + (col + (a + .5) / 3) * LAND_STEP, 90 - (row + (b + .5) / 3) * LAND_STEP)) hits++
  bits.push(hits >= 4 ? 1 : 0)
}
let packed = ''
for (let i = 0; i < bits.length; i += 6) {
  let v = 0
  for (let k = 0; k < 6; k++) v |= (bits[i + k] ?? 0) << k
  packed += PACK[v]
}
const target = 'src/widgets/boards/world-land.ts', src = readFileSync(target, 'utf8')
const next = src.replace(/const LAND = '[^']*'/, `const LAND = '${packed}'`)
writeFileSync(target, next)
console.log(`land cells: ${bits.filter(Boolean).length} of ${bits.length} (${((100 * bits.filter(Boolean).length) / bits.length).toFixed(1)}%), ${packed.length} chars`)
