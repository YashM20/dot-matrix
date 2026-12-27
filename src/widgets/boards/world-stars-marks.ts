/**
 * WORLD · PLANISPHERE (#914): one frame's layers over the raster (`./world-stars-paint.ts`): the stars in the window
 * sized by magnitude, the stick figures as dotted lines, the date ring turning with the disc, the hour ring fixed on
 * the cover with the now mark (the card's one red), the time and date printed on the cover, and a tapped star's name.
 */
import { lst } from '../../engine/astro/sky'
import { DAY, MINUTE, partsOf } from '../../engine/astro/calendar'
import { cosD, sinD } from '../../engine/astro/moon'
import type { Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor } from '../types'
import { K, kindAt, paint, ready, type Box, type PaintFrame } from './world-stars-paint'
import { CX, CY, R, RC, RD, figures, radiusOf, spanOf, stars, type Place } from './world-stars-sky'

export const T = layoutFor(TILE)
type Pt = [number, number]
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const pad2 = (n: number) => String(n).padStart(2, '0')
/** Sites as given: `T.dots` drops a site too close to the last one, and close stars (Orion's belt) must all stay. */
const ONE = () => 1
const sites = (pts: Pt[], size: number) => ({ field: ONE, sites: pts, size })

/** Star sizes and tones by magnitude: a site per star, bigger and whiter as it gets brighter. */
export const CLASSES: readonly { max: number; size: number; tone: Tone }[] = [
  { max: .5, size: 2.5, tone: 'value' },
  { max: 1.3, size: 2, tone: 'value' },
  { max: 2, size: 1.6, tone: 'value' },
  { max: 2.6, size: 1.3, tone: 'idle' },
  { max: 3.3, size: 1.05, tone: 'idle' },
  { max: 99, size: .85, tone: 'mid' },
]
export const classOf = (mag: number) => CLASSES.findIndex(c => mag < c.max)

/** What a frame shows. */
export interface Model {
  p: Place
  /** The instant shown and the real now (ms). */
  shown: number; now: number
  /** The offset in force (minutes east) and daylight saving's share of it (hours). */
  offset: number; dst: number
  /** The star picked (index) or −1; the keyboard cursor (card cells) or null. */
  pick: number; cursor: Pt | null
}
/** A star in the window this frame: its index and card point. */
export interface Drawn { i: number; x: number; y: number }

/** Card point at hour angle `H` (degrees, positive west) and radius `r`. */
const polar = (p: Place, H: number, r: number): Pt => [CX + (p.south ? -1 : 1) * r * sinD(H), CY + r * cosD(H)]
/** A 5 × 7 label centred on a card point, on whole cells: its text layer and the box it clears. */
function label(s: string, at: Pt, tone: Tone, knock: Box[], margin = 1): Layer {
  const [w, h] = T.size(s), x = Math.round(at[0] - w / 2), y = Math.round(at[1] - h / 2)
  knock.push([x - margin, y - margin, x + w - 1 + margin, y + h - 1 + margin])
  return layer(T.text(s, x, y), tone)
}
/** How far a w × h box reaches along the unit direction (sx, sy) from its centre. */
const reach = (w: number, h: number, sx: number, sy: number) => (w / 2) * Math.abs(sx) + (h / 2) * Math.abs(sy)

/** The right ascension (hours) under each day's standard-time midnight of year `y`, cached: the date ring's ticks. */
const ringYears = new Map<string, Float64Array>()
function dayRA(p: Place, y: number): Float64Array {
  const key = `${y},${p.lon},${p.std}`
  let out = ringYears.get(key)
  if (out) return out
  const n = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / DAY
  out = new Float64Array(n)
  for (let d = 0; d < n; d++) out[d] = lst(Date.UTC(y, 0, 1 + d) - p.std * MINUTE, p.lon)
  if (ringYears.size > 4) ringYears.clear()
  ringYears.set(key, out)
  return out
}

