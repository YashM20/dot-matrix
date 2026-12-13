/**
 * Board 1 — DOT/480 OLED micro interface system (public/images/henry-example-interface-system.png).
 * TILE cards (144×144): 5×7 labels and captions on the card pitch, the clock faces in the sheet's
 * 6×8 numeral font as single big dots, rings/arcs/sliders as evenly spaced dot sites, and the small
 * line icons (transport, settings glyphs, camera buttons) as 1-dot strokes on the card pitch.
 */
import { glyph } from '../../engine/fields/bitmapFont'
import { hash01 } from '../../engine/math'
import { decodeText, splitFlapCells, type FlapCell } from '../../engine/motion/text'
import type { Control } from '../../engine/context'
import { LIVE_DOT, TAU, TILE, bounded, combine, asLabel, layer, layoutFor, tileStyle, type LatticeField, type WidgetContext, type WidgetPreset } from '../types'
import { PRESS, marching, rr, ui, type UiState } from './components-kit'
import { scrubber, switchKnob, switchKnobSize, switchTrack, transportGlyph, type ScrubSpec } from '../dot-controls'
import { numberBoard } from '../numbered'

const T = layoutFor(TILE)
type Pt = [number, number]
/** Small secondary lines ("MAY 20 TUE", "CLOUDY") sit a hair above the label pitch. */
const SMALL = { lattice: 1.1 }
const tile = { chrome: 'dots', grid: TILE, style: tileStyle } as const

// ── local helpers ───────────────────────────────────────────────────────────
/** The sheet's numeral face: 6×8, one-dot strokes (clock, timer, temperature). */
const NUM: Record<string, string[]> = {
  '0': ['.####.', '#....#', '#....#', '#....#', '#....#', '#....#', '#....#', '.####.'],
  '1': ['..#...', '.##...', '..#...', '..#...', '..#...', '..#...', '..#...', '.###..'],
  '2': ['.####.', '#....#', '.....#', '....#.', '...#..', '..#...', '.#....', '######'],
  '3': ['.####.', '#....#', '.....#', '..###.', '.....#', '.....#', '#....#', '.####.'],
  '4': ['...#..', '..##..', '.#.#..', '#..#..', '#..#..', '#####.', '...#..', '...#..'],
  '5': ['######', '#.....', '#.....', '#####.', '.....#', '.....#', '#....#', '.####.'],
  '6': ['..###.', '.#....', '#.....', '#####.', '#....#', '#....#', '#....#', '.####.'],
  '7': ['######', '.....#', '....#.', '...#..', '..#...', '..#...', '..#...', '..#...'],
  '8': ['.####.', '#....#', '#....#', '.####.', '#....#', '#....#', '#....#', '.####.'],
  '9': ['.####.', '#....#', '#....#', '#....#', '.#####', '.....#', '....#.', '.###..'],
  ':': ['...', '...', '.#.', '...', '...', '.#.', '...', '...'],
  '°': ['.##.', '#..#', '#..#', '.##.', '....', '....', '....', '....'],
  ' ': ['...', '...', '...', '...', '...', '...', '...', '...'],
}
const bitsOf = (ch: string) => NUM[ch] ?? glyph(ch).map(row => row.map(b => (b ? '#' : '.')).join(''))
/** `dotText` / `flapText` layout: `px`/`py` cells between dots, `gap` blank columns between glyphs, `font` the glyph rows (default the 6×8 numerals). */
export interface DotTextOptions { px: number; py?: number; size: number; gap?: number; font?: (ch: string) => string[] }
/**
 * Text as explicit dot sites: `px`/`py` cells between dots, `size` = dot size. Unlike a lattice
 * layer this keeps the reference's dot-to-gap ratio (big dots with clear air between them).
 */
