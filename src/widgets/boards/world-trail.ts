/**
 * World board, card 04 (#465): MOUNTAIN TRAIL. Mount Fuji from the north-north-east in dot relief, and the Yoshida
 * Trail from the Subaru Line 5th Station to the crater rim. The terrain is SRTM, baked by `scripts/world-trail.ts`
 * (`./world-trail-data.ts`); `./world-trail-scene.ts` lights it. Under the map, the trail's elevation profile.
 *
 * Nobody touching it: the sun crosses in 30 s (the shading and cast shadows move with it), cloud shadows drift over
 * the cone, and a hiker walks the trail to the top in 24 s, rests, and starts again. The hiker is the card's one red;
 * the profile cursor is white. Input: drag the profile (or the arrow keys on it) to move the hiker; drag the map (or
 * the arrow keys on it) to move the sun. The first touch of either hands it to the visitor. Under reduced motion the
 * card is a still at mid-morning with the hiker past the 7th station, and input moves that still.
 *
 * A frame is a pure function of `t` and `data` (no card state), so the sampling worker can draw it too.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { layer, type WidgetPreset } from '../types'
import { clock, marching, rr, ui } from '../dot-controls'
import { T, grouped, tile, type Pt } from './world-kit'
import { warmSlices, type WarmRunner } from '../slices'
import { heightAt, heightsOf, type Heights } from './world-trail-terrain'
import { COLS, LAT, ROWS, TOP, sceneBuilt, sceneOf, sceneStep, silhouette, terrainLayer, type Scene } from './world-trail-scene'

const SUN_S = 30, WALK_S = 24, REST_S = 4
/** The still under reduced motion: sun phase and the share of the trail walked. */
const STILL = { sun: .3, walk: .62 }
const MAP: [number, number, number, number] = [0, TOP, 144, ROWS * LAT]
/** The profile's box: the hiker's height and the climb so far on its top row, the ground under the trail below. */
const PY = TOP + ROWS * LAT + 3, PB = 130, PROFILE: [number, number, number, number] = [0, PY - 1, 144, PB - PY + 2]

const ease = (u: number) => u * u * (3 - 2 * u)
/** The sun's phase and the share walked this frame: the visitor's values, else the attract loop (or the still). */
function now(t: number, data: Record<string, number>, still: boolean) {
  const loop = t % (WALK_S + REST_S)
  const sun = (data.sun ?? -1) >= 0 ? data.sun : still ? STILL.sun : (t / SUN_S) % 1
  const walk = (data.walk ?? -1) >= 0 ? data.walk : still ? STILL.walk : Math.min(1, ease(Math.min(1, loop / WALK_S)) * 1.0001)
  return { sun, walk }
}

/** The point on the trail `d` metres along it (grid cells) and its height. */
function along(p: Heights, d: number): { x: number; y: number; z: number } {
  const n = p.dist.length
  let i = 1
  while (i < n - 1 && p.dist[i] < d) i++
  const f = Math.max(0, Math.min(1, (d - p.dist[i - 1]) / Math.max(1e-6, p.dist[i] - p.dist[i - 1])))
  const x = p.path[i - 1][0] + (p.path[i][0] - p.path[i - 1][0]) * f, y = p.path[i - 1][1] + (p.path[i][1] - p.path[i - 1][1]) * f
  return { x, y, z: heightAt(p, x, y) }
}
/** A grid point on screen (card cells), or null where the ground in front hides it. */
function onScreen(s: Scene, x: number, y: number, z: number): Pt | null {
  const [sx, sy, d] = s.pr.project(x, y, z), ix = Math.round(sx), iy = Math.round(sy)
  if (ix < 0 || iy < 0 || ix >= COLS || iy >= ROWS || d > s.pr.depth[iy * COLS + ix] + 4) return null
  return [sx * LAT, TOP + sy * LAT]
}

/** The trail as dots 2.6 cells apart on screen, each with the distance walked to it (cached: the camera never moves). */
let trailDots: { at: Pt; d: number }[] | null = null
function trailOf(s: Scene) {
  if (trailDots) return trailDots
  const out: { at: Pt; d: number }[] = [], total = s.peak.dist[s.peak.dist.length - 1]
  let last: Pt | null = null
  for (let d = 0; d <= total; d += 15) {
    const q = along(s.peak, d), c = onScreen(s, q.x, q.y, q.z)
    if (!c) { last = null; continue }
    if (!last || Math.hypot(c[0] - last[0], c[1] - last[1]) >= 2.6) { out.push({ at: c, d }); last = c }
  }
  return (trailDots = out)
}

