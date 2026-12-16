/**
 * Board 3 — DeerFlow Mosaic AIoT command center (public/images/HQIky8PaoAEHCij.jpg).
 * TILE cards (144×144): "NN  TITLE" labels with the card number in red, a small grey glyph top-right,
 * 5×7 captions on the card pitch, values on a 1–1.3 lattice, heroes as big single dots on a 2–3 lattice.
 * Photo-like content (thermal mug, car, desk scene) is a procedural luminance field in cell space.
 */
import { clamp, hash01, len, smoothstep } from '../../engine/math'
import type { Field } from '../../engine/types'
import { TAU, TILE, asLabel, baked, layer, layoutFor, tileStyle, toneRamp, type LatticeField, type WidgetPreset } from '../types'
import { numberBoard, pad2 } from '../numbered'
import { HEART, INVADER } from '../sprites'
import { prepareXray, xrayControls, xrayHasState, xrayLayers, xrayPlaying } from './mosaic-xray'

const T = layoutFor(TILE)
type Pt = [number, number]
const N = TILE.cols - 1
/** Photo-like cards: continuous dot sizes, no quantization (luminance in, halftone out). */
const photoStyle = { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0 }
/**
 * A field written in card cells (x,y ∈ 0..143), limited to a cell box: it reads 0 outside the box (so it
 * renders the same with or without `bounds`) and carries the box as `bounds` so the sampler skips the rest.
 */