export function dotText(str: string, x: number, y: number, o: DotTextOptions & { align?: 'left' | 'center' | 'right' }): LatticeField {
  const { px, py = px, size, gap = 1, font = bitsOf } = o, chars = [...str].map(ch => font(ch))
  const cols = chars.reduce((n, g) => n + g[0].length, 0) + gap * (chars.length - 1), w = (cols - 1) * px
  let cx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x
  const sites: Pt[] = []
  for (const g of chars) {
    g.forEach((row, r) => [...row].forEach((b, c) => { if (b === '#') sites.push([cx + c * px, y + r * py]) }))
    cx += (g[0].length + gap) * px
  }
  return T.dots(sites, size, str)
}
/**
 * Split-flap text as dot sites: like `dotText`, but a column mid-flip shows the new top half and
 * the old bottom half, with the flap folding about the glyph's middle — its rows squeeze toward
 * the hinge by |cos(πφ)| (old top half falling, then new bottom half landing) and hide whatever it
 * covers. Returns `[faces, flap]`; the flap dims while it is steep, so the fold reads as depth.
 */
export function flapText(cells: FlapCell[], x: number, y: number, o: DotTextOptions): [LatticeField, LatticeField] {
  const { px, py = px, size, gap = 1, font = bitsOf } = o
  const faces: Pt[] = [], flap: Pt[] = []
  let cx = x
  for (const { from, to, phase } of cells) {
    const a = font(from), b = font(to), rows = b.length, hinge = y + ((rows - 1) / 2) * py
    const fold = Math.abs(Math.cos(Math.PI * phase)), reach = (rows / 2) * py * fold
    b.forEach((row, r) => [...row].forEach((bit, c) => {
      const top = r < rows / 2, sy = y + r * py, sx = cx + c * px
      if (phase >= 1) { if (bit === '#') faces.push([sx, sy]); return }
      // behind the flap: new top half (uncovered as the flap falls), old bottom half (until it lands)
      const face = top ? bit : a[r]?.[c]
      const covered = top ? phase < .5 && sy > hinge - reach : phase >= .5 && sy < hinge + reach
      if (face === '#' && !covered) faces.push([sx, sy])
      // the flap: old top half folding down (φ < ½), then the new bottom half unfolding (φ ≥ ½)
      const flapBit = phase < .5 ? (top ? a[r]?.[c] : '.') : (top ? '.' : bit)
      if (flapBit === '#') (fold > .8 ? faces : flap).push([sx, hinge + (sy - hinge) * fold])
    }))
    cx += (b[0].length + gap) * px
  }
  return [T.dots(faces, size, cells.map(c => c.to).join('')), T.dots(flap, size)]
}
const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)
const segDist = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => {
  const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay))
}
const cellOf = (u: number) => Math.round(u * 143)
/** Icon strokes as fine dot sites (about one card pitch apart), so curves stay round at icon size. */
const STROKE = 1.05
const linePts = (x: number, y: number, pts: Pt[]): Pt[] => pts.slice(1).flatMap(([bx, by], i) => {
  const [ax, ay] = pts[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / STROKE))
  return Array.from({ length: n + 1 }, (_, k): Pt => [x + ax + ((bx - ax) * k) / n, y + ay + ((by - ay) * k) / n])
})
const arcPts = (cx: number, cy: number, r: number, start = 0, sweep = TAU): Pt[] => {
  const full = sweep >= TAU - 1e-9, n = Math.max(3, Math.round((sweep * r) / STROKE))
  return Array.from({ length: full ? n : n + 1 }, (_, k): Pt => { const a = start + (sweep * k) / n; return [cx + r * Math.sin(a), cy - r * Math.cos(a)] })
}
const icon = (...parts: Pt[][]) => {
  const out: Pt[] = []
  for (const p of parts.flat()) if (!out.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < .7)) out.push(p)
  return T.dots(out, .85)
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DAYS3 = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const dateNow = () => { const d = new Date(); return `${MONTHS[d.getMonth()]} ${d.getDate()} ${DAYS3[d.getDay()]}` }

