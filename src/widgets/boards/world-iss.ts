/**
 * World board, card 01 (#130): the ISS now, from wheretheiss.at every 10 s, with the orbit it flew and the orbit
 * ahead worked out on the device from one fix (`groundTrack`). Two views behind the label row switch: a dot globe
 * that turns toward the ISS in 20° steps, or a flat map that shows a whole orbit either side. Both are lit by the
 * Sun at the card's instant. The ISS is the card's one red.
 */
import type { Control } from '../../engine/context'
import type { Layer, Tone } from '../../engine/types'
import { groundTrack, periodOf, subsolar } from '../../engine/astro/geo'
import { statusName } from '../../data/source'
import { layer, type WidgetPreset } from '../types'
import { LABEL_SWITCH, clock, labelSwitch, marching, rr, ui } from '../dot-controls'
import {
  LAND_CREDIT, T, earth, feedFooter, feeds, globeSites, grouped, latText, lonText, mapSites, onGlobe, onMap, spaced, target, tile, utcNow,
  type FlatMap, type Globe, type Pt,
} from './world-kit'

/** The globe turns in 20° steps toward the ISS, so between steps only the ISS and its track move. */
const STEP = 20
/** The globe shows half an orbit either side; the map a whole one. Track points every 30 s. */
const GLOBE_S = 46 * 60, MAP_S = 93 * 60, TRACK_DT = 30
const VIEWS: [string, string] = ['GLOBE', 'MAP']
const sw = labelSwitch(VIEWS)
const MAP: FlatMap = { x0: 1, y0: 33, k: 142 / 360, top: 80, bottom: -60 }

const controls: Control[] = [{ key: 'view', kind: 'segmented', options: 2, optionLabels: ['Globe', 'Map'], box: sw.box, label: 'View' }]

/** The ground track from `from` to `to` seconds around the fix, placed by `at` (null: out of sight). */
function track(fix: Parameters<typeof groundTrack>[0], from: number, to: number, at: (lat: number, lon: number) => Pt | null): Pt[] {
  const path: (Pt | null)[] = []
  for (let dt = from; dt <= to; dt += TRACK_DT) { const p = groundTrack(fix, dt); path.push(at(p.lat, p.lon)) }
  return spaced(path, 3)
}

export const worldIss: WidgetPreset = {
  id: 'world-iss', name: 'ISS', label: 'ISS NOW', group: 'composite', liveData: true, ...tile, clock: true, controls,
  credit: [{ by: ['wheretheiss.at'], title: 'ISS position from the Where the ISS at? API', source: 'https://wheretheiss.at/w/developer', note: 'data' }, LAND_CREDIT],
  defaults: { ...feeds.iss.fixture, view: 0 }, springKeys: ['issAlt', 'issVel'],
  layers: ctx => {
    const { data } = ctx, sun = subsolar(utcNow()), map = (data.view ?? 0) >= .5
    const fix = { lat: data.issLat, lon: data.issLon, alt: data.issAlt, ascending: data.issAsc !== 0 }
    let sites, place: (lat: number, lon: number) => Pt | null, span: number
    const ring: Layer[] = []
    if (map) {
      sites = mapSites(MAP); place = (lat, lon) => onMap(MAP, lat, lon); span = MAP_S
      // under the map: how long one orbit takes at this height, and how many that makes a day
      const period = periodOf(fix.alt)
      ring.push(layer(T.text(`ORBIT ${Math.round(period / 60)} MIN`, 1, 99), 'mid'), layer(T.text(`${(86_400 / period).toFixed(1)} A DAY`, 143, 99, { align: 'right' }), 'mid'))
    } else {
      const g: Globe = { cx: 72, cy: 70, r: 43, lat0: Math.max(-40, Math.min(40, Math.round(fix.lat / STEP) * STEP)), lon0: Math.round(fix.lon / STEP) * STEP }
      sites = globeSites(g); place = (lat, lon) => onGlobe(g, lat, lon); span = GLOBE_S
      ring.push(layer(T.dotRing(g.cx, g.cy, g.r + 2.4, { spacing: 2.6, size: .7 }), 'faint'))
    }
    const past = track(fix, -span, -TRACK_DT * 4, place), ahead = track(fix, TRACK_DT * 4, span, place)
    const iss = place(fix.lat, fix.lon) ?? [72, 70]
    const marks: [number, number, number][] = [[iss[0], iss[1], 7.5], ...[...past, ...ahead].map(([x, y]): [number, number, number] => [x, y, 1.9])]
    const live = statusName(data.issStatus) === 'live', s = ui(ctx, 'view')
    const names = VIEWS.map((v, i) => layer(T.text(v, sw.xs[i], 0), (i === (map ? 1 : 0) ? 'value' : s.hover ? 'idle' : 'mid') as Tone))
    return [
      ...names,
      ...(s.focus ? [marching(rr(sw.box[0], LABEL_SWITCH.row, sw.box[2] - 1, 0, 0), clock(s, ctx.t), 0)] : []),
      ...ring,
      ...earth(sites, sun, marks),
      layer(T.dots(past, 1.3), 'idle'), layer(T.dots(ahead, 1), 'mid'),
      ...target(iss, 'active'),
      layer(T.text(data.issSun ? 'IN SUNLIGHT' : 'IN SHADOW', 1, 14), 'idle'),
      layer(T.text(`${grouped(data.issVel)} KM/H`, 143, 14, { align: 'right' }), 'mid'),
      layer(T.big(`${latText(fix.lat)} ${lonText(fix.lon)}`, 1.5, 118, { lattice: 1.15 }), live ? 'value' : 'idle'),
      layer(T.big(`${Math.round(data.issAlt)} KM`, 142.5, 118, { lattice: 1.15, align: 'right' }), 'idle'),
      ...feedFooter(data.issStatus, data.issWait, 'WHERETHEISS.AT'),
    ]
  },
}