const cells = (f: (x: number, y: number) => number, box: [number, number, number, number] = [0, 0, N, N]): Field => {
  // the sampler visits whole cells floor(c0)…ceil(c1); clip to exactly those
  const c0 = Math.floor(box[0]), r0 = Math.floor(box[1]), c1 = Math.ceil(box[2]), r1 = Math.ceil(box[3])
  // a fresh closure, so the bounds go straight on it (no `bounded()` wrapper call per cell)
  const field: Field = (u, v) => {
    const x = u * N, y = v * N, c = Math.round(x), r = Math.round(y)
    return c < c0 || c > c1 || r < r0 || r > r1 ? 0 : f(x, y)
  }
  field.bounds = [box[0], box[1], box[2], box[3]]
  return field
}
type Box = [number, number, number, number]
const bbox = (pts: Pt[]): Box => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]
/** Point in polygon (even-odd). `box` is the polygon's bbox: a point outside it is never inside, so most cells skip the edge walk. */
const inPoly = (pts: Pt[], x: number, y: number, box?: Box) => {
  if (box && (x < box[0] || x > box[2] || y < box[1] || y > box[3])) return false
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const segDist = (x: number, y: number, [ax, ay]: Pt, [bx, by]: Pt) => {
  const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return len(x - ax - t * dx, y - ay - t * dy)
}

/** Evenly spaced dot sites along a polyline (spacing carried across corners, size capped so dots never touch). */
const dotPath = (pts: Pt[], spacing: number, size: number): LatticeField => T.dotPath(pts, spacing, size)
/**
 * Rounded outline (pills, stat panels) as evenly spaced fine sites over the cell box [x, x + w - 1] × [y, y + h - 1],
 * kept a cell inside the card so no corner meets the edge.
 */
const FRAME = { spacing: 2.2, size: 1.05 }
const frame = (x: number, y: number, w: number, h: number, r: number): LatticeField => {
  const x0 = Math.max(1, x), x1 = Math.min(x + w - 1, N - 1)
  return T.rrect(x0, y, x1 - x0, h - 1, r, FRAME)
}
/**
 * Caption tier: the 5×7 font on a 0.72 lattice (glyph ≈ 5 cells tall, advance ≈ 4.3 cells). The
 * reference captions sit a step below the card label, so long secondary lines use this, not `T.text`.
 */
const CAP = .72
const cap = (s: string, col: number, row: number, align?: 'left' | 'center' | 'right') => T.big(s, col, row, { lattice: CAP, align })
const capW = (s: string) => T.size(s)[0] * CAP
/** Dashed tag box with its caption (vision camera detections). */
const TAG_H = 11
const tagW = (text: string) => Math.round(capW(text)) + 8
const tag = (x: number, y: number, text: string) => [layer(T.box(x, y, tagW(text), TAG_H, 2), 'idle'), layer(cap(text, x + 4, y + 3), 'value')]

// ── header: "NN  TITLE" label (the board number, numberBoard, in red over the chrome label) + a grey glyph top-right ──────
const num = (p: WidgetPreset) => asLabel(layer(T.text(pad2(p.number ?? 0), 0, 0), 'active'))
/** The ⁘ menu glyph: two columns of three dots with two small dots between the rows. */
const menuGlyph = [layer(T.dots([[137, .5], [142, .5], [137, 3.5], [142, 3.5], [137, 6.5], [142, 6.5]], 1.35), 'idle'), layer(T.dots([[139.5, 2], [139.5, 5]], 1), 'idle')]
// the bolt as sites 1.5 apart, so its dots read like the menu glyph's instead of a fine-grid cluster
const BOLT = ['..##', '.##.', '####', '.##.', '##..', '#...']
const boltGlyph = [layer(T.dots(BOLT.flatMap((r, j) => [...r].flatMap((c, i): Pt[] => c === '#' ? [[137.5 + i * 1.5, .5 + j * 1.5]] : [])), 1.2), 'idle')]
const waveGlyph = [layer(T.dots([[131, 3]], 1.3), 'idle'), layer(T.dotLine(134, 1.5, 134, 4.5, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dotLine(137, 0, 137, 6, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dotLine(140, 1.5, 140, 4.5, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dots([[143, 3]], 1.3), 'idle')]

// ── 01 thermal monitor ──────────────────────────────────────────────────────────────────────────
// Mug in a thermal camera: hot core white, body red, cool halo grey (one accent, no false colour).
const MUG_X = 68.5
const mugHeat = (x: number, y: number) => {
  const ty = clamp((y - 43) / 57), half = 27.5 - 4.5 * ty
  const e = len((x - MUG_X) / 27.5, (y - 43) / 6.5), be = len((x - MUG_X) / 23, (y - 100) / 4.5)
  const body = (y >= 43 && y <= 100 && Math.abs(x - MUG_X) <= half) || e <= 1 || be <= 1
  const ho = len((x - 43) / 18, (y - 68) / 15.5), hi = len((x - 41) / 10, (y - 68) / 9.5)
  const handle = x < 44 && ho <= 1 && hi >= 1
  const grain = .09 * Math.sin(x * 1.3 + y * .7) * Math.cos(y * 1.1 - x * .4) + .12 * (hash01(Math.round(x) * 151 + Math.round(y), 3) - .5)
  let h = 0
  if (body) {
    const core = Math.exp(-((x - 62) ** 2 + (y - 68) ** 2) / (2 * 12 ** 2))
    const edge = Math.min(half - Math.abs(x - MUG_X), 104.5 - y)
    h = (.52 + .5 * core + grain) * (.8 + .2 * smoothstep(0, 4, edge))
    if (e < .86) h = .5 + grain
  }
  if (Math.abs(e - 1) < .13) h = Math.max(h, .7 + grain)
  if (handle) h = Math.max(h, .58 + grain)
  if (h > 0) return h
  // halo: distance to the nearest warm edge
  const d = Math.min(Math.max(Math.abs(x - MUG_X) - half, 36.5 - y, y - 104.5, 0) + (y < 36.5 || y > 104.5 ? Math.max(0, Math.abs(x - MUG_X) - half) : 0), x < 46 ? Math.max(0, ho - 1) * 15 : 99)
  return .34 * Math.exp(-d / 2.2)
}
// the mug and the halo round it: every cell outside is under the ramp's first stop, so it draws nothing
const PANEL: [number, number, number, number] = [19, 32, 101, 109]
// the heat split into its three tones, mugHeat evaluated once per cell: cool halo grey, warm body red,
// hot core white (dot size = heat). Red → white is dithered: the hotter a cell, the likelier it is white.
const HEAT = toneRamp(cells(mugHeat, PANEL), [
  { at: .05, tone: 'mid', value: h => .25 + h * 1.2 },
  { at: .42, tone: 'active', value: h => .45 + .55 * clamp((h - .42) / .3) },
  { at: .76, blend: .2, tone: 'value', value: h => .7 + .3 * clamp((h - .9) / .1) },
])
export const thermalMonitor: WidgetPreset = {
  id: 'thermal-monitor', name: 'Thermal Monitor', label: 'THERMAL MONITOR', numbered: true, group: 'photo', chrome: 'dots', grid: TILE, style: photoStyle,
  layers: () => [
    num(thermalMonitor), ...menuGlyph,
    // sensor frame, then the heat
    layer(frame(0, 16, 118, 95, 6), 'faint'),
    ...HEAT,
    // colour scale: hot (red) at the top fading to cool grey
    layer(cap('55°C', 143, 20, 'right'), 'value'),
    ...[138, 141].flatMap(x => [
      layer({ ...T.dotLine(x, 30, x, 102, { spacing: 2.4, size: 2.2 }), field: cells((_, y) => (y < 62 ? 1 : 0)) }, 'active'),
      layer({ ...T.dotLine(x, 30, x, 102, { spacing: 2.4, size: 2.2 }), field: cells((_, y) => (y >= 62 ? 1 - (y - 62) / 50 : 0)) }, 'idle'),
    ]),
    layer(cap('18°C', 143, 106, 'right'), 'value'),
    // min / center / max: small caption over a 1.1-lattice value
    layer(cap('MIN', 1, 121), 'idle'), layer(T.big('20.3°C', 1, 131, { lattice: 1.1 })),
    layer(T.vrule(46, 120, 22), 'faint'),
    layer(cap('CENTER', 53, 121), 'idle'), layer(T.big('46.7°C', 53, 131, { lattice: 1.1 }), 'active'),
    layer(T.vrule(98, 120, 22), 'faint'),
    layer(cap('MAX', 104, 121), 'idle'), layer(T.big('52.1°C', 104, 131, { lattice: 1.1 })),
  ],
}

// ── 02 EV charge ────────────────────────────────────────────────────────────────────────────────
const ROOF: Pt[] = [[0, 80], [6, 75], [22, 71], [44, 66], [52, 61], [62, 55], [76, 51], [96, 49.5], [114, 51], [130, 55], [143, 59]]
const along = (pts: Pt[], x: number) => {
  for (let i = 0; i < pts.length - 1; i++) if (x <= pts[i + 1][0]) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) }
  return pts[pts.length - 1][1]
}
const WHEELS: Pt[] = [[31, 88], [126, 87]]
/**
 * The charger's work light: off-card right, by the port, toward the viewer (card cells; z out of the card).
 * The black sedan is lit only by it, so the rear quarter and every edge facing the cable glow, and the
 * nose falls away into the dark.
 */
const LAMP = [178, -6, 36]
const SILL = 93, ARCH = 13.2, BEVEL = 5
/** Distance inside the body silhouette and the inward unit normal of the nearest edge (roof, sill or wheel arch). */
const bodyEdge = (x: number, y: number): [number, number, number] => {
  let d = SILL - y, gx = 0, gy = -1
  for (let i = 0; i < ROOF.length - 1; i++) {
    const a = ROOF[i], b = ROOF[i + 1], ax = a[0], ay = a[1]
    // a roof segment further off sideways than the nearest edge so far can't be nearer (the roof runs left to right)
    if (x < ax - d || x > b[0] + d) continue
    const dx = b[0] - ax, dy = b[1] - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)), qx = x - ax - t * dx, qy = y - ay - t * dy, q = len(qx, qy)
    if (q < d && q > 1e-6) { d = q; gx = qx / q; gy = qy / q }
  }
  for (const [wx, wy] of WHEELS) {
    const r = len(x - wx, y - wy), q = r - ARCH
    if (y > wy - 13 && q < d) { d = q; gx = (x - wx) / r; gy = (y - wy) / r }
  }
  return [d, gx, gy]
}
/** Lambert + a tight Blinn highlight from the lamp for a surface normal (nx, ny, nz) at (x, y, z). */
const lampLight = (x: number, y: number, z: number, nx: number, ny: number, nz: number, gloss: number): [number, number] => {
  const lx = LAMP[0] - x, ly = LAMP[1] - y, lz = LAMP[2] - z, ld = len(len(lx, ly), lz), nl = len(len(nx, ny), nz)
  const diffuse = Math.max(0, (nx * lx + ny * ly + nz * lz) / (ld * nl))
  const hx = lx / ld, hy = ly / ld, hz = lz / ld + 1, hl = len(len(hx, hy), hz)
  const spec = Math.max(0, (nx * hx + ny * hy + nz * hz) / (hl * nl)) ** gloss
  const fall = 1 / (1 + (ld / 120) ** 2)
  return [diffuse * fall, spec * fall]
}
/** Black sedan in profile: a 5-cell rounded bevel on every edge, glass glossier than paint, rims lit by the same lamp. */
const car = (x: number, y: number) => {
  for (const [wx, wy] of WHEELS) {
    const d = len(x - wx, y - wy)
    if (d <= 11.5) {
      // tyre and rim: a flat disc facing us, its spokes and lip catching the lamp
      const [, spec] = lampLight(x, y, 0, 0, 0, 1, 1), lit = .3 + 1.4 * spec
      if (d > 8.8) return .12 * lit
      if (d < 2.2) return .6 * lit
      const a = Math.atan2(y - wy, x - wx)
      return (d > 7.6 ? .7 : .2 + .5 * Math.max(0, Math.cos(5 * a)) ** 2) * lit
    }
    if (d <= ARCH && y > wy - 13) return 0
  }
  if (y < along(ROOF, x) || y > SILL) return 0
  const [d, gx, gy] = bodyEdge(x, y)
  // rounded profile h(d): the surface turns away from us over BEVEL cells, so the normal tilts out at the edge
  const t = clamp(d / BEVEL), s = Math.min(4, (1 - t) / Math.sqrt(Math.max(.06, 1 - (1 - t) ** 2))), z = BEVEL * Math.sqrt(1 - (1 - t) ** 2)
  // the side panel bulges: tilted up above the shoulder crease, tucking under toward the sill
  const crease = 76 - (x * 6) / 143, bulge = y < crease ? -.4 * clamp((crease - y) / 5) : .9 * clamp((y - crease) / (SILL - crease)) ** 1.5
  const glass = x > 49 && x < 140 && y < 64.5
  const nx = -s * gx, ny = -s * gy + bulge, [diffuse, spec] = lampLight(x, y, z, nx, ny, 1, glass ? 60 : 18)
  // a dim sky fill from straight above keeps the whole roofline readable into the dark
  const sky = .16 * Math.max(0, -ny / len(len(nx, ny), 1))
  let lum = glass ? .02 + .5 * sky + .12 * diffuse + 1.6 * spec : .09 + sky + 1.25 * diffuse + 1.2 * spec
  // the lamp mirrored in the rear side glass: one slanted streak
  if (glass && Math.abs(x - 112 + (y - 57) * .8) < 2.2) lum += .9 * diffuse
  // trim: B-pillar and window surround, the belt-line chrome, the shoulder crease, headlight and mirror
  if (glass && (Math.abs(x - 85) < 1.3 || d < 2.4)) lum = .1 + .6 * diffuse + spec
  if (Math.abs(y - 65.5) < .7 && x > 46) lum = Math.max(lum, .2 + 1.2 * diffuse)
  if (Math.abs(y - crease) < .7) lum += .2 * diffuse
  // the rim: the outermost cell of the silhouette, Lambert-lit by its outward normal (bright toward the cable)
  if (d < 1.2 && y < SILL - 1.5) lum = Math.max(lum, .05 + 1.5 * lampLight(x, y, 0, -gx, -gy, .25, 1)[0])
  if (x < 12 && y > 77 && y < 80) lum = .55
  if (len(x - 57, y - 64) < 2.6) lum = .08 + .8 * diffuse
  return clamp(lum)
}
/** The car never changes: `toneRamp` lights each cell once and splits it into shadow → highlight tones. */
// the tone already darkens the shadow bands, so dot size only spans .3–1 (a faint dot stays a visible dot)
const carDot = (h: number) => .3 + .7 * h
const CAR = toneRamp(cells(car, [0, 48, N, 97]), [
  { at: .05, tone: 'faint', value: carDot }, { at: .16, tone: 'mid', value: carDot },
  { at: .34, tone: 'idle', value: carDot }, { at: .62, tone: 'value', value: carDot },
])
export const evCharge: WidgetPreset = {
  id: 'ev-charge', name: 'EV Charge', label: 'EV CHARGE', numbered: true, group: 'icon', inset: 'dark', chrome: 'dots', grid: TILE, style: photoStyle,
  defaults: { charge: 0.78 },
  layers: ({ data }) => {
    const pct = String(Math.round(data.charge * 100)), w = T.size(pct)[0] * 3
    return [
      num(evCharge), ...boltGlyph,
      layer(T.big(pct, 0, 22, { lattice: 3 })), layer(T.big('%', w + 3, 32.4, { lattice: 1.6 })),
      layer(cap('CHARGING', Math.max(57, Math.round(w + 19)), 36), 'idle'),
      ...CAR,
      // charge port: plug, red port light, cable running back along the ground
      layer(T.hrule(97, 76, 7), 'value'), layer(T.dots([[106.5, 76]], 3.4), 'active'),
      layer(dotPath([[107.5, 79], [108.5, 90], [110, 96], [114, 99], [143, 99]], 1.05, 1.05), 'active'),
      layer(T.hrule(0, 109, 144), 'faint'),
      ...([['142 KW', 'POWER', 1], ['00:28', 'TIME LEFT', 56], ['312 KM', 'RANGE', 104.5]] as const).flatMap(([v, k, x]) => [
        layer(T.big(v, x, 119, { lattice: 1.1 })), layer(cap(k, x, 131), 'idle'),
      ]),
      layer(T.vrule(47, 118, 19), 'faint'), layer(T.vrule(99, 118, 19), 'faint'),
      layer(T.dotLine(1, 141.5, 142, 141.5, { spacing: 1.5, size: 1.6 }), 'faint'),
      layer(T.dotLine(1, 141.5, 1 + 141 * data.charge, 141.5, { spacing: 1.5, size: 1.6 }), 'active'),
    ]
  },
}