// ── 01 HOME ─────────────────────────────────────────────────────────────────
export const homeClock: WidgetPreset = {
  id: 'home-clock', name: 'Home', label: 'HOME', numbered: true, group: 'text', live: true, clock: true, burst: 1.2, ...tile,
  defaults: { battery: 0.78 },
  layers: ({ data, since }) => {
    // battery gauge: 27 dots on a half ring, 9 o'clock → 3 o'clock; charged run white, the rest dim
    const n = 27, lit = Math.round(data.battery * n), gauge = Array.from({ length: n }, (_, i): Pt => {
      const a = -Math.PI / 2 + (Math.PI * i) / (n - 1)
      return [100 + 32 * Math.sin(a), 129.5 - 32 * Math.cos(a)]
    })
    // on the minute the changed digits flip, split-flap style, one column after another
    const now = new Date(), digits = { px: 4.3, py: 4.8, size: 4.7 }
    const [faces, flap] = since === undefined ? [dotText(hhmm(now), 3, 35.5, digits)]
      : flapText(splitFlapCells(hhmm(new Date(+now - 60_000)), hhmm(now), since, { flip: .32, stagger: .12 }), 3, 35.5, digits)
    return [
      layer(faces),
      ...(flap ? [layer(flap, 'mid')] : []),
      layer(T.big(dateNow(), 4, 86, SMALL), 'idle'),
      layer(T.big(`${Math.round(data.battery * 100)}%`, 4, 124, { lattice: 2 })),
      layer(T.dots(gauge.slice(lit), 3.3), 'mid'),
      layer(T.dots(gauge.slice(0, lit), 3.3)),
    ]
  },
}

// ── 02 MUSIC ────────────────────────────────────────────────────────────────
// Album art: a scan-lined disc with a hole, a mountain ridge and a stippled slope.
const DISC: [number, number, number] = [71, 56, 35]
const cover = bounded((u: number, v: number) => {
  const x = cellOf(u), y = cellOf(v), [cx, cy, r] = DISC
  if (Math.hypot(x - cx, y - cy) > r || Math.hypot(x - 71.5, y - 49.5) < 9) return 0
  // L1: the long bright diagonal; L2: the ridge from the hole; L3: the shadow edge under the stripes
  if (segDist(64, 90, 105, 52, x, y) < .6 || segDist(80, 58, 104, 69, x, y) < .6) return 0
  const belowL1 = side(64, 90, 105, 52, x, y) > 0
  if (belowL1) return hash01(x, y) < .45 ? .5 : 0
  const shadow = x >= 80 ? y > 58 + (x - 80) * (11 / 24) : side(80, 58, 55, 86, x, y) < 0 && y > 58
  if (shadow) return x === 80 && y < 75 ? .3 : 0
  if (y % 2) return 0
  // stripes: brighter toward the bottom, like a sunset graded across the scan lines
  return .55 + .4 * ((y - cy + r) / (2 * r))
}, DISC[0] - DISC[2], DISC[1] - DISC[2], DISC[0] + DISC[2], DISC[1] + DISC[2])

const ridge = combine(...[[64, 90, 105, 52], [80, 58, 104, 69]].map(([ax, ay, bx, by]) => bounded((u: number, v: number) => (segDist(ax, ay, bx, by, cellOf(u), cellOf(v)) < .6 ? 1 : 0), ax, Math.min(ay, by), bx, Math.max(ay, by))))
/** Transport glyphs as hex-packed dots: bar + two arrowheads (prev), mirrored for next. */
const TRANSPORT = { k: 2, n: 5, y: 127.25 }
const transport = (bar: number, dir: 1 | -1): LatticeField => {
  const { k, n, y } = TRANSPORT, d = dir > 0 ? 'left' : 'right', run = ((n - 1) * k * Math.sqrt(3)) / 2, tip = bar + dir * k
  const a = transportGlyph(dir > 0 ? 'prev' : 'next', tip, y, n, k), b = T.dotTri(tip + dir * (run + k), y, n, { k, dir: d })
  return { ...a, sites: [...a.sites!, ...b.sites!] }
}
/** The scrubber: the shared site index with a knob gap (#360) in the sheet's fine dots, brighter behind the red knob. */
const SCRUB: ScrubSpec = { x0: 2, x1: 141, y: 141, spacing: 1.65, size: [.9, .7], knob: 5, gap: 3 }
export const music: WidgetPreset = {
  id: 'music', name: 'Music', numbered: true, group: 'photo', ...tile,
  defaults: { position: 0.44 }, springKeys: ['position'],
  layers: ({ data }) => {
    return [
      layer(cover), layer(ridge),
      layer(T.big('DAYLIGHT', 71.5, 100, { lattice: 1.4, align: 'center' })),
      layer(transport(9.5, 1)), layer(transportGlyph('play', 76, 127.25, 6)), layer(transport(133.5, -1)),
      ...scrubber(SCRUB, data.position, ['value', 'mid', 'active']),
    ]
  },
}