const skip = new Uint8Array(COLS * ROWS)
/** Lattice sites within `r` cells of a card point. */
function clearAround(p: Pt, r: number) {
  for (let j = Math.floor((p[1] - r - TOP) / LAT); j <= Math.ceil((p[1] + r - TOP) / LAT); j++) for (let i = Math.floor((p[0] - r) / LAT); i <= Math.ceil((p[0] + r) / LAT); i++)
    if (i >= 0 && j >= 0 && i < COLS && j < ROWS && Math.hypot(i * LAT - p[0], TOP + j * LAT - p[1]) < r) skip[j * COLS + i] = 1
}

/** Clear sky the sun keeps between its ring and the mountain, in cells. */
const SKY_GAP = 11
let skyline: Float32Array | null = null
/** Per card column, the highest ground within the sun's reach on either side (card row). */
function skylineOf(s: Scene): Float32Array {
  if (skyline) return skyline
  const sil = silhouette(s), out = new Float32Array(144)
  for (let x = 0; x < 144; x++) {
    let y = TOP + ROWS * LAT
    for (let c = Math.max(0, Math.floor((x - 6) / LAT)); c <= Math.min(COLS - 1, Math.ceil((x + 6) / LAT)); c++) y = Math.min(y, TOP + sil[c] * LAT)
    out[x] = y
  }
  return (skyline = out)
}
/** Where the sun is at `u` (0 … 1 across): on an arc over the peak, lifted wherever the mountain comes within SKY_GAP. */
export function sunPoint(s: Scene, u: number): Pt {
  const x = 10 + 124 * u, arc = TOP + 64 - 50 * Math.sqrt(Math.max(0, 1 - ((x - 72) / 66) ** 2))
  return [x, Math.max(TOP + 3, Math.min(arc, skylineOf(s)[Math.round(x)] - SKY_GAP))]
}
/** The sun's track across the sky and the sun on it, always in open sky. */
function sky(s: Scene, phase: number): Layer[] {
  const sun = sunPoint(s, phase), track: Pt[] = []
  for (let u = 0; u <= 1.0001; u += .025) { const q = sunPoint(s, u); if (Math.hypot(q[0] - sun[0], q[1] - sun[1]) > 6) track.push(q) }
  return [layer(T.dots(track, .7), 'faint'), layer(T.dots([sun], 4.2), 'value'), layer(T.dotRing(sun[0], sun[1], 4.8, { spacing: 2.2, size: .7 }), 'idle')]
}

/** The elevation profile under the map, its readout row, and the cursor at the hiker. */
function profile(s: Scene, walk: number): Layer[] {
  const p = s.peak, total = p.dist[p.dist.length - 1], e0 = p.elev[0], e1 = Math.max(...p.elev), top = PY + 9
  const ground: Pt[] = [], walked: Pt[] = [], ahead: Pt[] = [], cur = 1 + Math.round(walk * 71) * 2
  let curTop = PB
  for (let x = 1; x <= 143; x += 2) {
    const e = along(p, ((x - 1) / 142) * total).z, y = Math.round((PB - ((e - e0) / Math.max(1, e1 - e0)) * (PB - top)) / 2) * 2
    if (x === cur) { curTop = y; continue }
    ;(x < cur ? walked : ahead).push([x, y])
    for (let yy = y + 2; yy <= PB; yy += 2) ground.push([x, yy])
  }
  const here = along(p, walk * total).z
  return [
    layer(T.dots(ground, .8), 'faint'), layer(T.dots(ahead, 1.3), 'mid'), layer(T.dots(walked, 1.3), 'idle'),
    layer(T.dots(Array.from({ length: Math.floor((PB - curTop) / 2) + 1 }, (_, j): Pt => [cur, curTop + j * 2]), 1.3), 'value'),
    layer(T.dots(Array.from({ length: Math.floor((curTop - top) / 2) }, (_, j): Pt => [cur, top + j * 2]), .7), 'value'),
    layer(T.text(`${grouped(here)} M`, 1, PY), 'value'),
    layer(T.text(`+${grouped(Math.max(0, here - e0))} M`, 143, PY, { align: 'right' }), 'mid'),
  ]
}