// ── 03 Codex usage ──────────────────────────────────────────────────────────────────────────────
// 16 buckets over the day: total tokens (grey) with the consumed share in red on top of it.
const TOTAL = [.2, .14, .28, .14, .33, .44, .5, .22, .26, .54, .17, .33, .76, .43, .21, .43]
const USED = [0, 0, 0, 0, .09, .28, .28, .22, .19, .27, .17, .17, .25, .43, .21, .43]
const CHART = { x0: 72, gap: 3.8, base: 119, height: 76, size: 1.4, pitch: 1.5 }
export const codexUsage: WidgetPreset = {
  id: 'codex-usage', name: 'Codex Usage', label: 'CODEX USAGE', numbered: true, group: 'chart', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => {
    // each bar is two dot columns wide, like the reference's chunky bars
    const bars = (v: number[]) => [0, CHART.pitch].map(dx => T.dotBars(v, CHART.x0 + dx, CHART.base, { gap: CHART.gap, pitch: CHART.pitch, height: CHART.height, size: CHART.size }))
    return [
      num(codexUsage), ...menuGlyph,
      layer(cap('HENRY / CODEX', 0, 27), 'active'),
      layer(T.big('2,842', 0, 42, { lattice: 2.3 })),
      layer(cap('TOKENS REMAINING', 0, 67), 'idle'),
      layer(T.big('1,158', 0, 89, { lattice: 1.4 })),
      layer(cap('CONSUMED TODAY', 0, 106), 'idle'),
      layer(T.hrule(0, 129, 64), 'faint'),
      // the chart's caption, lifted off the card's bottom edge
      layer(cap('DAILY USAGE', 0, 133), 'idle'),
      // chart: axis on the right with its scale, hour ticks below
      ...bars(TOTAL).map(b => layer(b, 'mid')), ...bars(USED).map(b => layer(b, 'active')),
      layer(T.vrule(134, 41, 80), 'faint'),
      layer(cap('6K', 143.5, 40, 'right'), 'idle'), layer(cap('3K', 143.5, 78, 'right'), 'idle'), layer(cap('0', 143.5, 116, 'right'), 'idle'),
      ...([['00', 0], ['06', 3.75], ['12', 7.5], ['18', 11.25], ['24', 15]] as const).map(([s, i]) => layer(cap(s, CHART.x0 + CHART.pitch / 2 + i * CHART.gap, 126, 'center'), 'idle')),
    ]
  },
}

