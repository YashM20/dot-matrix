/**
 * Bakes the mountain trail card's terrain (#465): one small elevation tile per peak and its trail, packed into
 * `src/widgets/boards/world-trail-data.ts`. Run once by hand; the card never fetches anything.
 *
 * Elevation: SRTM 1 arc-second (NASA / USGS, public domain), as the Skadi tiles of the Terrain Tiles open dataset on AWS.
 * Trails: OpenStreetMap (© OpenStreetMap contributors, ODbL), one route or a few ways per peak, fetched from Overpass.
 *
 *   curl -sSO https://s3.amazonaws.com/elevation-tiles-prod/skadi/N35/N35E138.hgt.gz
 *   curl -sSO https://s3.amazonaws.com/elevation-tiles-prod/skadi/N46/N46W123.hgt.gz
 *   curl -sS -A terrain-bake --data-urlencode 'data=[out:json];relation(19354640);out geom;' https://overpass-api.de/api/interpreter -o fuji.json
 *   curl -sS -A terrain-bake --data-urlencode 'data=[out:json];way(id:110252407,110253559);out geom;' https://overpass-api.de/api/interpreter -o fuji5.json
 *   curl -sS -A terrain-bake --data-urlencode 'data=[out:json];way(id:30096614,147104091,491976960);out geom;' https://overpass-api.de/api/interpreter -o helens.json
 *   pnpm exec tsx scripts/world-trail.ts <dir with those four files>
 *
 * Heights: an N × N grid, north up, metres. Packed one character a sample (the `PACK` alphabet): the zigzag step
 * from the sample on the left (the row above, for a row's first sample), in 4 m units, at most ±31; each step is
 * taken from the value decoded so far, so rounding never adds up. Trails: grid x, y pairs in tenths of a cell.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { PACK } from '../src/widgets/boards/world-land'

const dir = process.argv[2]
if (!dir) { console.error('usage: pnpm exec tsx scripts/world-trail.ts <dir>'); process.exit(1) }

const N = 128, Q = 4
interface PeakSpec {
  id: string; name: string; trail: string; summit: string; summitM: number; lat: number; lon: number; km: number
  tile: string; osm: string; route: 'relation' | 'ways'; place: string
  /** Ways (in `lead.file`, climb order) that walk from the trailhead to the route, which then joins at its nearest point. */
  lead?: { file: string; ids: number[] }
}
const PEAKS: PeakSpec[] = [
  { id: 'fuji', name: 'MOUNT FUJI', summit: 'KENGAMINE', summitM: 3776, trail: 'YOSHIDA TRAIL', place: 'JAPAN', lat: 35.372, lon: 138.731, km: 15, tile: 'N35E138.hgt.gz', osm: 'fuji.json', route: 'relation', lead: { file: 'fuji5.json', ids: [110252407, 110253559] } },
  { id: 'helens', name: 'MOUNT ST. HELENS', summit: 'CRATER RIM', summitM: 2549, trail: 'MONITOR RIDGE', place: 'USA', lat: 46.18, lon: -122.19, km: 9, tile: 'N46W123.hgt.gz', osm: 'helens.json', route: 'ways' },
]

// ── the elevation tile ───────────────────────────────────────────────────────
interface Hgt { lat0: number; lon0: number; side: number; data: Int16Array }
function readHgt(file: string): Hgt {
  const raw = gunzipSync(readFileSync(file)), side = Math.round(Math.sqrt(raw.length / 2)), data = new Int16Array(side * side)
  for (let i = 0; i < data.length; i++) data[i] = raw.readInt16BE(i * 2)
  const m = /([NS])(\d+)([EW])(\d+)/.exec(file)!
  return { lat0: (m[1] === 'N' ? 1 : -1) * +m[2], lon0: (m[3] === 'E' ? 1 : -1) * +m[4], side, data }
}
/** Height at (lat, lon), bilinear between the tile's samples (row 0 is the tile's north edge). */
function at(h: Hgt, lat: number, lon: number): number {
  const s = h.side - 1, x = (lon - h.lon0) * s, y = (h.lat0 + 1 - lat) * s
  const i = Math.max(0, Math.min(s - 1, Math.floor(x))), j = Math.max(0, Math.min(s - 1, Math.floor(y))), fx = x - i, fy = y - j
  const v = (a: number, b: number) => { const z = h.data[b * h.side + a]; return z < -1000 ? 0 : z }
  return (v(i, j) * (1 - fx) + v(i + 1, j) * fx) * (1 - fy) + (v(i, j + 1) * (1 - fx) + v(i + 1, j + 1) * fx) * fy
}

/** Grid ↔ lat/lon for a peak: cell (0, 0) is the north-west corner, N cells across `km`. */
function frame(p: PeakSpec) {
  const cell = p.km / N, dLat = cell / 111.32, dLon = cell / (111.32 * Math.cos((p.lat * Math.PI) / 180))
  return {
    cell,
    toLatLon: (x: number, y: number): [number, number] => [p.lat + ((N - 1) / 2 - y) * dLat, p.lon + (x - (N - 1) / 2) * dLon],
    toGrid: (lat: number, lon: number): [number, number] => [(lon - p.lon) / dLon + (N - 1) / 2, (N - 1) / 2 - (lat - p.lat) / dLat],
  }
}

/** A box-filtered height per cell (4 × 4 samples), so the grid doesn't alias the 30 m source. */
function heights(p: PeakSpec, h: Hgt): Float64Array {
  const f = frame(p), out = new Float64Array(N * N)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sum = 0
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const [lat, lon] = f.toLatLon(x - .375 + a / 4, y - .375 + b / 4); sum += at(h, lat, lon) }
    out[y * N + x] = sum / 16
  }
  return out
}

