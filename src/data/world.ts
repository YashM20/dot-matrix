/**
 * The world board's two live sources (#130), built on `createSource` and `poll` like the live board's:
 *
 * - ISS: wheretheiss.at (free, no key, CORS, about one request a second allowed). One request asks for the
 *   position now and a minute ago, which gives the direction of travel for the ground track. Every 10 s.
 * - Earthquakes: the USGS GeoJSON summary feed of M2.5+ quakes in the past day (public domain, no key, CORS,
 *   regenerated every minute). Every 5 minutes.
 *
 * Both poll only while one of their cards is near the viewport and the tab is visible (`inViewEnv`), back off on
 * failure, keep the last good value (CACHED) and fall back to a fixed fixture (OFFLINE). Every response is hostile
 * until `parseIss` / `parseQuakes` pass it (on the fetch, and again in `map`, which pushed payloads also take):
 * shapes, number ranges and list lengths are checked, strings cut.
 */
import { createSource, fetchJson, type Data, type Source, type SourceEnv } from './source'
import { bad, int, label, list, num, obj, opt, str } from './parse'
import { textId } from './text'
import { broadcast, poll } from './transports'
import { inViewEnv } from './view'

type EnvArg = SourceEnv | (() => SourceEnv)

// ── ISS ───────────────────────────────────────────────────────────────────────
export interface IssPosition { lat: number; lon: number; alt: number; vel: number; at: number; sunlit?: boolean }
/** The API allows 10 timestamps a request; we ask for 2. */
export const ISS_MAX_POSITIONS = 10
export const issUrl = (nowMs: number) => {
  const t = Math.floor(nowMs / 1000)
  return `https://api.wheretheiss.at/v1/satellites/25544/positions?timestamps=${t - 60},${t}&units=kilometers`
}
const VISIBILITY: Record<string, boolean> = { daylight: true, visible: true, eclipsed: false }
/** wheretheiss.at's positions list (or one position object), oldest first after sorting. */
export function parseIss(raw: unknown): IssPosition[] {
  const rows = Array.isArray(raw) ? list(raw, 'ISS positions', ISS_MAX_POSITIONS) : [raw]
  if (!rows.length) bad('ISS positions (empty)')
  return rows.map(r => {
    const p = obj(r, 'ISS position'), vis = opt(p.visibility, v => str(v, 'visibility', 16))
    if (vis !== undefined && !(vis in VISIBILITY)) bad('visibility')
    const out: IssPosition = {
      lat: num(p.latitude, 'latitude', -90, 90), lon: num(p.longitude, 'longitude', -180, 180),
      // the ISS flies at 370–460 km and 27,500 km/h; anything far off is not the ISS
      alt: num(p.altitude, 'altitude', 150, 1000), vel: num(p.velocity, 'velocity', 20_000, 35_000),
      at: int(p.timestamp, 'timestamp', 0, 1e11),
    }
    if (vis !== undefined) out.sunlit = VISIBILITY[vis]
    return out
  }).sort((a, b) => a.at - b.at)
}
export function mapIss(raw: unknown): Data {
  const ps = parseIss(raw), p = ps[ps.length - 1], q = ps.length > 1 ? ps[ps.length - 2] : null
  return {
    issLat: p.lat, issLon: p.lon, issAlt: p.alt, issVel: p.vel, issAt: p.at,
    issAsc: q ? (p.lat >= q.lat ? 1 : 0) : 1, issSun: p.sunlit === false ? 0 : 1,
  }
}
/** Fixture: over northern India heading north-east, in daylight, at 09:41 UTC on 1 Jan 2026 (the golden clock). */
export const ISS_FIXTURE_AT = Date.UTC(2026, 0, 1, 9, 41) / 1000
export const ISS_FIXTURE = [
  { latitude: 25.61, longitude: 69.38, altitude: 421.4, velocity: 27_582.1, visibility: 'daylight', timestamp: ISS_FIXTURE_AT - 60 },
  { latitude: 28.24, longitude: 72.31, altitude: 421.6, velocity: 27_581.7, visibility: 'daylight', timestamp: ISS_FIXTURE_AT },
]
export function issSource(intervalMs = 10_000, env: EnvArg = inViewEnv('[data-card-id="world-iss"]')): Source<unknown> {
  return createSource<unknown>({
    id: 'iss', statusKey: 'issStatus', pendingKey: 'issWait', staleMs: 6 * intervalMs, cacheMaxAgeMs: 60 * 60_000,
    fixture: mapIss(ISS_FIXTURE),
    map: mapIss,
    transports: [poll(async e => { const raw = await fetchJson<unknown>(e, issUrl(e.now()), undefined, 64_000); parseIss(raw); return raw }, intervalMs, { baseMs: 10_000, maxMs: 10 * 60_000 }), broadcast('iss')],
  }, env)
}

