/**
 * CREST in dots: a run state → layers on the 144² TILE card. The hills are one field on a coarse 3-cell lattice that
 * scrolls in whole lattice steps (a bright crest line over speckled soil), a far ridge drifts behind on a 4-cell
 * lattice at a third of the speed, and the rover is a few dozen big dot sites placed at its exact (sub-cell) pose:
 * deck, cab with the driver's head, a whip antenna that sways, two eight-dot wheels with turning spokes. The fuel
 * can is the card's one red element. HUD: name and fuel gauge top left, metres top right.
 */
import { hash01 } from '../../engine/math'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { Field, Layer } from '../../engine/types'
import { TILE, layer, layoutFor, type LatticeField } from '../../widgets/types'
import { ground } from './terrain'
import { AX, AY, R, canX, type Run } from './sim'

const T = layoutFor(TILE)
type Pt = [number, number]
/** Cells per metre, and where the camera's point sits on the card. */
export const SCALE = 9
const CX = 54, CY = 92
/** Terrain lattice (cells per dot) and the far ridge's. */
const K = 3, KF = 4
const LAND = latticeGrid(TILE, K), FAR = latticeGrid(TILE, KF)
const N = TILE.cols - 1

interface View { sx: number; sy: number }
/** The camera snapped to whole terrain-lattice steps, so the hills scroll without shimmer. */
const viewOf = (s: Run): View => ({ sx: Math.round((s.cam[0] * SCALE) / K) * K, sy: Math.round((s.cam[1] * SCALE) / K) * K })
const colOf = (v: View, x: number) => CX + x * SCALE - v.sx
const rowOf = (v: View, y: number) => CY - (y * SCALE - v.sy)

const gy: [number, number] = [0, 0]
/** Surface row (card cells) per terrain lattice column. */
function surface(s: Run, v: View, out: Float64Array): Float64Array {
  for (let c = 0; c < LAND.cols; c++) out[c] = rowOf(v, ground(s.T, (c * K + 1 - CX + v.sx) / SCALE, gy)[0])
  return out
}

/** The hills: crest line, a shoulder, then soil speckled by world position (the speckle travels with the ground). */
function land(hr: Float64Array, v: View): LatticeField {
  const wc = v.sx / K, wr = v.sy / K
  const field: Field = (u, w) => {
    const c = Math.round(u * (LAND.cols - 1)), r = Math.round(w * (LAND.rows - 1)), d = (r * K + 1 - hr[c]) / K
    if (d < -.15) return 0
    if (d < .85) return .95
    if (d < 1.85) return .62
    return hash01((c + wc) * 7 + 3, r - wr) < .2 ? .2 : d < 5 ? .42 : .32
  }
  return { field, lattice: K, origin: [0, 0] }
}

/** The far ridge: one bright line and a sparse fill, hidden wherever the near hills stand in front. */
function ridge(s: Run, hr: Float64Array): LatticeField {
  const off = Math.round((s.cam[0] * SCALE * .35) / KF)
  const field: Field = (u, w) => {
    const c = Math.round(u * (FAR.cols - 1)), r = Math.round(w * (FAR.rows - 1)), x = c * KF + 1.5, y = r * KF + 1.5
    if (y > hr[Math.min(LAND.cols - 1, Math.round(x / K))] - 2) return 0
    const wx = (c + off) * .21, top = 64 + 7 * Math.sin(wx) + 4 * Math.sin(wx * 2.3 + 1.7) + 2 * Math.sin(wx * 5.1)
    const d = y - top
    return d < -2 ? 0 : d < 2 ? .55 : (c + r) % 2 === 0 && d < 26 ? .3 : 0
  }
  return { field, lattice: KF, origin: [0, 0] }
}