// ── 04 fitness rings ────────────────────────────────────────────────────────────────────────────
const FLAME = ['....#....', '....##...', '...#.#...', '..#...#..', '.#....#.#', '.#.....##', '#...#...#', '#..#.#..#', '#..#..#.#', '.#..##.#.', '..#####..']
const SHOE = ['..##.......', '..#.#......', '..#..##....', '.#.....###.', '.#........#', '#.........#', '###########']
const DUMBBELL = ['..##...##..', '.#.#...#.#.', '#..#...#..#', '#..#####..#', '#..#...#..#', '.#.#...#.#.', '..##...##..']
const TREND: Pt[] = [[0, 120], [8, 117.5], [15, 115], [23, 110], [30, 113], [36, 113.5], [43, 117], [49, 118], [57, 113], [63, 112], [68, 109], [74, 114], [80, 116], [86, 116], [92, 110], [98, 105.5], [104, 103], [112, 105], [118, 105], [126, 107], [131, 108], [137, 107]]
const RING_C: Pt = [33.5, 61]
/** The dim red wash fading out below the trend line. */
const TREND_WASH = baked(TILE, cells((x, y) => { const d = y - along(TREND, x); return d > 1.5 ? .32 * (1 - d / 16) : 0 }, [0, 100, N, 127]))
export const fitnessRings: WidgetPreset = {
  id: 'fitness-rings', name: 'Fitness Rings', label: 'FITNESS RINGS', numbered: true, group: 'polar', chrome: 'dots', grid: TILE, style: tileStyle,
  defaults: { move: 0.5, exercise: 0.58, stand: 0.5 },
  layers: ({ data }) => {
    const ring = (r: number, spacing: number, size: number, fill: number, tone: 'active' | 'value') => [
      layer(T.dotRing(...RING_C, r, { spacing, size: 1.5 }), 'faint'),
      layer(T.dotRing(...RING_C, r, { spacing, size, sweep: TAU * fill }), tone),
    ]
    return [
      num(fitnessRings), ...menuGlyph,
      ...ring(33, 3.6, 2.85, data.move, 'active'), ...ring(23.5, 3.6, 2.85, data.exercise, 'active'), ...ring(13.5, 2.2, 1.7, data.stand, 'value'),
      layer(T.sprite(FLAME, 73, 26), 'active'), layer(T.big('1,234', 86, 27, { lattice: 1.15 })), layer(cap('CAL', 125, 31), 'idle'),
      layer(T.sprite(SHOE, 72, 51), 'idle'), layer(T.big('8,935', 86, 50, { lattice: 1.15 })), layer(cap('MOVE', 125, 54), 'idle'),
      layer(T.sprite(DUMBBELL, 72, 74), 'idle'), layer(T.big('62', 86, 73, { lattice: 1.15 })), layer(cap('TRAIN', 104, 77), 'idle'),
      // the trend line with a dim red wash fading out below it
      layer(TREND_WASH, 'active'),
      layer(dotPath(TREND, 1.7, 1.35), 'active'),
      layer(T.hrule(0, 129, 144, 2), 'faint'),
      ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => layer(T.text(d, 2 + i * 22.2, 136, { align: 'center' }), i === 6 ? 'active' : 'idle')),
    ]
  },
}

