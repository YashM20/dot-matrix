/**
 * Drawing pieces of the world board (#130): the Earth as dot sites, on an orthographic globe or a flat
 * (equirectangular) map, each site land or sea from the Natural Earth mask and lit by the Sun at the card's
 * instant. Day, twilight and night are tone and size steps of the same sites, so the day and night line is
 * shading, not a drawn line. Marks (the ISS, quakes, the Sun) knock out the sites under them and sit on their own
 * sites. Everything is in TILE cells. Also what the three cards share: the feeds, the clock, the tile and the footer.
 */
import type { Layer, Tone } from '../../engine/types'
import { MINUTE } from '../../engine/astro/calendar'
import { TWILIGHT, ortho, unortho } from '../../engine/astro/geo'
import { cosD, sinD } from '../../engine/astro/moon'
import { issSource, quakesSource } from '../../data/world'
import { TILE, layer, layoutFor, tileStyle } from '../types'
import { liveFooter } from './live-foot'
import { LAND_COLS, LAND_ROWS, LAND_STEP, isLand, landGrid } from './world-land'

export const T = layoutFor(TILE)
export type Pt = [number, number]
/** A site of the Earth: where it sits on the card, the point on Earth under it, and that point's `sinD`/`cosD` of latitude
 *  (`sl`, `cl`), worked out once with the site so a draw's daylight test (`lightOf`) runs one trig call a site, not three. */
export interface Site { at: Pt; lat: number; lon: number; land: boolean; sl: number; cl: number }
const site = (at: Pt, lat: number, lon: number): Site => ({ at, lat, lon, land: isLand(lat, lon), sl: sinD(lat), cl: cosD(lat) })
export interface Sun { lat: number; lon: number }

/** Site spacing of the Earth, in cells. */
export const SP = 2.5

// ── the globe ─────────────────────────────────────────────────────────────────
export interface Globe { cx: number; cy: number; r: number; lat0: number; lon0: number }
const globes = new Map<string, Site[]>()
/** Square-lattice sites on the disc of `g`, each with the point on Earth under it (cached per view). */
export function globeSites(g: Globe): Site[] {
  const key = `${g.cx},${g.cy},${g.r},${g.lat0},${g.lon0}`
  let out = globes.get(key)
  if (out) return out
  out = []
  const n = Math.floor(g.r / SP)
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const x = i * SP, y = j * SP
    if (Math.hypot(x, y) > g.r - .6) continue
    const p = unortho(x / g.r, y / g.r, g.lat0, g.lon0)
    if (p) out.push(site([g.cx + x, g.cy + y], p.lat, p.lon))
  }
  if (globes.size > 64) globes.clear()
  globes.set(key, out)
  return out
}
/** Where (lat, lon) lands on the globe, or null on the far side. */
export function onGlobe(g: Globe, lat: number, lon: number): Pt | null {
  const p = ortho(lat, lon, g.lat0, g.lon0)
  return p.front ? [g.cx + p.x * g.r, g.cy + p.y * g.r] : null
}

// ── the flat map ──────────────────────────────────────────────────────────────
/** An equirectangular map: left edge `x0` at 180°W, top `y0` at latitude `top`, `k` cells a degree. */
export interface FlatMap { x0: number; y0: number; k: number; top: number; bottom: number }
const maps = new Map<string, Site[]>()
export function mapSites(m: FlatMap): Site[] {
  const key = `${m.x0},${m.y0},${m.k},${m.top},${m.bottom}`
  let out = maps.get(key)
  if (out) return out
  out = []
  const w = 360 * m.k, h = (m.top - m.bottom) * m.k
  for (let y = SP / 2; y < h; y += SP) for (let x = SP / 2; x < w; x += SP) {
    const lat = m.top - y / m.k, lon = x / m.k - 180
    out.push(site([m.x0 + x, m.y0 + y], lat, lon))
  }
  maps.set(key, out)
  return out
}
export const onMap = (m: FlatMap, lat: number, lon: number): Pt => [m.x0 + (lon + 180) * m.k, m.y0 + (m.top - lat) * m.k]

// ── shading ───────────────────────────────────────────────────────────────────
/** [tone, size] of land and sea by daylight: day, twilight, night. */
const LAND: [Tone, number][] = [['value', 2.1], ['idle', 1.9], ['mid', 1.8]]
const SEA: [Tone, number][] = [['mid', 1], ['faint', .9], ['faint', .55]]
const FLAT: [Tone, number][] = [['mid', 1.4], ['faint', .6]]
/**
 * 0 day, 1 twilight, 2 night at `s`, with `ss`/`cs` the sun's `sinD`/`cosD` of latitude: `sunHeight` (engine/astro/geo.ts)
 * term for term, so the same number to the bit, with the site's latitude trig read from the site.
 */
const lightOf = (s: Site, sun: Sun, ss: number, cs: number) => { const h = s.sl * ss + s.cl * cs * cosD(s.lon - sun.lon); return h > .02 ? 0 : h > TWILIGHT ? 1 : 2 }
/** Cells within reach of any of the `marks` (each [x, y, r]), one flag a TILE cell: a site is covered when its cell is. */
const knocked = new Uint8Array(TILE.cols * TILE.rows)
function knockMask(marks: [number, number, number][]): Uint8Array {
  knocked.fill(0)
  for (const [x, y, r] of marks) {
    for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(TILE.rows - 1, Math.floor(y + r)); j++)
      for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(TILE.cols - 1, Math.floor(x + r)); i++) if ((i - x) ** 2 + (j - y) ** 2 < r * r) knocked[j * TILE.cols + i] = 1
  }
  return knocked
}
const covered = (p: Pt, mask: Uint8Array) => {
  const i = Math.round(p[0]), j = Math.round(p[1])
  return i >= 0 && j >= 0 && i < TILE.cols && j < TILE.rows && mask[j * TILE.cols + i] === 1
}
/**
 * The Earth's sites as layers: lit by `sun` (land and sea in three daylight steps each), or flat (land and sea only)
 * when `sun` is null. Sites under `marks` ([x, y, radius]) are left out.
 */