const km = (m: number) => (m / 1000).toFixed(1)
// the readout needs only the heights: it runs in the card's render (aria-valuetext), before the scene's warm-up
const walkText = (v: number) => { const p = heightsOf('fuji'), total = p.dist[p.dist.length - 1]; return `${km(v * total)} of ${km(total)} km, ${grouped(along(p, v * total).z)} m up` }
const sunText = (v: number) => (v < .2 ? 'early morning, sun in the east' : v < .4 ? 'morning sun' : v < .6 ? 'midday sun' : v < .8 ? 'afternoon sun' : 'evening, sun in the west')
const controls: Control[] = [
  { key: 'walk', kind: 'slider', min: 0, max: 1, step: .01, box: PROFILE, label: 'Hiker on the Yoshida Trail', map: x => (x - 1) / 142, valueText: walkText },
  { key: 'sun', kind: 'slider', min: 0, max: 1, step: .02, box: MAP, label: 'Sun', map: x => x / 143, valueText: sunText },
]

/**
 * The warm-up before the first draw (`WidgetPreset.prepare`, #794): the scene's bake (peak relief, projection, sites)
 * in slices of about 4 ms. A draw that comes first finishes it at once, so the frame is the same either way.
 */
export const prepareTrail = (): WarmRunner | undefined => (sceneBuilt() ? undefined : warmSlices(sceneStep, 4))

export const worldTrail: WidgetPreset = {
  id: 'world-trail', name: 'Mountain Trail', label: 'MOUNTAIN TRAIL', group: 'composite', ...tile, animated: true, controls,
  defaults: { walk: -1, sun: -1 }, prepare: prepareTrail,
  credit: [
    { by: ['NASA', 'USGS'], title: 'SRTM 1 arc-second elevation (public domain)', source: 'https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm-1', note: 'the terrain, from the Terrain Tiles open dataset on AWS' },
    { by: ['OpenStreetMap contributors'], title: '© OpenStreetMap contributors (ODbL)', source: 'https://www.openstreetmap.org/copyright', note: 'the Yoshida Trail' },
  ],
  layers: ctx => {
    const s = sceneOf(), still = !!ctx.reducedMotion, t = still ? 0 : ctx.t, { sun, walk } = now(t, ctx.data, still)
    const p = s.peak, total = p.dist[p.dist.length - 1], dots = trailOf(s), h = along(p, walk * total), hiker = onScreen(s, h.x, h.y, h.z)
    skip.fill(0)
    for (const q of dots) clearAround(q.at, 1.6)
    if (hiker) clearAround(hiker, 3.6)
    const out: Layer[] = [terrainLayer(s, sun, t, skip), ...sky(s, sun)]
    out.push(layer(T.dots(dots.filter(q => q.d > walk * total).map(q => q.at), 1.1), 'idle'), layer(T.dots(dots.filter(q => q.d <= walk * total).map(q => q.at), 1.2), 'value'))
    if (hiker) out.push(layer(T.dots([hiker], 3.6), 'active'))
    // the summit's height sits on the name row (the sun crosses the sky right over the summit, so no tick there)
    out.push(layer(T.text(p.data.name, 1, 10), 'value'), layer(T.text(`${grouped(p.data.summitM)} M`, 143, 10, { align: 'right' }), 'idle'))
    out.push(...profile(s, walk))
    out.push(layer(T.text(p.data.trail, 1, 135), 'idle'), layer(T.text(`${km(walk * total)}/${km(total)} KM`, 143, 135, { align: 'right' }), 'mid'))
    const w = ui(ctx, 'walk'), u = ui(ctx, 'sun')
    if (w.focus) out.push(marching(rr(1, PB + 2, 141, 0, 0), clock(w, ctx.t), 0))
    if (u.focus) out.push(marching(rr(1, TOP + ROWS * LAT, 141, 0, 0), clock(u, ctx.t), 0))
    return out
  },
}