// ── 03 TIMER ────────────────────────────────────────────────────────────────
export const timer: WidgetPreset = {
  id: 'timer', name: 'Timer', numbered: true, group: 'polar', ...tile,
  defaults: { progress: 0.38 }, springKeys: ['progress'],
  layers: ({ data }) => {
    const ring = { spacing: (TAU * 60) / 104, size: 3.1 }
    return [
      layer(T.dotRing(72, 76, 60, ring), 'mid'),
      layer(T.dotRing(72, 76, 60, { ...ring, sweep: TAU * data.progress }), 'active'),
      layer(dotText('12:48', 72, 60, { px: 2.9, py: 3.4, size: 3.2, align: 'center' })),
      layer(T.dotRing(72, 117, 14.5, { spacing: 1.8, size: .75 })),
      // stop: a full 5 × 5 square of big dots, corners kept, so it reads as stop and not as a round record button
      layer(transportGlyph('stop', 72, 117, 5, 2), 'active'),
    ]
  },
}

// ── 04 WEATHER ──────────────────────────────────────────────────────────────
// Cloud outline: three lobes over a flat base, traced as evenly spaced dots.
const LOBES: [number, number, number][] = [[91, 66.5, 11.5], [106, 57.5, 14], [127, 66.5, 11.5]]
const BASE = 78, SP = 3.6, LIFT = 1.3
const inCloud = (x: number, y: number, skip: number) => LOBES.some(([cx, cy, r], i) => i !== skip && Math.hypot(x - cx, y - cy) < r - .8) || (x > 91.5 && x < 126.5 && y > 60 && y < BASE - .8)
const cloudSites: Pt[] = [
  ...LOBES.flatMap(([cx, cy, r], i) => {
    const n = Math.round((TAU * r) / SP)
    return Array.from({ length: n }, (_, k): Pt => [cx + r * Math.sin((k / n) * TAU), cy - r * Math.cos((k / n) * TAU)]).filter(([x, y]) => y <= BASE + .1 && !inCloud(x, y, i))
  }),
  ...Array.from({ length: 10 }, (_, k): Pt => [91 + 4 + k * SP, BASE]),
].map(([x, y]): Pt => [x, BASE - (BASE - y) * LIFT]) // the sheet's cloud is taller than round lobes
/** Cities the card cycles through (same-length strings so the decode never reflows). */
const CITIES = [['TOKYO', '24', 'H 26° / L 18°'], ['OSAKA', '22', 'H 25° / L 17°'], ['KYOTO', '21', 'H 24° / L 16°']]
const CITY_S = 6
/** City `k` of the cycle at time `t`, decoding in from the previous one (t < CITY_S = the static Tokyo frame). */
const weatherAt = (t: number) => {
  const k = Math.floor(Math.max(0, t) / CITY_S), tau = t - k * CITY_S, next = CITIES[k % 3]
  if (k === 0) return next
  const prev = CITIES[(k - 1) % 3]
  return next.map((s, i) => decodeText(prev[i], s, tau, { seed: i + 1 }))
}
export const weather: WidgetPreset = {
  id: 'weather', name: 'Weather', label: 'WEATHER', numbered: true, group: 'icon', animated: true, ...tile,
  layers: ({ t }) => {
    const [city, temp, range] = weatherAt(t)
    return [
      layer(T.big(city, 1.5, 29, { lattice: 1.35 }), 'idle'),
      layer(dotText(temp, 2.5, 49, { px: 3, py: 4.3, size: 3.1 })), layer(T.dotRing(50, 53, 3.6, { spacing: (TAU * 3.6) / 8, size: 2.4 })),
      layer(T.dots(cloudSites, 2.7)),
      layer(T.big(range, 1, 107, SMALL), 'idle'),
      layer(T.big('CLOUDY', 1, 129, { lattice: 1.15 }), 'idle'),
    ]
  },
}

