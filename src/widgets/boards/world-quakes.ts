/**
 * World board, card 02 (#130): the past day's M2.5+ earthquakes from the USGS feed (every 5 minutes) on a flat dot
 * map, each sized by magnitude. The newest is the card's one red. The readout under the map shows one quake: the
 * newest, or the one picked by a tap or hover on the map (nearest quake) or by the arrow keys (newest to oldest).
 * The two rows under it are the quakes that came before it.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { statusName, type Data } from '../../data/source'
import { fit, textOf } from '../../data/text'
import { QUAKE_ROWS, QUAKES_SHOWN, splitPlace } from '../../data/world'
import { layer, type WidgetPreset } from '../types'
import { clock, marching, rr, ui } from '../dot-controls'
import { LAND_CREDIT, T, earth, feedFooter, feeds, mapSites, onMap, target, tile, utcNow, type FlatMap, type Pt } from './world-kit'

export const QMAP: FlatMap = { x0: 1, y0: 23, k: 142 / 360, top: 80, bottom: -62 }
const BOX: [number, number, number, number] = [0, 21, 144, Math.ceil((QMAP.top - QMAP.bottom) * QMAP.k) + 4]
const quakeSize = (mag: number) => Math.max(1.3, Math.min(4.8, 1.3 + (mag - 2.5) * .8))
const magText = (m: number) => `M${m.toFixed(1)}`
/** "19 MIN", "3 H" from seconds ago; a time a little ahead of the clock reads as now. */
const ago = (s: number) => (s < 60 ? 'NOW' : s < 3600 ? `${Math.floor(s / 60)} MIN` : `${Math.floor(s / 3600)} H`)
/** `s` cut to fit between column `x` and a right-aligned `right` on the same row, with a 2-glyph gap. */
const fitBefore = (s: string, x: number, right: string) => fit(s, Math.max(3, Math.floor((143 - T.size(right)[0] - x) / 6) - 2))

/** How many quakes `data` holds (index 0 is the newest). */
const countOf = (data: Data) => { let n = 0; while (n < QUAKES_SHOWN && (data[`qMag${n}`] ?? -9) > -9) n++; return n }
/** The quake nearest a point on the map, within 12 cells; -1 when none is that close. */
function nearest(data: Data, x: number, y: number): number {
  let best = -1, d2 = 144
  for (let i = 0, n = countOf(data); i < n; i++) {
    const [qx, qy] = onMap(QMAP, data[`qLat${i}`], data[`qLon${i}`]), d = (qx - x) ** 2 + (qy - y) ** 2
    if (d < d2) { d2 = d; best = i }
  }
  return best
}
const say = (data: Data, i: number) => {
  const n = countOf(data)
  if (!n) return 'no earthquakes in the past day'
  const k = Math.min(i, n - 1), place = textOf(data[`qPlace${k}`]) || 'unnamed place'
  return `${magText(data[`qMag${k}`])}, ${place}, ${Math.round(data[`qDepth${k}`])} km deep, ${ago(utcNow() / 1000 - data[`qAt${k}`]).toLowerCase()} ago`
}

const controls: Control[] = [{
  key: 'pick', kind: 'slider', min: 0, max: QUAKES_SHOWN - 1, step: 1, box: BOX, label: 'Earthquake',
  // a tap picks the nearest quake on the map; the positions are the feed's, the same data the card draws
  map: (x, y, v) => { const i = nearest(feeds.quakes.snapshot().data, x, y); return i < 0 ? v : i },
  valueText: (v, data) => say(data, Math.round(v)),
}]

export const worldQuakes: WidgetPreset = {
  id: 'world-quakes', name: 'Earthquakes', label: 'EARTHQUAKES', group: 'scatter', liveData: true, ...tile, clock: true, controls,
  credit: [{ by: ['USGS'], title: 'Earthquake data from the U.S. Geological Survey (public domain)', source: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php', note: 'data' }, LAND_CREDIT],
  defaults: { ...feeds.quakes.fixture, pick: 0 }, springKeys: ['qCount'],
  layers: ctx => {
    const { data } = ctx, n = countOf(data), now = utcNow() / 1000
    // hovering the map previews the nearest quake without a tap
    const p = ctx.pointers?.find(q => !q.up && q.inside && q.y >= BOX[1] && q.y <= BOX[1] + BOX[3]), hovered = p ? nearest(data, p.x, p.y) : -1
    const pick = n ? Math.min(n - 1, Math.max(0, hovered >= 0 ? hovered : Math.round(data.pick ?? 0))) : -1
    const at = (i: number): Pt => onMap(QMAP, data[`qLat${i}`], data[`qLon${i}`])
    const marks: [number, number, number][] = []
    for (let i = 0; i < n; i++) { const [x, y] = at(i); marks.push([x, y, i === 0 || i === pick ? 7.5 : quakeSize(data[`qMag${i}`]) / 2 + 1.3]) }
    const dots: Layer[] = []
    for (let i = n - 1; i >= 1; i--) if (i !== pick) { const m = data[`qMag${i}`]; dots.push(layer(T.dots([at(i)], quakeSize(m)), m >= 4 ? 'value' : 'idle')) }
    const row = (i: number) => {
      const [name, region] = splitPlace(textOf(data[`qPlace${i}`]) || 'UNNAMED')
      return { mag: magText(data[`qMag${i}`]), name, region, age: ago(now - data[`qAt${i}`]) }
    }
    const out: Layer[] = [
      layer(T.text(`${Math.round(data.qCount)} IN 24 H`, 1, 14), 'idle'),
      layer(T.text(`MAX ${magText(data.qMax)}`, 143, 14, { align: 'right' }), 'mid'),
      ...earth(mapSites(QMAP), null, marks),
      ...dots,
      ...(n ? target(at(0), 'active', 6) : []),
      ...(pick > 0 ? target(at(pick), 'value', 6, 'idle') : []),
    ]
    if (pick < 0) out.push(layer(T.big('A QUIET DAY', 1.5, 85, { lattice: 1.3 }), 'idle'))
    else {
      const r = row(pick), live = statusName(data.qStatus) === 'live'
      out.push(
        layer(T.big(r.mag, 1.5, 84, { lattice: 1.3 }), live ? 'value' : 'idle'),
        layer(T.text(fit(r.name, 17), 38, 85), 'value'),
        layer(T.text(fitBefore(r.region, 38, r.age), 38, 95), 'idle'),
        layer(T.text(r.age, 143, 95, { align: 'right' }), 'mid'),
      )
      for (let k = 1; k < QUAKE_ROWS && pick + k < n; k++) {
        const q = row(pick + k), y = 98 + k * 10
        out.push(layer(T.text(q.mag, 1, y), 'idle'), layer(T.text(fitBefore(q.region, 28, q.age), 28, y), 'mid'), layer(T.text(q.age, 143, y, { align: 'right' }), 'mid'))
      }
    }
    const s = ui(ctx, 'pick')
    // focus: a marching line under the map (an outline would crowd the count row above it)
    if (s.focus) out.push(marching(rr(1, QMAP.y0 + (QMAP.top - QMAP.bottom) * QMAP.k + 1.5, 141, 0, 0), clock(s, ctx.t), 0))
    out.push(...feedFooter(data.qStatus, data.qWait, 'USGS'))
    return out
  },
}