// ── 05 Henry sleep ──────────────────────────────────────────────────────────────────────────────
// Hypnogram blocks [x0, x1) per stage band, read off the reference.
const REM: Pt[] = [[5, 15], [39, 52], [73, 78], [121, 126]]
const CORE: Pt[] = [[0, 5], [16, 44], [53, 58], [63, 72], [78, 86], [88, 94], [95, 101], [106, 122], [127, 135], [136, 144]]
const DEEP: Pt[] = [[15, 25], [58, 63], [83, 88], [101, 106]]
/** One stage band: each block a fill of big dots on a 2-cell lattice, one lattice for the whole band so blocks line up. */
const band = (spans: Pt[], row: number, h: number) => T.fillOn(2, (x, y) => y >= row && y < row + h - .5 && spans.some(([a, b]) => x >= a && x < b), [0, row, 143, row + h - 1])
/** A legend key: one dot. */
const key = (col: number) => T.dots([[col + 1.5, 47.5]], 4.2)
const STATS = [['DEEP', '1:46'], ['CORE', '4:35'], ['REM', '1:32'], ['AWAKE', '0:14']]
export const henrySleep: WidgetPreset = {
  id: 'henry-sleep', name: 'Henry Sleep', label: 'HENRY SLEEP', numbered: true, group: 'chart', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => [
    num(henrySleep), ...menuGlyph,
    layer(T.big('8:07', 0, 22, { lattice: 2 })), layer(cap('HR', 48, 31), 'idle'),
    layer(key(0), 'active'), layer(cap('DEEP', 7, 45.5), 'idle'),
    layer(key(40), 'value'), layer(cap('CORE', 47, 45.5), 'idle'),
    layer(key(78), 'mid'), layer(cap('REM', 85, 45.5), 'idle'),
    layer(T.hrule(113, 48, 6), 'value'), layer(cap('AWAKE', 143.5, 45.5, 'right'), 'idle'),
    layer(band(REM, 65, 11), 'mid'), layer(band(CORE, 77, 12), 'value'), layer(band(DEEP, 89, 11), 'active'),
    layer(cap('23:41', 0, 104), 'idle'), layer(cap('07:48', 143.5, 104, 'right'), 'idle'),
    layer(frame(0, 115, 144, 29, 4), 'faint'),
    ...STATS.flatMap(([k, v], i) => [
      layer(cap(k, 5 + Math.round(i * 35.5), 121), i === 0 ? 'active' : 'idle'),
      layer(T.big(v, 5 + Math.round(i * 35.5), 130.5, { lattice: 1.15 }), i === 0 ? 'active' : 'value'),
      ...(i ? [layer(T.vrule(Math.round(i * 35.5), 120, 20), 'faint')] : []),
    ]),
  ],
}

// ── 06 mini game ────────────────────────────────────────────────────────────────────────────────
const HEART_OUTLINE = ['.##..##.', '#..##..#', '#......#', '.#....#.', '..#..#..', '...##...']
const SHIP_W = [
  '........##........', '........##........', '.......####.......', '.......#..#.......', '.......####.......', '.......#..#.......', '.......####.......', '.......#..#.......',
  '.....########.....', '.....#.#..#.#.....', '.....########.....', '.....##....##.....', '.....###..###.....', '.....##....##.....',
  '###.##########.###', '#.#.#.#.##.#.#.#.#', '##################', '#.#.#.#.##.#.#.#.#', '###.##########.###', '###..###..###..###', '###.....##.....###',
]
const SHIP_R = [
  '', '', '', '', '', '', '....#........#....', '....#........#....', '', '', '.#..............#.', '.#..............#.', '.#......##......#.', '........##........',
  '', '', '........##........', '........##........', '', '', '', '.....#......#.....',
]
// seeds 24/25 picked after the hash01 switch: evenly spread, no star pairs clumping beside the invaders
const STARS: Pt[] = Array.from({ length: 34 }, (_, i) => [Math.round(hash01(i, 24) * 143), 14 + Math.round(hash01(i, 25) * 129)] as Pt)
  .filter(([x, y]) => !(x > 52 && x < 84 && y > 108) && !(x > 90 && y < 40) && !(x < 30 && y < 28))
/** Invader sprite origins (before the sway); no background star may sit in or touching one. */
const INVADERS: Pt[] = [[20, 43], [43, 55], [104, 64], [76, 47]]
const clearOfInvaders = ([x, y]: Pt) => !INVADERS.some(([ix, iy]) => x > ix - 4 && x < ix + 18 && y > iy - 3 && y < iy + 12)
const SPARKS: Pt[] = [[82, 41], [76, 47], [91, 47], [75, 57], [92, 57], [79, 62], [88, 62], [83.5, 65]]
export const miniGame: WidgetPreset = {
  id: 'mini-game', name: 'Mini Game', label: 'MINI GAME', numbered: true, group: 'scatter', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  credit: { by: ['Tomohiro Nishikado', 'Taito'], title: 'Space Invaders (1978)', source: 'https://en.wikipedia.org/wiki/Space_Invaders', note: 'the invader sprite' },
  layers: ({ t }) => {
    const sway = Math.round(Math.sin(t * 1.2) * 2), shot = (t * 18) % 22
    const invader = (x: number, y: number) => { const L = T.lattice(1.25, x + sway, y); return L.at(L.sprite(INVADER, 0, 0)) }
    const ship = T.lattice(1.3, 57, 115)
    return [
      num(miniGame), ...menuGlyph,
      // split by index first, so dropping a star never changes another star's size or tone
      layer(T.dots(STARS.filter((_, i) => i % 3).filter(clearOfInvaders), 1), 'mid'), layer(T.dots(STARS.filter((_, i) => !(i % 3)).filter(clearOfInvaders), 1.3), 'idle'),
      ...([[HEART, 0, 'active'], [HEART, 10.5, 'active'], [HEART_OUTLINE, 21, 'idle']] as const).map(([art, x, tone]) => { const L = T.lattice(1.15, x, 18); return layer(L.at(L.sprite([...art], 0, 0)), tone) }),
      layer(T.text('SCORE', 94, 20), 'idle'), layer(T.big('01260', 94, 30, { lattice: 1.25 })),
      ...INVADERS.map(([x, y], i) => layer(invader(x, y), i === 3 ? 'active' : 'value')), layer(T.dots(SPARKS.map(([x, y]) => [x + sway, y] as Pt), 1.1), 'active'),
      layer(T.dotLine(68, 81 - shot, 68, 89 - shot, { spacing: 1.2, size: 1.6 }), 'active'),
      layer(T.dotLine(68, 103 - shot, 68, 110 - shot, { spacing: 1.2, size: 1.6 }), 'active'),
      layer(ship.at(ship.sprite(SHIP_W, 0, 0))), layer(ship.at(ship.sprite(SHIP_R, 0, 0)), 'active'),
    ]
  },
}