// ── 05 FITNESS ──────────────────────────────────────────────────────────────
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const WEEK = [7, 9, 7, 6, 8, 9, 8], TODAY_EXTRA = 7
export const fitness: WidgetPreset = {
  id: 'fitness', name: 'Fitness', numbered: true, group: 'polar', ...tile,
  defaults: { move: 0.62, exercise: 0.58, stand: 0.6 }, springKeys: ['move', 'exercise', 'stand'],
  layers: ({ data }) => {
    const rings = ([[26.5, data.move, 'value'], [21, data.exercise, 'active'], [15.5, data.stand, 'active']] as const).flatMap(([r, p, tone]) => {
      const o = { spacing: (TAU * r) / Math.round((TAU * r) / 3.8), size: 3.3 }
      return [layer(T.dotRing(29, 92, r, o), 'mid'), layer(T.dotRing(29, 92, r, { ...o, sweep: TAU * p }), tone)]
    })
    const x = (i: number) => 69 + i * 11.5, pitch = 6, base = 117, dot = 3.7
    const column = (i: number, from: number, n: number) => Array.from({ length: n }, (_, k): Pt => [x(i), base - (from + k) * pitch])
    return [
      layer(T.big(`MOVE ${Math.round(data.move * 100)}%`, 0, 27, SMALL), 'idle'),
      ...rings,
      layer(T.dots(column(0, 0, WEEK[0]), dot)),
      layer(T.dots(WEEK.slice(1, 6).flatMap((n, i) => column(i + 1, 0, n)), dot), 'idle'),
      layer(T.dots(column(6, 0, WEEK[6]), dot)),
      layer(T.dots(column(6, WEEK[6], TODAY_EXTRA), dot), 'active'),
      ...DAYS.map((d, i) => layer(T.text(d, Math.round(x(i)), 129, { align: 'center' }))),
    ]
  },
}

// ── 06 MESSAGES ─────────────────────────────────────────────────────────────
const bubble = (top: number, initial: string, name: string, time: string, l1: string, l2: string, cursor?: 0 | 1) => [
  layer(T.rrect(1, top, 141, 54, 6, { spacing: 2.2, size: 1.05 }), 'mid'),
  layer(T.dotRing(16, top + 27, 11.5, { spacing: 1.6, size: .7 }), 'idle'),
  layer(T.big(initial, 16, top + 22, { lattice: 1.4, align: 'center' })),
  layer(T.text(name, 35, top + 11)), layer(T.text(time, 137, top + 11, { align: 'right' }), 'idle'),
  layer(T.text(l1, 35, top + 24), 'idle'), layer(T.text(l2, 35, top + 37), 'idle'),
  // text cursor: a one-dot bar after the last typed character
  ...(cursor === undefined ? [] : [layer(T.vrule(35 + T.size(cursor ? l2 : l1)[0] + 1, top + (cursor ? 37 : 24), 7))]),
]
/**
 * Typewriter on the newest message: the full text holds (the static frame), then it is retyped
 * at `CPS` characters a second behind a solid cursor, which blinks once the line is complete.
 */