export function earth(sites: Site[], sun: Sun | null, marks: [number, number, number][] = []): Layer[] {
  const tiers = sun ? [...LAND, ...SEA] : FLAT, pts: Pt[][] = tiers.map(() => []), mask = marks.length ? knockMask(marks) : null
  const ss = sun ? sinD(sun.lat) : 0, cs = sun ? cosD(sun.lat) : 0
  for (const s of sites) {
    if (mask && covered(s.at, mask)) continue
    const i = sun ? (s.land ? 0 : 3) + lightOf(s, sun, ss, cs) : s.land ? 0 : 1
    pts[i].push(s.at)
  }
  // the sites sit on an SP lattice, further apart than any tier's gap (GAP × 2.1 < SP), so `minGap` would keep them all:
  // a gap of 0 skips its hash of every site on every draw and keeps the same sites
  return tiers.map(([tone, size], i) => layer(T.dots(pts[i], size, undefined, 0), tone))
}

/** Latitude of the land mask's row `r` and longitude of its column `c`: the centres of its 2° cells. */
const cellLat = (r: number) => 90 - LAND_STEP / 2 - r * LAND_STEP, cellLon = (c: number) => -180 + LAND_STEP / 2 + c * LAND_STEP
const rowA = new Float64Array(LAND_ROWS), rowB = new Float64Array(LAND_ROWS), rowW = new Float64Array(LAND_ROWS), colC = new Float64Array(LAND_COLS)
/**
 * Share of the land in daylight, weighted by area (2° cells): a land cell is lit when `sunHeight` > 0 at its centre.
 * One pass over the land mask itself, in scan order (north to south, west to east), with no `isLand` call a cell. The
 * height's terms are worked out once a row (`sinD(lat)·sinD(sun.lat)`, `cosD(lat)·cosD(sun.lat)`) and once a column
 * (`cosD(lon − sun.lon)`) and summed as `sunHeight` sums them, so every cell gets the same number to the bit for 362 trig
 * calls a draw, where a call a term for each of the 5,515 land cells made 27,575.
 */
export function landInDaylight(sun: Sun): number {
  const g = landGrid(), ss = sinD(sun.lat), cs = cosD(sun.lat)
  for (let r = 0; r < LAND_ROWS; r++) { const la = cellLat(r); rowA[r] = sinD(la) * ss; rowB[r] = cosD(la) * cs; rowW[r] = Math.cos((la * Math.PI) / 180) }
  for (let c = 0; c < LAND_COLS; c++) colC[c] = cosD(cellLon(c) - sun.lon)
  let lit = 0, all = 0
  for (let r = 0, i = 0; r < LAND_ROWS; r++) {
    const a = rowA[r], b = rowB[r], w = rowW[r]
    for (let c = 0; c < LAND_COLS; c++, i++) if (g[i] === 1) { all += w; if (a + b * colC[c] > 0) lit += w }
  }
  return all ? lit / all : 0
}

// ── marks and text ────────────────────────────────────────────────────────────
/** Points along a path, kept only `gap` cells or more apart, so a track reads as evenly spaced dots. */
export function spaced(path: (Pt | null)[], gap: number): Pt[] {
  const out: Pt[] = []
  let last: Pt | null = null
  for (const p of path) {
    if (!p) { last = null; continue }
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= gap) { out.push(p); last = p }
  }
  return out
}
/** A target: a filled dot and a ring around it. */
export function target(p: Pt, tone: Tone, r = 5.5, ring: Tone = 'value'): Layer[] {
  return [layer(T.dots([p], 3.6), tone), layer(T.dotRing(p[0], p[1], r, { spacing: 2.3, size: .8 }), ring)]
}

export const latText = (lat: number) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}`
export const lonText = (lon: number) => `${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`
/** 27582 → "27,582" (no locale: the same on every machine). */
export const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// ── what the cards share ──────────────────────────────────────────────────────
/** The board's two feeds: polled only while a card that shows them is on screen (src/data/world.ts). */
export const feeds = { iss: issSource(), quakes: quakesSource() }
export const tile = { chrome: 'dots', grid: TILE, style: { ...tileStyle, cornerRoundness: 0 } } as const
/** Every card draws the land from Natural Earth's mask. */
export const LAND_CREDIT = { by: ['Natural Earth'], title: 'Natural Earth 1:110m land (public domain)', source: 'https://www.naturalearthdata.com/', note: 'the land, packed into a 2° mask' }
/**
 * The instant now, from the device clock, read through the local wall time and its offset like the watch faces,
 * so a frozen golden clock gives the same instant in every time zone.
 */
export function utcNow(): number {
  const d = new Date()
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) + d.getTimezoneOffset() * MINUTE
}
/** A feed card's footer: LOADING until the feed first answers, then LIVE, CACHED or SAMPLE (the live board's words). */
export const feedFooter = (status: number | undefined, wait: number | undefined, origin: string): Layer[] =>
  liveFooter(status, origin, wait ? ['LOADING', 'loading live data'] : undefined)