// ── 07 AI assistant ─────────────────────────────────────────────────────────────────────────────
const pillIcon = (kind: number, cy: number): Field[] => {
  const ring = T.ring(7, cy, 3.6)
  if (kind === 1) return [T.box(3, cy - 4, 9, 9), T.dot(7, cy), T.dot(8, cy - 1)]
  if (kind === 2) return [ring, T.vrule(7, cy - 1, 3)]
  if (kind === 3) return [ring, T.dot(7, cy - 1), T.dot(6, cy), T.dot(8, cy), T.dot(7, cy + 1)]
  return [ring, T.dot(7, cy)]
}
/**
 * The row chevron: the sheet's thin open stroke as a sprite of caption dots, on the dots a caption `>` lit at (col, row)
 * (columns 1 to 4 of its 5 × 7 cell). Drawn outside the text so the card's name skips it (#413).
 */
const CHEVRON: Pt[] = [[1, 0], [2, 1], [3, 2], [4, 3], [3, 4], [2, 5], [1, 6]]
const chevron = (col: number, row: number) => T.dots(CHEVRON.map(([i, j]): Pt => [col + (i + .5) * CAP - .5, row + (j + .5) * CAP - .5]), CAP)
const SEND: Pt = [133, 133], SEND_BOX = [124, 124, 142, 142] as const
const SUGGESTIONS = ['SUMMARIZE MY DAY', 'CHECK MY CALENDAR', 'ANALYZE MY WORKOUT', 'DRAFT PROJECT UPDATE']
export const aiAssistant: WidgetPreset = {
  id: 'ai-assistant', name: 'AI Assistant', label: 'AI ASSISTANT', numbered: true, group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => [
    num(aiAssistant), ...menuGlyph,
    layer(T.big('HELLO,', 2, 20, { lattice: 1.2 })), layer(T.big('HENRY', 2 + 42 * 1.2, 20, { lattice: 1.2 }), 'active'),
    layer(cap('HOW CAN I HELP TODAY?', 2, 33), 'idle'),
    ...SUGGESTIONS.flatMap((s, i) => {
      const y = 47 + i * 18.5, cy = Math.round(y + 8)
      return [
        // a cell in at the top and bottom, so neighbouring pills keep 5 empty rows and never read as a doubled line
        layer(frame(0, Math.round(y) + 1, 144, 15, 7), 'faint'),
        ...pillIcon(i, cy).map(f => layer(f, 'idle')),
        layer(cap(s, 15, cy - 2.5), 'value'), layer(chevron(137, cy - 2.5), 'idle'),
      ]
    }),
    layer(frame(0, 123, 144, 21, 9), 'faint'),
    layer(cap('ASK ANYTHING...', 5, 131), 'mid'),
    // the send button: a red disc of big dots, the up arrow drawn on the same sites in white
    layer(T.fillOn(2, (x, y) => Math.hypot(x - SEND[0], y - SEND[1]) <= 8.6, SEND_BOX), 'active'),
    layer(T.fillOn(2, (x, y) => (Math.abs(x - SEND[0]) < .1 && Math.abs(y - SEND[1]) <= 4.1) || (y - SEND[1] + 4 - Math.abs(x - SEND[0]) > -.1 && y - SEND[1] + 4 - Math.abs(x - SEND[0]) < .1 && Math.abs(x - SEND[0]) <= 4.1), SEND_BOX)),
  ],
}

// ── 08 vision camera ────────────────────────────────────────────────────────────────────────────
// A desk under one lamp (upper left). Each object gets a silhouette pass so it reads at 1×: bright ones
// (laptop, leaves, pen) sit in a 1-cell void moat, dark ones (mug, notebook, pot) get a lit rim on the
// lamp side, and all cast a short shadow to the lower right. The desk is a lamp pool, tone-ramped.
const LAPTOP: Pt[] = [[54, 84], [90, 63], [134, 77], [98, 98]]
const NOTEBOOK: Pt[] = [[10, 96], [46, 87], [68, 107], [32, 117]]
const PEN: [Pt, Pt] = [[20, 100], [50, 111]]
const STEM: Pt = [122, 55]
const LEAVES: Pt[] = [[107, 39], [112, 31], [120, 28], [128, 30], [134, 37], [135, 46], [109, 48], [116, 33]]
const MUG_TOP = 40, MUG_BASE = 67, HANDLE: Pt = [40, 53]
const LAPTOP_BOX = bbox(LAPTOP), NOTEBOOK_BOX = bbox(NOTEBOOK)
/** `segDist(x, y, a, b) < d`, skipping the distance when (x, y) is outside the segment's box grown by `d` (it cannot be that close). */
const near = (x: number, y: number, a: Pt, b: Pt, d: number) =>
  x > Math.min(a[0], b[0]) - d && x < Math.max(a[0], b[0]) + d && y > Math.min(a[1], b[1]) - d && y < Math.max(a[1], b[1]) + d && segDist(x, y, a, b) < d