function pack(hs: Float64Array): string {
  const dec = new Float64Array(N * N)
  let out = ''
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, ref = x ? dec[i - 1] : y ? dec[i - N] : 0
    if (!x && !y) { const v = Math.round(hs[0] / Q); out += PACK[v >> 6] + PACK[v & 63]; dec[0] = v * Q; continue }
    const d = Math.max(-31, Math.min(31, Math.round((hs[i] - ref) / Q))), z = d < 0 ? -2 * d - 1 : 2 * d
    out += PACK[z]; dec[i] = ref + d * Q
  }
  return out
}

// ── the trail ────────────────────────────────────────────────────────────────
type LL = { lat: number; lon: number }
const near = (a: LL, b: LL) => Math.abs(a.lat - b.lat) < 2e-5 && Math.abs(a.lon - b.lon) < 2e-5
/** The ways chained end to end, from the end that starts the climb (the lowest end). */
function chain(ways: LL[][], h: Hgt): LL[] {
  const left = ways.map(w => w.slice())
  // start from the endpoint nobody else touches that sits lowest
  const ends = left.flatMap((w, i) => [{ i, rev: false, p: w[0] }, { i, rev: true, p: w[w.length - 1] }])
    .filter(e => ends2(left, e.p) === 1).sort((a, b) => at(h, a.p.lat, a.p.lon) - at(h, b.p.lat, b.p.lon))
  const first = ends[0]
  let path = first.rev ? left[first.i].reverse() : left[first.i]
  left.splice(first.i, 1)
  for (;;) {
    const end = path[path.length - 1], k = left.findIndex(w => near(w[0], end) || near(w[w.length - 1], end))
    if (k < 0) break
    const w = left.splice(k, 1)[0]
    path = path.concat(near(w[0], end) ? w.slice(1) : w.reverse().slice(1))
  }
  return path
}
function ends2(ways: LL[][], p: LL) { let n = 0; for (const w of ways) { if (near(w[0], p)) n++; if (near(w[w.length - 1], p)) n++ } return n }

function trail(p: PeakSpec, h: Hgt): number[] {
  const j = JSON.parse(readFileSync(join(dir, p.osm), 'utf8')) as { elements: { members?: { type: string; geometry?: LL[] }[]; geometry?: LL[] }[] }
  const ways = p.route === 'relation' ? j.elements[0].members!.filter(m => m.type === 'way' && m.geometry).map(m => m.geometry!) : j.elements.map(e => e.geometry!)
  let path = chain(ways, h)
  if (p.lead) {
    const all = (JSON.parse(readFileSync(join(dir, p.lead.file), 'utf8')) as { elements: { id: number; geometry?: LL[] }[] }).elements
    const lead = p.lead.ids.flatMap(id => all.find(e => e.id === id)!.geometry!), end = lead[lead.length - 1]
    let k = 0, best = Infinity
    path.forEach((q, i) => { const d = Math.hypot(q.lat - end.lat, q.lon - end.lon); if (d < best) { best = d; k = i } })
    path = lead.concat(path.slice(k))
  }
  const f = frame(p), out: number[] = []
  let last: [number, number] | null = null
  for (const q of path) {
    const g = f.toGrid(q.lat, q.lon)
    if (g[0] < 0 || g[1] < 0 || g[0] > N - 1 || g[1] > N - 1) continue
    if (last && Math.hypot(g[0] - last[0], g[1] - last[1]) < .6) continue
    out.push(Math.round(g[0] * 10), Math.round(g[1] * 10)); last = g
  }
  return out
}

// ── write ────────────────────────────────────────────────────────────────────
const blocks: string[] = []
for (const p of PEAKS) {
  const h = readHgt(join(dir, p.tile)), hs = heights(p, h), tr = trail(p, h)
  let top = 0; for (const v of hs) top = Math.max(top, v)
  const f = frame(p), [tl, to] = [tr.length / 2, (() => { let d = 0; for (let i = 2; i < tr.length; i += 2) d += Math.hypot(tr[i] - tr[i - 2], tr[i + 1] - tr[i - 1]) / 10; return d * f.cell })()]
  console.log(`${p.id}: top ${Math.round(top)} m, trail ${tl} points, ${to.toFixed(2)} km in the window`)
  blocks.push(`  {
    id: '${p.id}', name: '${p.name}', summit: '${p.summit}', summitM: ${p.summitM}, trail: '${p.trail}', place: '${p.place}', lat: ${p.lat}, lon: ${p.lon}, km: ${p.km},
    heights: '${pack(hs)}',
    path: [${tr.join(',')}],
  },`)
}
const file = `/**
 * Terrain for the mountain trail card (#465), baked by \`scripts/world-trail.ts\`; don't edit by hand. Heights are SRTM
 * 1 arc-second (NASA / USGS, public domain), trails from OpenStreetMap (© OpenStreetMap contributors, ODbL). Format
 * in the script's header. Lazy: only the WORLD board's chunk imports it.
 */
export const TRAIL_N = ${N}, TRAIL_Q = ${Q}
export interface PeakData { id: string; name: string; summit: string; summitM: number; trail: string; place: string; lat: number; lon: number; km: number; heights: string; path: number[] }
export const PEAK_DATA: PeakData[] = [
${blocks.join('\n')}
]
`
writeFileSync('src/widgets/boards/world-trail-data.ts', file)
console.log(`wrote src/widgets/boards/world-trail-data.ts (${file.length} chars)`)