const NEWEST = ['SEE YOU SOON.', "LET'S MEET UP."] as const, TYPE_PERIOD = 9, TYPE_HOLD = 3, CPS = 12
const typewriter = (t: number): [string, string, (0 | 1)?] => {
  const tau = (((t % TYPE_PERIOD) + TYPE_PERIOD) % TYPE_PERIOD) - TYPE_HOLD, [a, b] = NEWEST
  if (tau < 0) return [a, b]
  const n = Math.floor(tau * CPS)
  if (n < a.length) return [a.slice(0, n), '', 0]
  if (n < a.length + b.length) return [a, b.slice(0, n - a.length), 1]
  return Math.floor(tau * 2.5) % 2 ? [a, b] : [a, b, 1]
}
export const messages: WidgetPreset = {
  id: 'messages', name: 'Messages', numbered: true, group: 'composite', live: true, animated: true, ...tile,
  layers: ({ t }) => [
    ...bubble(17, 'A', 'ALEX', '10:30', ...typewriter(t)),
    ...bubble(77, 'M', 'MAYA', '09:12', "DON'T FORGET", 'THE REPORT.'),
    layer(T.dots([[65, 140]], 3.4)), ...[72, 79].map(x => layer(T.dotRing(x, 140, 1.7, { spacing: 1.05, size: .55 }), 'idle')),
  ],
}

// ── 07 CAMERA ───────────────────────────────────────────────────────────────
/** Viewfinder frame: corner marks inset from the card edge, rule-of-thirds guides inside them. */
const FR = { x0: 10, x1: 133, y0: 19, y1: 100 }
const corner = (x: number, y: number, dx: number, dy: number) => [T.hrule(dx > 0 ? x : x - 6, y, 7), T.vrule(x, dy > 0 ? y : y - 7, 8)]
const flipIcon = (cx: number, cy: number) => icon(
  // camera body with the viewfinder bump, a turn arrow through it: the arc clears the body's bottom line and the
  // head's arms step at the stroke pitch, so no two dots touch (#247)
  linePts(cx - 6, cy - 5, [[0, 3], [3, 3], [4.5, 1], [7.5, 1], [9, 3], [12, 3], [12, 10], [0, 10], [0, 3]]),
  arcPts(cx, cy + 1.3, 2.6, TAU * .15, TAU * .7), linePts(cx + .6, cy - 1.3, [[-1.5, -1.5], [0, 0], [-1.5, 1.5]]),
)
const slidersIcon = (cx: number, cy: number) => icon(
  linePts(cx - 6, cy - 3, [[0, 0], [2, 0]]), linePts(cx + 1, cy - 3, [[0, 0], [6, 0]]), arcPts(cx - 1.5, cy - 3, 2),
  linePts(cx - 6, cy + 3, [[0, 0], [6, 0]]), linePts(cx + 5, cy + 3, [[0, 0], [2, 0]]), arcPts(cx + 2.5, cy + 3, 2),
)
export const camera: WidgetPreset = {
  id: 'camera', name: 'Camera', label: 'CAMERA', numbered: true, group: 'composite', ...tile,
  layers: () => {
    const { x0, x1, y0, y1 } = FR, w = x1 - x0, h = y1 - y0, cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2)
    // rule-of-thirds guides mirrored about the crosshair on even cells; the step-2 rules start on even cells too
    // (y0 + 1, x0), so each crossing is one shared dot (#247)
    const tx = 2 * Math.round(w / 12), ty = 2 * Math.round(h / 12)
    return [
      // recording indicator in place of the live dot, at the live dot's size
      asLabel(layer(T.dots([[116, 3.5]], LIVE_DOT), 'active')), asLabel(layer(T.big('REC', 143, 0, { lattice: 1.15, align: 'right' }), 'active')),
      ...[...corner(x0, y0, 1, 1), ...corner(x1, y0, -1, 1), ...corner(x0, y1, 1, -1), ...corner(x1, y1, -1, -1)].map(f => layer(f)),
      ...[cx - tx, cx + tx].map(x => layer(T.vrule(x, y0 + 1, h - 1, 2), 'mid')),
      ...[cy - ty, cy + ty].map(y => layer(T.hrule(x0, y, w + 1, 2), 'mid')),
      layer(T.hrule(cx - 5, cy, 11)), layer(T.vrule(cx, cy - 5, 11)),
      layer(T.dotRing(20, 123, 10.5, { spacing: 2, size: 1 }), 'idle'), layer(flipIcon(20, 123)),
      layer(T.dotRing(cx, 123, 15, { spacing: 2.1, size: 1.1 })), layer(T.dots([[cx, 123]], 11), 'active'),
      layer(T.dotRing(124, 123, 10.5, { spacing: 2, size: 1 }), 'idle'), layer(slidersIcon(124, 123)),
    ]
  },
}