// object masks, in card cells
const mugE = (x: number) => (x - 26) / 12.5
const inMug = (x: number, y: number) => {
  const e = mugE(x), cap = Math.abs(e) <= 1 ? 3.6 * Math.sqrt(1 - e * e) : -1
  return cap >= 0 && y >= MUG_TOP - cap && y <= MUG_BASE + cap
}
const handleR = (x: number, y: number) => len((x - HANDLE[0]) / 7.5, (y - HANDLE[1]) / 8.5)
const inHandle = (x: number, y: number) => x > 37 && handleR(x, y) <= 1 && len((x - HANDLE[0]) / 4.2, (y - HANDLE[1]) / 5.2) >= 1
const inPot = (x: number, y: number) => y >= 55 && y <= 70 && Math.abs(x - STEM[0]) <= 9 - (2 * (y - 55)) / 15
const inLeaf = (x: number, y: number) => y > 26 && y < 56 && x > 105 && LEAVES.some(p => near(x, y, STEM, p, 1.3))
const inLaptop = (x: number, y: number) => inPoly(LAPTOP, x, y, LAPTOP_BOX)
const inNotebook = (x: number, y: number) => inPoly(NOTEBOOK, x, y, NOTEBOOK_BOX)
const inPen = (x: number, y: number) => near(x, y, PEN[0], PEN[1], .8)
const bright = (x: number, y: number) => inPen(x, y) || inLaptop(x, y) || inLeaf(x, y)
const caster = (x: number, y: number) => inMug(x, y) || inHandle(x, y) || inLaptop(x, y) || inNotebook(x, y) || inPot(x, y)
/** Detections: a box snapped to each object's extent, the tag just above its top-left corner (the plant's to its left). */
// each tag keeps an empty cell before its box's bracket, so the tag edge and the bracket never read as one doubled line
const DETECT: [string, Box, Pt][] = [['MUG', [12, 36, 48, 71], [12, 24]], ['PLANT', [106, 27, 136, 70], [76, 27]], ['LAPTOP', [53, 62, 135, 101], [53, 50]], ['NOTEBOOK', [9, 86, 69, 118], [9, 74]]]
const TAG_BOX = DETECT.map(([s, , [x, y]]) => [x, y, x + tagW(s) - 1, y + TAG_H - 1])
const desk = (x: number, y: number) => {
  for (const [a, b, c, d] of TAG_BOX) if (x >= a && x <= c && y >= b && y <= d) return 0
  // front to back: pen, mug, notebook, laptop, plant
  if (inPen(x, y)) return near(x, y, PEN[0], PEN[1], .45) ? .9 : .6
  if (inMug(x, y)) {
    // black ceramic: a lit rim ellipse, coffee inside it, one specular stripe down the lamp side of the cylinder
    const rim = len(mugE(x), (y - MUG_TOP) / 3.6)
    if (Math.abs(rim - 1) < .2) return .85
    if (rim < 1) return .02
    // a cylinder lit from the left: Lambert across its width, a specular stripe near the lit side
    const e = mugE(x), lambert = Math.max(0, -.7 * e + .7 * Math.sqrt(1 - e * e))
    return Math.abs(e + .55) < .09 ? .62 : .02 + .3 * lambert ** 2
  }
  if (inHandle(x, y)) return handleR(x, y) > .78 && y < HANDLE[1] + 2 ? .5 : .05
  if (inNotebook(x, y)) {
    // dark cover outlined all round: page block on the two near edges, the lamp on the far ones, an elastic band
    if (near(x, y, NOTEBOOK[1], NOTEBOOK[2], 1.3) || near(x, y, NOTEBOOK[2], NOTEBOOK[3], 1.3)) return .72
    if (near(x, y, NOTEBOOK[0], NOTEBOOK[1], 1.1) || near(x, y, NOTEBOOK[0], NOTEBOOK[3], 1.1)) return .45
    if (near(x, y, [57, 97], [35, 103], .6)) return .3
    return .1
  }
  if (inLaptop(x, y)) {
    // brushed aluminium lid, brightest toward the lamp, a crisp bevel on the lamp-facing edge, a dark logo
    if (near(x, y, LAPTOP[0], LAPTOP[1], 1.2)) return 1
    if (len((x - 94) / 1.3, y - 80.5) < 2.8) return .22
    return .78 - .25 * clamp((x - 54) / 80) - .1 * clamp((y - 63) / 35) + .03 * Math.sin((x + y) * .9)
  }
  // the lid's two-cell side face under its near edges
  if (inLaptop(x, y - 2) && y > along([LAPTOP[0], LAPTOP[3], LAPTOP[2]], x)) return .3
  if (inPot(x, y)) return y < 57.5 ? .75 : inPot(x - 1.5, y) ? .1 : .45
  if (inLeaf(x, y)) return near(x, y, STEM, LEAVES[2], .5) ? .9 : .72
  // silhouette pass: a 1-cell void moat around every bright object
  if (bright(x - 1, y) || bright(x + 1, y) || bright(x, y - 1) || bright(x, y + 1) || inLeaf(x + 1, y + 1) || inLeaf(x - 1, y - 1)) return 0
  // lamp pool on the desk (the wall behind it stays dark), objects' shadows falling to the lower right
  const pool = Math.exp(-(((x - 66) / 44) ** 2 + ((y - 80) / 34) ** 2) / 2)
  const lum = y < 40 ? .04 + .06 * pool : .07 + .42 * pool
  return caster(x - 3, y - 2) ? lum * .3 : lum
}
const deskDot = (h: number) => .25 + .75 * h
/** The desk never changes: `toneRamp` evaluates each cell once and splits the pool into dithered tone steps. */
const DESK = toneRamp(cells(desk, [0, 16, N, 128]), [
  { at: .06, tone: 'faint', value: deskDot }, { at: .2, blend: .05, tone: 'mid', value: deskDot },
  { at: .38, blend: .06, tone: 'idle', value: deskDot }, { at: .7, tone: 'value', value: deskDot },
])
const corner = (x: number, y: number, dx: number, dy: number) => [T.hrule(dx > 0 ? x : x - 8, y, 9), T.vrule(x, dy > 0 ? y : y - 8, 9)]
/** Detection box: four 4-cell corner brackets on the box's exact cells. */
const brackets = ([x0, y0, x1, y1]: Box, arm = 4) => [
  T.hrule(x0, y0, arm), T.vrule(x0, y0, arm), T.hrule(x1 - arm + 1, y0, arm), T.vrule(x1, y0, arm),
  T.hrule(x0, y1, arm), T.vrule(x0, y1 - arm + 1, arm), T.hrule(x1 - arm + 1, y1, arm), T.vrule(x1, y1 - arm + 1, arm),
]
export const visionCamera: WidgetPreset = {
  id: 'vision-camera', name: 'Vision Camera', label: 'VISION CAMERA', numbered: true, group: 'composite', inset: 'dark', chrome: 'dots', grid: TILE, style: photoStyle,
  layers: () => [
    num(visionCamera), ...menuGlyph,
    ...DESK,
    ...[...corner(4, 21, 1, 1), ...corner(139, 21, -1, 1), ...corner(4, 123, 1, -1), ...corner(139, 123, -1, -1)].map(f => layer(f, 'value')),
    ...DETECT.flatMap(([s, box, [x, y]]) => [...brackets(box).map(f => layer(f, 'idle')), ...tag(x, y, s)]),
    layer(cap('SCENE CONFIDENCE', 1, 138), 'idle'),
    layer(T.dots([[125, 140.5]], 2.6), 'active'), layer(cap('92%', 143, 138, 'right'), 'value'),
  ],
}