// ── earthquakes ───────────────────────────────────────────────────────────────
export interface Quake { mag: number; lat: number; lon: number; depth: number; at: number; place: string }
export const QUAKES_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson'
/** A busy day has a few hundred M2.5+ quakes; far more is not this feed. */
export const QUAKES_MAX_FEATURES = 2000
/** Quakes kept for the cards, newest first; the rest only count. */
export const QUAKES_SHOWN = 32
export const QUAKE_PLACE_MAX = 80
/** Rows of the card's list: the readout and the two quakes after it. */
export const QUAKE_ROWS = 3
export function parseQuakes(raw: unknown): Quake[] {
  const fc = obj(raw, 'feature collection')
  if (fc.type !== 'FeatureCollection') bad('feature collection type')
  const out: Quake[] = []
  for (const f of list(fc.features, 'features', QUAKES_MAX_FEATURES)) {
    const fo = obj(f, 'feature'), p = obj(fo.properties, 'properties'), g = obj(fo.geometry, 'geometry')
    const c = list(g.coordinates, 'coordinates', 3)
    // a quake without a magnitude yet is skipped, not an error
    const mag = opt(p.mag, v => num(v, 'magnitude', -2, 10))
    if (mag === undefined) continue
    out.push({
      mag, lon: num(c[0], 'longitude', -180, 180), lat: num(c[1], 'latitude', -90, 90), depth: num(c[2] ?? 0, 'depth', -10, 1000),
      at: int(p.time, 'time', 0, 1e14), place: opt(p.place, v => label(v, 'place', QUAKE_PLACE_MAX)) ?? '',
    })
  }
  return out.sort((a, b) => b.at - a.at)
}
/** "60 km S of Whites City, New Mexico" → "Whites City, New Mexico" (the card has room for the name only); "Gulf of Aden" stays. */
export const shortPlace = (s: string) => s.replace(/^\d+(?:\.\d+)? km [NSEW]{1,3} of /i, '').trim()
/** "Whites City, New Mexico" → ["Whites City", "New Mexico"]; a place without a comma is its own region ("Gulf of Aden"). */
export function splitPlace(s: string): [name: string, region: string] {
  const i = s.lastIndexOf(',')
  return i < 0 ? [s, s] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]
}
export function mapQuakes(raw: unknown): Data {
  const qs = parseQuakes(raw), out: Data = { qCount: qs.length, qMax: qs.reduce((m, q) => Math.max(m, q.mag), 0) }
  for (let i = 0; i < QUAKES_SHOWN; i++) {
    const q = qs[i]
    out[`qLat${i}`] = q?.lat ?? 0; out[`qLon${i}`] = q?.lon ?? 0; out[`qMag${i}`] = q?.mag ?? -9
    out[`qAt${i}`] = q ? Math.floor(q.at / 1000) : 0; out[`qDepth${i}`] = q?.depth ?? 0; out[`qPlace${i}`] = textId(q ? shortPlace(q.place) : '')
  }
  return out
}
/** Fixture: a plausible day along the plate boundaries, ending 09:41 UTC on 1 Jan 2026 (the golden clock). */
const QUAKE_FIXTURE_ROWS: [mag: number, lat: number, lon: number, depth: number, minsAgo: number, place: string][] = [
  [4.7, -6.21, 130.52, 112, 19, '84 km NNW of Saumlaki, Indonesia'],
  [3.1, 61.32, -150.02, 38, 47, '12 km W of Anchorage, Alaska'],
  [5.2, -17.88, -178.4, 560, 96, '220 km E of Levuka, Fiji'],
  [2.8, 35.71, -117.55, 7, 131, '18 km SW of Searles Valley, CA'],
  [4.4, 36.2, 141.9, 33, 170, '61 km E of Hasaki, Japan'],
  [2.6, 19.4, -155.27, 2, 208, '5 km SW of Volcano, Hawaii'],
  [4.9, -23.7, -67.8, 210, 252, '98 km E of San Pedro de Atacama, Chile'],
  [3.4, 38.31, 26.4, 12, 301, '9 km NE of Karaburun, Turkey'],
  [4.5, 13.2, 145.3, 48, 344, '70 km NE of Hagat, Guam'],
  [2.9, 64.0, -21.4, 5, 390, '6 km NE of Hveragerdi, Iceland'],
  [4.6, -0.9, -21.9, 10, 433, 'central Mid-Atlantic Ridge'],
  [3.7, 15.8, -97.6, 22, 489, '30 km S of Pinotepa Nacional, Mexico'],
  [4.3, 51.4, 159.6, 41, 540, '120 km SE of Vilyuchinsk, Russia'],
  [5.6, -20.5, 168.9, 25, 601, '95 km E of Tadine, New Caledonia'],
  [2.7, 33.5, -116.6, 11, 655, '8 km N of Anza, CA'],
  [4.1, 28.3, 84.7, 15, 720, '40 km N of Gorkha, Nepal'],
  [4.8, 1.2, 126.4, 39, 790, '130 km E of Bitung, Indonesia'],
  [3.2, 37.9, 22.1, 9, 860, '7 km S of Nemea, Greece'],
  [4.4, -33.2, -72.1, 30, 940, '50 km W of Valparaiso, Chile'],
  [2.5, 60.1, -152.7, 95, 1010, '62 km W of Anchor Point, Alaska'],
  [4.6, 24.1, 122.4, 20, 1090, '45 km E of Hualien City, Taiwan'],
  [3.9, -41.5, 174.3, 23, 1180, '20 km S of Seddon, New Zealand'],
  [4.2, 12.4, 43.8, 10, 1260, 'Gulf of Aden'],
  [5.0, -56.1, -27.2, 35, 1345, 'South Sandwich Islands region'],
  [2.6, 46.2, -122.2, 4, 1410, '12 km N of Mount St. Helens, WA'],
]
export const QUAKES_FIXTURE = {
  type: 'FeatureCollection',
  features: QUAKE_FIXTURE_ROWS.map(([mag, lat, lon, depth, ago, place]) => ({
    type: 'Feature', properties: { mag, place, time: (ISS_FIXTURE_AT - ago * 60) * 1000 }, geometry: { type: 'Point', coordinates: [lon, lat, depth] },
  })),
}
export function quakesSource(intervalMs = 5 * 60_000, env: EnvArg = inViewEnv('[data-card-id="world-quakes"]')): Source<unknown> {
  return createSource<unknown>({
    id: 'quakes', statusKey: 'qStatus', pendingKey: 'qWait', textKeys: Array.from({ length: QUAKES_SHOWN }, (_, i) => `qPlace${i}`), staleMs: 3 * intervalMs, cacheMaxAgeMs: 86_400_000,
    fixture: mapQuakes(QUAKES_FIXTURE),
    map: mapQuakes,
    // 4 MB is far past a real day (about 20 kB)
    transports: [poll(async e => { const raw = await fetchJson<unknown>(e, QUAKES_URL, undefined, 4_000_000); parseQuakes(raw); return raw }, intervalMs, { baseMs: 30_000, maxMs: 30 * 60_000 }), broadcast('quakes')],
  }, env)
}