// ── 08 SETTINGS ─────────────────────────────────────────────────────────────
type Glyph = 'wifi' | 'bluetooth' | 'sun' | 'sound' | 'info'
const settingIcon = (g: Glyph, x: number, y: number) => {
  switch (g) {
    case 'wifi': return icon(...[3, 6, 9].map(r => arcPts(x + 6, y + 10.5, r, TAU - .9, 1.8)), [[x + 6, y + 10.5]])
    case 'bluetooth': return icon(linePts(x + 3, y, [[0, 3], [6, 8], [3, 11], [3, 0], [6, 3], [0, 8]]))
    case 'sun': return icon(arcPts(x + 6, y + 5.5, 2.6), ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * TAU, s = Math.sin(a), c = -Math.cos(a)
      return linePts(x + 6, y + 5.5, [[s * 4.6, c * 4.6], [s * 6.2, c * 6.2]])
    }))
    case 'sound': return icon(linePts(x, y, [[0, 3.5], [2.5, 3.5], [6, 0], [6, 11], [2.5, 7.5], [0, 7.5], [0, 3.5]]), arcPts(x + 7, y + 5.5, 2.6, TAU * .12, TAU * .26), arcPts(x + 7, y + 5.5, 5.2, TAU * .1, TAU * .3))
    case 'info': return icon(arcPts(x + 6, y + 5.5, 6), [[x + 6, y + 2.5]], linePts(x + 6, y + 4.6, [[0, 0], [0, 4.4]]))
  }
}
/** A row's right end: ON plus a chevron, a chevron, or a switch (its on state and interaction state). */
type Right = 'on' | 'chevron' | { on: boolean; ui: UiState; t: number }
/** Five rows in one rounded outline, one separator between neighbours, inset a cell so no corner meets the card edge. */
const ROWS = { x: 1, top: 15, w: 141, h: 24, n: 5, r: 5, spacing: 2.2, size: 1.05 }
/**
 * One toggle, two states: the same stadium outline at the row borders' pitch and the same knob dot (the shared size,
 * #360). Off: outline and knob in `mid` (the shared off tone, as the sheet's own TOGGLE draws it), knob at the left.
 * On: knob at the right in `value`, the outline in `idle` and the track behind it filled with big `mid` dots on the
 * outline's pitch, cleared one dot round the knob so it stands apart. The fill is this board's own: the sheet's
 * SETTINGS rows draw an on switch as a filled track.
 * Interaction, sized for a switch inside a list row (the components board's halo and outer focus ring would hit the
 * row borders and the card edge): hover lifts the outline to `value`, press drops the knob one step, and focus turns
 * the outline itself into marching dots.
 */