// ── 09 DeerFlow agent ───────────────────────────────────────────────────────────────────────────
const DEER_HEAD = [
  '.#...........#.', '.#.#.......#.#.', '.#.#.......#.#.', '##.#.#...#.#.##', '.####.#.#.####.', '....##...##....', '.....#####.....',
  '....#######....', '....##.#.##....', '.....#####.....', '.....#####.....', '......###......', '......###......', '.......#.......',
]
const DEER_C: Pt = [111, 50]
const CPU = [['CPU', '18%'], ['MEM', '42%'], ['NET', '23 KB/S'], ['TEMP', '37°C']]
const CPU_X = [0, 34, 68, 120]
export const deerflowAgent: WidgetPreset = {
  id: 'deerflow-agent', name: 'DeerFlow Agent', label: 'DEERFLOW AGENT', numbered: true, group: 'composite', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  defaults: { progress: 0.72 },
  layers: ({ data, t }) => {
    // two dotted halos with a brightness sweep running around them
    const sweep = (phase: number) => cells((x, y) => { const a = Math.atan2(x - DEER_C[0], DEER_C[1] - y); return .35 + .65 * (.5 + .5 * Math.cos(a - t * 1.2 - phase)) })
    const head = T.lattice(1.8, DEER_C[0] - 13.5, DEER_C[1] - 12)
    const dots = Math.floor(t * 2) % 4
    return [
      num(deerflowAgent), ...waveGlyph,
      layer(T.big('ACTIVE', 0, 28, { lattice: 2 }), 'active'),
      layer(cap('RUNNING AGENT', 1, 53), 'value'),
      ...Array.from({ length: dots }, (_, i) => layer(T.dots([[1 + capW('RUNNING AGENT') + 2.5 + i * 2.6, 57.5]], .9), 'value')),
      layer({ ...T.dotRing(...DEER_C, 27, { spacing: 4.2, size: 1.7 }), field: sweep(0) }, 'active'),
      layer({ ...T.dotRing(...DEER_C, 21.5, { spacing: 4.2, size: 1.3 }), field: sweep(1.4) }, 'active'),
      layer(head.at(head.sprite(DEER_HEAD, 0, 0)), 'active'),
      layer(cap('TASK PROGRESS', 1, 92), 'idle'), layer(T.big(`${Math.round(data.progress * 100)}%`, 143.5, 90, { lattice: 1.15, align: 'right' })),
      layer(T.dotLine(1.5, 104.5, 142, 104.5, { spacing: 1.4, size: 2.2 }), 'faint'),
      layer(T.dotLine(1.5, 104.5, 1.5 + 140.5 * data.progress, 104.5, { spacing: 1.4, size: 2.2 }), 'active'),
      layer(T.hrule(0, 115, 144), 'faint'),
      ...CPU.flatMap(([k, v], i) => [
        layer(cap(k, CPU_X[i] + 1, 124), 'idle'), layer(T.text(v, CPU_X[i] + 1, 134)),
        ...(i ? [layer(T.vrule(CPU_X[i] - (i === 3 ? 5 : 4), 122, 21), 'faint')] : []),
      ]),
    ]
  },
}

// ── 10 X-ray belt (#461): ./mosaic-xray.ts ──────────────────────────────────────────────────────────────────────
export const xrayBelt: WidgetPreset = {
  id: 'xray-belt', name: 'X-Ray Belt', label: 'X-RAY BELT', numbered: true, group: 'photo', chrome: 'dots', inset: 'dark', animated: true, concept: false,
  grid: TILE, style: photoStyle, defaults: { scrub: 0, clear: 0, belt: 0 }, controls: xrayControls, playing: xrayPlaying,
  localState: xrayHasState, prepare: prepareXray,
  credit: { by: ['Mattes'], title: 'X-ray luggage screening at Suvarnabhumi Airport (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Luggage_screening_at_VTBS.JPG', note: 'mood: packed bags on a scanner screen' },
  layers: ctx => [num(xrayBelt), ...menuGlyph, ...xrayLayers(ctx)],
}

export const mosaicBoard = numberBoard([thermalMonitor, evCharge, codexUsage, fitnessRings, henrySleep, miniGame, aiAssistant, visionCamera, deerflowAgent, xrayBelt])
