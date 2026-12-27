/**
 * Board — World (#130): live world data on the Earth in dots. The ISS on a dot globe or map with its ground track
 * (wheretheiss.at, `./world-iss.ts`), the past day's M2.5+ earthquakes on a dot map (USGS, `./world-quakes.ts`), and
 * day and night worked out on the device from the clock (below), and Mount Fuji's Yoshida Trail in dot relief
 * (`./world-trail.ts`, #465). The day and night line is shading on every globe and
 * map: land and sea dots step down in tone and size from day through twilight to night. Each card spends the board's
 * one red on the thing it is about: the ISS, the newest quake, the Sun.
 *
 * Cards draw only from `data` (the feeds' fixtures are their defaults, so goldens never touch the network) and the
 * wall clock (frozen in golden runs). The feed cards' footer says LOADING, then LIVE, CACHED or SAMPLE, like the live
 * board's: SAMPLE is the fixture, shown until a feed answers and whenever it can't be reached.
 */
import { partsOf } from '../../engine/astro/calendar'
import { subsolar } from '../../engine/astro/geo'
import { layer, type WidgetPreset } from '../types'
import { liveFooter } from './live-foot'
import { worldIss } from './world-iss'
import { worldQuakes } from './world-quakes'
import { worldStars } from './world-stars'
import { worldTrail } from './world-trail'
import { LAND_CREDIT, T, earth, feeds, landInDaylight, latText, lonText, mapSites, onMap, target, tile, utcNow, type FlatMap } from './world-kit'

export const worldSources = [feeds.iss, feeds.quakes]

// ── 03 DAY AND NIGHT ──────────────────────────────────────────────────────────
const pad2 = (n: number) => String(n).padStart(2, '0')
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** The map stops short of Antarctica, whose lit coast would read as a bar under the map. */
const DMAP: FlatMap = { x0: 1, y0: 16, k: 142 / 360, top: 80, bottom: -58 }
export const worldDayNight: WidgetPreset = {
  id: 'world-daynight', name: 'Day and Night', label: 'DAY AND NIGHT', group: 'composite', ...tile, clock: true,
  credit: [{ by: ['Jean Meeus'], title: 'Astronomical Algorithms', source: 'https://en.wikipedia.org/wiki/Astronomical_Algorithms', note: 'the point under the Sun, from the solar position of chapter 25' }, LAND_CREDIT],
  layers: () => {
    const now = utcNow(), sun = subsolar(now), at = onMap(DMAP, sun.lat, sun.lon), p = partsOf(now)
    const clock = `${pad2(p.hour)}:${pad2(p.minute)}`, lit = Math.round(100 * landInDaylight(sun))
    return [
      ...earth(mapSites(DMAP), sun, [[at[0], at[1], 7.5]]),
      ...target(at, 'active', 6),
      layer(T.big(clock, 1.5, 84, { lattice: 2.2 })),
      layer(T.text('UTC', 4 + T.size(clock)[0] * 2.2, 98), 'idle'),
      layer(T.text(`${DAYS[p.dow]} ${p.day} ${MONTHS[p.month]}`, 143, 84, { align: 'right' }), 'idle'),
      layer(T.text(`${p.year}`, 143, 93, { align: 'right' }), 'mid'),
      layer(T.text(`SUN OVER ${latText(sun.lat)} ${lonText(sun.lon)}`, 1, 110), 'idle'),
      layer(T.text(`${lit}% OF LAND IN DAYLIGHT`, 1, 119), 'mid'),
      ...liveFooter(2, 'NO NETWORK', ['ON DEVICE', 'worked out on this device']),
    ]
  },
}

export { worldIss, worldQuakes, worldStars, worldTrail }
export const worldBoard = [worldIss, worldQuakes, worldDayNight, worldTrail, worldStars]