const SWITCH = { x: 117, w: 22, h: 12, k: 2.2 }
const toggle = (on: boolean, mid: number, s: UiState, t: number) => {
  const { x, w, h, k } = SWITCH, r = h / 2, y = mid - r, sw = { ...SWITCH, y, spacing: ROWS.spacing, size: ROWS.size }
  const [kx] = switchKnob(sw, on ? 1 : 0), reach = (switchKnobSize(h) * .84) / 2 + k, core = r - 2.4
  const fill = T.fillOn(k, (px, py) => Math.hypot(px - Math.max(x + r, Math.min(x + w - r, px)), py - mid) <= core && Math.hypot(px - kx, py - mid) > reach, [x + 1, y + 1, x + w - 1, y + h - 1])
  const [track, knobDot] = switchTrack(sw, on ? 1 : 0, [s.hover ? 'value' : on ? 'idle' : 'mid', on ? 'value' : 'mid'], s.pressed ? PRESS : 1)
  return [s.focus ? marching(rr(x, y, w, h, r), t, 0) : track, ...(on ? [layer(fill, 'mid')] : []), knobDot]
}
const settingRow = (i: number, g: Glyph, label: string, right: Right, selected = false) => {
  const top = ROWS.top + i * ROWS.h, tone = selected ? 'active' : 'idle', mid = top + 12
  const out = [layer(settingIcon(g, 5, top + 6.5), selected ? 'active' : 'value'), layer(T.text(label, 27, top + 9), tone)]
  if (right === 'on') out.push(layer(T.text('ON', 130, top + 9, { align: 'right' }), 'idle'))
  if (right === 'on' || right === 'chevron') out.push(layer(T.sprite(['#...', '.#..', '..#.', '...#', '..#.', '.#..', '#...'], 135, top + 9), selected ? 'active' : 'idle'))
  else out.push(...toggle(right.on, mid, right.ui, right.t))
  return out
}
const SELECTED = 2
const [rowLines, pickedLines] = T.rows(ROWS.x, ROWS.top, ROWS.w, ROWS.h, ROWS.n, { ...ROWS, pick: SELECTED })
/** The two switches work: each row is a toggle's hit box (a bigger target than the switch on a phone). */
const SWITCHES = { bluetooth: { row: 1, label: 'Bluetooth' }, sound: { row: 3, label: 'Sound' } }
const switchAt = (ctx: WidgetContext, key: keyof typeof SWITCHES): Right => ({ on: (ctx.data[key] ?? 0) >= .5, ui: ui(ctx, key), t: ctx.t })
export const settings: WidgetPreset = {
  id: 'settings', name: 'Settings', numbered: true, group: 'icon', ...tile,
  defaults: { bluetooth: 0, sound: 1 },
  controls: Object.entries(SWITCHES).map(([key, s]): Control => ({ key, kind: 'toggle', box: [ROWS.x, ROWS.top + s.row * ROWS.h, ROWS.w, ROWS.h], label: s.label })),
  layers: ctx => [
    layer(rowLines, 'mid'), layer(pickedLines, 'active'),
    ...settingRow(0, 'wifi', 'WI-FI', 'on'),
    ...settingRow(SWITCHES.bluetooth.row, 'bluetooth', 'BLUETOOTH', switchAt(ctx, 'bluetooth')),
    ...settingRow(SELECTED, 'sun', 'BRIGHTNESS', 'chevron', true),
    ...settingRow(SWITCHES.sound.row, 'sound', 'SOUND', switchAt(ctx, 'sound')),
    ...settingRow(4, 'info', 'ABOUT', 'chevron'),
  ],
}

// ── 09 SYSTEM ───────────────────────────────────────────────────────────────
const N = 36, pitch = 3.9
const usage = (row: number, value: number, tone: 'active' | 'value') => {
  const lit = Math.round(value * N), at = (i: number): Pt => [1.5 + i * pitch, row]
  return [
    layer(T.dots(Array.from({ length: N - lit }, (_, i) => at(lit + i)), 3.3), 'mid'),
    layer(T.dots(Array.from({ length: lit }, (_, i) => at(i)), 3.3), tone),
  ]
}
export const system: WidgetPreset = {
  id: 'system', name: 'System', numbered: true, group: 'chart', ...tile,
  defaults: { cpu: 0.42 },
  layers: ({ data }) => [
    layer(T.text('CPU USAGE', 0, 24), 'idle'), layer(T.text(`${Math.round(data.cpu * 100)}%`, 139, 24, { align: 'right' })),
    ...usage(51, data.cpu, 'active'), ...usage(72.5, .39, 'value'), ...usage(94, .47, 'value'), ...usage(116, .31, 'value'),
    layer(T.text('HENRY / 480', 0, 135), 'idle'), layer(T.text('V1.0.0', 141, 135, { align: 'right' }), 'idle'),
  ],
}

export const henryBoard = numberBoard([homeClock, music, timer, weather, fitness, messages, camera, settings, system])