// ── the rover, in chassis-local metres (x forward, y up); one unit = 0.36 m ─────────────────────────────────────
const U = .36
const unit = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x * U, y * U])
/** A low deck with a hood up front, a roll cage over the driver, a whip antenna at the back. */
const DECK = unit([...[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(x => [x, 0] as Pt), [1.5, 1], [2.5, 1], [3.5, 1], [4.4, .9]])
const CAGE = unit([[-4, 1], [-4, 2], [0, 1], [0, 2], [-4, 3], [-3, 3], [-2, 3], [-1, 3], [0, 3]])
const HEAD = unit([[-2, 1.7]])
const MAST = unit([[-5, 1], [-5.4, 2]]), TIP = unit([[-5.8, 3], [-6.2, 4]])

const place = (s: Run, v: View, pts: Pt[], sway = 0): Pt[] => {
  const ca = Math.cos(s.a), sa = Math.sin(s.a)
  return pts.map(([x, y], i) => {
    const lx = x + sway * (i + 1)
    return [colOf(v, s.x + lx * ca - y * sa), rowOf(v, s.y + lx * sa + y * ca)]
  })
}
/** Each wheel: eight tread dots (one darker, so the turn shows) round a hub; a strut dot halfway to the deck. */
function wheels(s: Run, v: View) {
  const tread: Pt[] = [], marks: Pt[] = [], hubs: Pt[] = [], struts: Pt[] = []
  const ca = Math.cos(s.a), sa = Math.sin(s.a)
  for (let i = 0; i < 2; i++) {
    const wh = s.wheels[i], x = colOf(v, wh.x), y = rowOf(v, wh.y), r = R * SCALE
    for (let k = 0; k < 8; k++) { const q = -wh.turn + (k * Math.PI) / 4; (k ? tread : marks).push([x + r * Math.cos(q), y - r * Math.sin(q)]) }
    hubs.push([x, y])
    const ax = colOf(v, s.x + AX[i] * ca - AY * sa), ay = rowOf(v, s.y + AX[i] * sa + AY * ca)
    struts.push([(ax + x) / 2, (ay + y) / 2])
  }
  return { tread, marks, hubs, struts }
}

/** A fuel can standing on the ground at x: a 2 × 3 block of red dots and a spout. */
function can(s: Run, v: View, x: number): Pt[] {
  const c = colOf(v, x), r = rowOf(v, ground(s.T, x, gy)[0]) - 2.2
  if (c < -4 || c > N + 4) return []
  return [[c - 1, r], [c + 1, r], [c - 1, r - 2], [c + 1, r - 2], [c - 1, r - 4], [c + 1, r - 4], [c + .6, r - 6]]
}

const pad = (n: number) => String(Math.max(0, Math.min(9999, Math.floor(n)))).padStart(4, '0')
export interface Hud {
  /** Blink phase on (attract / end prompts); false = the prompt is hidden this frame. */
  blink: boolean
  /** The screen over the run: attract title, end card, or nothing (playing). */
  screen: 'attract' | 'over' | 'play'
  best: number
  /** Fuel gauge blinks when low (off under reduced motion). */
  lowBlink: boolean
}

/** The whole card for a run state. */
export function crestLayers(s: Run, hud: Hud): Layer[] {
  const v = viewOf(s), hr = surface(s, v, new Float64Array(LAND.cols))
  const { tread, marks, hubs, struts } = wheels(s, v)
  const sway = Math.max(-.12, Math.min(.12, -.03 * s.w - .004 * s.vx))
  const cans = [s.can, s.can + 1].flatMap(i => can(s, v, canX(s.T, i)))
  const fuel = Math.ceil(s.fuel * 10 - 1e-9), low = s.fuel < .25
  const out: Layer[] = [
    layer(ridge(s, hr), 'faint'),
    layer(land(hr, v)),
    layer(T.dots(struts, 1.6, undefined, 0), 'mid'),
    layer(T.dots(place(s, v, DECK), 2.5, undefined, 0)),
    layer(T.dots(place(s, v, CAGE), 2, undefined, 0), 'idle'),
    layer(T.dots(place(s, v, HEAD), 2.6, undefined, 0)),
    layer(T.dots(place(s, v, MAST, sway), 1.4, undefined, 0), 'mid'),
    layer(T.dots(place(s, v, TIP, sway * 1.6), 1.8, undefined, 0)),
    layer(T.dots(tread, 2.4, undefined, 0)),
    layer(T.dots(marks, 2.4, undefined, 0), 'mid'),
    layer(T.dots(hubs, 2.2, undefined, 0), 'mid'),
    ...(cans.length ? [layer(T.dots(cans, 1.6, undefined, 0), 'active')] : []),
    // HUD: name, fuel gauge, metres
    layer(T.big('CREST', 5, 5, { lattice: .92 }), 'idle'),
    layer(T.dots(Array.from({ length: fuel }, (_, i) => [6 + i * 3, 16] as Pt), 1.5), low && hud.lowBlink ? 'mid' : 'value'),
    layer(T.dots(Array.from({ length: 10 - fuel }, (_, i) => [6 + (fuel + i) * 3, 16] as Pt), 1.5), 'faint'),
    layer(T.big(`${pad(s.dist)}M`, 139, 5, { lattice: .92, align: 'right' }), 'idle'),
  ]
  if (hud.screen === 'attract') {
    if (hud.blink) out.push(layer(T.big('PRESS GAS', 72, 30, { lattice: 1, align: 'center' })))
    if (hud.best > 0) out.push(layer(T.text(`BEST ${pad(hud.best)}M`, 72, 42, { align: 'center' }), 'mid'))
  } else if (hud.screen === 'over') {
    out.push(layer(T.big(s.over === 'fuel' ? 'NO FUEL' : 'FLIPPED', 72, 26, { lattice: 1.3, align: 'center' })))
    out.push(layer(T.text(`${pad(s.dist)}M  BEST ${pad(Math.max(hud.best, s.dist))}M`, 72, 42, { align: 'center' }), 'mid'))
    if (hud.blink) out.push(layer(T.big('PRESS GAS', 72, 52, { lattice: 1, align: 'center' }), 'idle'))
  }
  return out
}