/** The frame's layers, and the stars it drew (for taps). */
export function frameLayers(m: Model): { layers: Layer[]; drawn: Drawn[] } {
  ready()
  const p = m.p, st = lst(m.shown, p.lon), stDeg = st * 15, all = stars(), knock: Box[] = [], top: Layer[] = []
  // the cover's letters and numbers, each with its box in `boxes` (a star's name makes them step aside)
  const boxes: Box[] = [], print = (s: string, at: Pt, tone: Tone, to: Box[], margin = 1) => { top.push(label(s, at, tone, to, margin)); boxes.push(to[to.length - 1]) }
  // ── the compass: N (S in the south) on the cover over the window, the other three on the horizon inside it, where
  // no star or line is drawn under them ──
  const east = radiusOf(p, 0), north = p.south ? ['S', 'N'] : ['N', 'S'], winTop = CY - (R * Math.abs(p.lat)) / spanOf(p)
  const mx = p.south ? -1 : 1, inside: Box[] = []
  print(north[0], [CX, winTop - 4.5], 'idle', knock)
  print(north[1], [CX, CY + R - 5.5], 'mid', inside, 0)
  print('E', [CX - mx * (east - 4.5), CY], 'mid', inside, 0)
  print('W', [CX + mx * (east - 4.5), CY], 'mid', inside, 0)
  knock.push(...inside)
  const clear = (x: number, y: number) => kindAt(x, y) === K.Sky && !inside.some(([x0, y0, x1, y1]) => x > x0 - 1.5 && x < x1 + 1.5 && y > y0 - 1.5 && y < y1 + 1.5)

  // ── the stars: in the window, by magnitude class ──
  const drawn: Drawn[] = [], spikes: Pt[] = [], bySite: Pt[][] = CLASSES.map(() => []), glows: PaintFrame['glows'] = [], at = new Map<number, Pt>()
  const sl = sinD(p.lat), cl = cosD(p.lat)
  for (let i = 0; i < all.length; i++) {
    const s = all[i], H = stDeg - s.ra * 15, cH = cosD(H)
    if (sl * s.sd + cl * s.cd * cH <= 0) continue
    const r = radiusOf(p, s.dec), x = CX + (p.south ? -1 : 1) * r * sinD(H), y = CY + r * cH
    if (!clear(x, y)) continue
    const c = classOf(s.mag)
    bySite[c].push([x, y]); drawn.push({ i, x, y }); at.set(i, [x, y])
    if (s.mag < 1.3) glows.push({ x, y, reach: 3.6 - .8 * Math.max(-1, s.mag), v: .25 })
    // the very brightest twinkle: four short spikes
    if (s.mag < .6) for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) spikes.push([x + ox * 2.6, y + oy * 2.6])
  }
  // ── the figures: dotted lines between their stars, stopping short of each ──
  const lines: Pt[] = []
  for (const chain of figures()) for (let k = 1; k < chain.length; k++) {
    const a = at.get(chain[k - 1]), b = at.get(chain[k])
    if (!a || !b) continue
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ga = CLASSES[classOf(all[chain[k - 1]].mag)].size / 2 + .9, gb = CLASSES[classOf(all[chain[k]].mag)].size / 2 + .9
    if (len - ga - gb < .5) continue
    const n = Math.max(0, Math.round((len - ga - gb) / 1.5)), step = n ? (len - ga - gb) / n : 0
    for (let j = 0; j <= n; j++) {
      const d = ga + j * step, x = a[0] + ((b[0] - a[0]) * d) / len, y = a[1] + ((b[1] - a[1]) * d) / len
      if (clear(x, y)) lines.push([x, y])
    }
  }

  // ── the date ring on the disc's rim: a tick on the 1st (long), the 10th and the 20th, the month's letter mid-month ──
  const wall = m.shown + m.offset * MINUTE, w = partsOf(wall), ra = dayRA(p, w.year)
  const minor: Pt[] = [], major: Pt[] = []
  let doy = 0
  for (let mo = 0; mo < 12; mo++) {
    const len = (Date.UTC(w.year, mo + 1, 1) - Date.UTC(w.year, mo, 1)) / DAY
    for (const d of [1, 10, 20]) {
      const H = stDeg - ra[doy + d - 1] * 15
      if (d === 1) major.push(polar(p, H, RC + .9), polar(p, H, RC + 2.1))
      else minor.push(polar(p, H, RC + .9))
    }
    const H = stDeg - ra[doy + 14] * 15, sx = (p.south ? -1 : 1) * sinD(H), sy = cosD(H)
    print('JFMAMJJASOND'[mo], polar(p, H, RD - 1.2 - reach(5, 7, sx, sy)), 'idle', knock, 0)
    doy += len
  }
  // the date shown: its tick lit
  const today = Math.round((Date.UTC(w.year, w.month, w.day) - Date.UTC(w.year, 0, 1)) / DAY), Ht = stDeg - ra[today] * 15
  const todayTick = [polar(p, Ht, RC + .9), polar(p, Ht, RC + 2.1), polar(p, Ht, RC + 3.3)]

  // ── the hour ring on the cover: a tick an hour, a longer one and a number every three; daylight saving moves the numbers ──
  const hourMinor: Pt[] = [], hourMajor: Pt[] = []
  for (let h = 0; h < 24; h++) {
    const H = (h - m.dst) * 15
    if (h % 3) { hourMinor.push(polar(p, H, RC - 2)); continue }
    hourMajor.push(polar(p, H, RC - 2), polar(p, H, RC - 3.1))
    // a number where the cover is wide enough round the window: none from 21 to 3, where the window nears the edge
    const s = String(h), [tw, th] = T.size(s), sx = (p.south ? -1 : 1) * sinD(H), sy = cosD(H)
    if (cosD(H) < .5) print(s, polar(p, H, RC - 4 - reach(tw, th, sx, sy)), 'idle', knock)
  }
  // the now mark: the card's one red, from the hour ring across the cover's edge to the date; where the shown time sits
  // on the ring when the visitor has turned the disc away from now
  const nowH = stdHoursDeg(p, m.now), shownH = stdHoursDeg(p, m.shown)
  const mark = (H: number): Pt[] => [RC - 3.4, RC - 2.2, RC - 1, RC + .2, RC + 1.4].map(r => polar(p, H, r))
  const away = Math.abs(m.shown - m.now) >= MINUTE

  // ── the time and date printed on the cover ──
  const clock = `${pad2(w.hour)}:${pad2(w.minute)}`, date = `${w.day} ${MONTHS[w.month]}`
  const time = T.big(clock, CX, 35, { lattice: 1.5, align: 'center' }), [cw, chh] = T.bigSize(clock, { lattice: 1.5 })
  knock.push([Math.floor(CX - cw / 2) - 1, 34, Math.ceil(CX + cw / 2), 35 + Math.ceil(chh)])
  const dateLayer = label(date, [CX, 51.5], 'idle', knock)

  // ── a picked star: a ring round it and its name above (or below, near the window's top), on a clear plate: no star,
  // line, tick or letter shows through the type ──
  const plate: Box[] = []
  const off = (pts: Pt[], pad = 1) => (plate.length ? pts.filter(([x, y]) => !plate.some(([x0, y0, x1, y1]) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad)) : pts)
  if (m.pick >= 0 && at.has(m.pick)) {
    const s = all[m.pick], [x, y] = at.get(m.pick)!, ring = CLASSES[classOf(s.mag)].size / 2 + 2.2, n = Math.max(8, Math.round((2 * Math.PI * ring) / 1.6))
    top.push(layer(T.dots(Array.from({ length: n }, (_, k) => [x + ring * Math.cos((2 * Math.PI * k) / n), y + ring * Math.sin((2 * Math.PI * k) / n)] as Pt), .7), 'idle'))
    const lines2 = s.name.includes(' ') && s.name.length > 12 ? [s.name] : [s.name, s.con]
    const up = y - ring - 9 * lines2.length > winTop, names: Layer[] = []
    lines2.forEach((txt, k) => {
      const [tw] = T.size(txt), cx = Math.min(141 - tw / 2, Math.max(2 + tw / 2, x)), cy = up ? y - ring - 5 - 9 * (lines2.length - 1 - k) : y + ring + 5 + 9 * k
      names.push(label(txt, [cx, cy], k ? 'idle' : 'value', plate))
    })
    // the letters and numbers under the plate step aside for the name
    const hit = (b: Box) => plate.some(p => b[0] <= p[2] && b[2] >= p[0] && b[1] <= p[3] && b[3] >= p[1])
    top.splice(0, top.length, ...top.filter((_, k) => k >= boxes.length || !hit(boxes[k])), ...names)
    knock.push(...plate)
  }
  if (m.cursor) {
    const [x, y] = m.cursor
    top.push(layer(T.dots([[x - 3, y], [x + 3, y], [x, y - 3], [x, y + 3]], .8), 'idle'))
  }

  const raster = paint({ lstDeg: stDeg, glows, knock })
  return {
    drawn,
    layers: [
      raster,
      layer(T.dots(off(lines), .7, undefined, .9), 'idle'),
      layer(sites(off(spikes), .6), 'idle'),
      ...CLASSES.map((c, k) => layer(sites(off(bySite[k], 1 + c.size / 2), c.size), c.tone)),
      layer(T.dots(off(minor), .7), 'mid'), layer(T.dots(off(major), .8), 'idle'), layer(T.dots(off(todayTick), .9), 'value'),
      layer(T.dots(off(hourMinor), .7), 'mid'), layer(T.dots(off(hourMajor), .8), 'idle'),
      ...top,
      layer(time, 'value'), dateLayer,
      ...(away ? [layer(sites(mark(shownH), 1.1), 'value')] : []),
      layer(sites(mark(nowH), 1.4), 'active'),
    ],
  }
}
/** Hours since standard midnight at instant `utc`, as an hour angle on the ring (degrees). */
const stdHoursDeg = (p: Place, utc: number) => (((((utc + p.std * MINUTE) % DAY) + DAY) % DAY) / DAY) * 360
