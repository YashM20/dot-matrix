/**
 * MOSAIC · the photo-like cards: 01 THERMAL MONITOR (a mug in a thermal camera), 02 EV CHARGE (a black sedan lit by
 * the charger's work light) and 08 VISION CAMERA (a desk under one lamp, with detections). Each is a procedural
 * luminance field in cell space, lit once and split into tones by `toneRamp`.
 */
import { clamp, hash01, len, smoothstep } from '../../engine/math'
import { cellU } from '../../engine/sampler/gridSampler'
import { TILE, layer, toneRamp, type WidgetPreset } from '../types'
import { runWarm, type WarmRunner } from '../slices'
import type { Layer } from '../../engine/types'
import {
  N, T, TAG_H, along, bbox, boltGlyph, cap, cells, dotPath, frame, inPoly, menuGlyph, num, photoStyle, segDist, tag, tagW,
  type Box, type Pt,
} from './mosaic-kit'

/**
 * A still field's value at every card cell of `box`, worked out a few rows at a time before the first draw (`prepare`,
 * #794), so `toneRamp`'s fill reads a table instead of lighting thousands of cells inside the card's first sample. A cell
 * is read from the table only at the exact point the sampler asks for (`cellU(c) * N`, the same arithmetic as the
 * fill), so the values are the ones `f` gives; any other point, or a draw before the warm-up is done, works it out
 * directly.
 */
function rowTable(f: (x: number, y: number) => number, box: Box) {
  const { cols: COLS, rows: ROWS } = TILE, table = new Float64Array(COLS * ROWS)
  let next = box[1]
  /** Work out the next `n` rows. True while rows remain. */
  const step = (n: number): boolean => {
    for (let k = 0; k < n && next <= box[3]; k++, next++) {
      const y = cellU(next, ROWS) * N
      for (let c = box[0]; c <= box[2]; c++) table[next * COLS + c] = f(cellU(c, COLS) * N, y)
    }
    return next <= box[3]
  }
  const left = () => Math.max(0, box[3] + 1 - next)
  return {
    at: (x: number, y: number) => {
      const c = Math.round(x), r = Math.round(y)
      if (r < box[1] || r > box[3] || c < box[0] || c > box[2] || x !== cellU(c, COLS) * N || y !== cellU(r, ROWS) * N) return f(x, y)
      // the first draw came before the warm-up finished: the rest now (the table then serves every later read)
      if (r >= next) step(Infinity)
      return table[r * COLS + c]
    },
    left,
    step,
  }
}
/**
 * `prepare` for a card whose `ramp` (a `toneRamp`) reads `table`: the table's rows, about 4 ms of them a task, then in a
 * task of its own the ramp's one pass over its cells. `toneRamp` makes that pass on first use, which was the first read
 * of its bounds: the dot estimate in the card's first-draw effect (Thermal Monitor's was most of a 58 ms task on /mosaic/
 * at 4x, #794). Undefined once both are done. Without a `ramp`, the rows only: Vision Camera's card page warms ahead of
 * the page's render, and its 16,272-cell pass there measured a little worse than leaving it to the draw.
 */
function warmRamp(table: ReturnType<typeof rowTable>, ramp?: Layer[]): () => WarmRunner | undefined {
  let filled = !ramp
  return () => (table.left() || !filled ? runWarm(() => {
    if (table.left()) {
      const end = performance.now() + 4
      while (table.step(1) && performance.now() < end);
      return true
    }
    // the bounds' getter makes the pass (once; a draw that came first made it already)
    if (!filled) { void ramp![0].field.bounds; filled = true }
    return false
  }) : undefined)
}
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
// mugHeat at each cell of the panel, worked out in row slices before the first draw (`rowTable`, #794)
const heatLit = rowTable(mugHeat, PANEL)
/** Rows of the panel still to work out (a check reads it). */
export const heatRowsLeft = heatLit.left
const HEAT = toneRamp(cells(heatLit.at, PANEL), [
  { at: .05, tone: 'mid', value: h => .25 + h * 1.2 },
  { at: .42, tone: 'active', value: h => .45 + .55 * clamp((h - .42) / .3) },
  { at: .76, blend: .2, tone: 'value', value: h => .7 + .3 * clamp((h - .9) / .1) },
])
export const thermalMonitor: WidgetPreset = {
  id: 'thermal-monitor', name: 'Thermal Monitor', label: 'THERMAL MONITOR', numbered: true, group: 'photo', chrome: 'dots', grid: TILE, style: photoStyle,
  prepare: warmRamp(heatLit, HEAT),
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
/**
 * The car's light at every card cell of its box, lit in row slices before the first draw. `toneRamp` lit all 7,200
 * cells inside the card's first sample: on /dashboards/ that was the longest frame a tap waited in (49 ms of sampling
 * at 4x CPU).
 */
const CAR_BOX: Box = [0, 48, N, 97], carLit = rowTable(car, CAR_BOX)
/** Rows of the car still to light (a check reads it). */
export const carRowsLeft = carLit.left
const CAR = toneRamp(cells(carLit.at, CAR_BOX), [
  { at: .05, tone: 'faint', value: carDot }, { at: .16, tone: 'mid', value: carDot },
  { at: .34, tone: 'idle', value: carDot }, { at: .62, tone: 'value', value: carDot },
])
export const evCharge: WidgetPreset = {
  id: 'ev-charge', name: 'EV Charge', label: 'EV CHARGE', numbered: true, group: 'icon', inset: 'dark', chrome: 'dots', grid: TILE, style: photoStyle,
  defaults: { charge: 0.78 },
  prepare: warmRamp(carLit, CAR),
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
/**
 * The desk never changes: `toneRamp` evaluates each cell once and splits the pool into dithered tone steps. Its 16,272
 * cells are worked out in row slices before the first draw (`rowTable`): in the first sample they were
 * /widget/vision-camera/'s longest task.
 */
const DESK_BOX: Box = [0, 16, N, 128], deskLit = rowTable(desk, DESK_BOX)
/** Rows of the desk still to work out (a check reads it). */
export const deskRowsLeft = deskLit.left
const DESK = toneRamp(cells(deskLit.at, DESK_BOX), [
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
  prepare: warmRamp(deskLit),
  layers: () => [
    num(visionCamera), ...menuGlyph,
    ...DESK,
    ...[...corner(4, 21, 1, 1), ...corner(139, 21, -1, 1), ...corner(4, 123, 1, -1), ...corner(139, 123, -1, -1)].map(f => layer(f, 'value')),
    ...DETECT.flatMap(([s, box, [x, y]]) => [...brackets(box).map(f => layer(f, 'idle')), ...tag(x, y, s)]),
    layer(cap('SCENE CONFIDENCE', 1, 138), 'idle'),
    layer(T.dots([[125, 140.5]], 2.6), 'active'), layer(cap('92%', 143, 138, 'right'), 'value'),
  ],
}
