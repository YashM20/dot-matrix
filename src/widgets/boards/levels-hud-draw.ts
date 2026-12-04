/**
 * LEVELS · LOCK-ON (#462): the pieces a frame is drawn from. The eye (the baked city, a dot per card cell), its bezel and
 * compass ring, the radar sweep along the rim, the four corner readouts, the targets, the brackets and the burst.
 * Every piece is coarse dot sites or a lattice; the one red is the brackets while the lock holds.
 */
import type { Field, Layer } from '../../engine/types'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { TILE, layer, layoutFor, type LatticeField } from '../types'
import { bakeCity, type CityView } from './levels-hud-city'

const T = layoutFor(TILE)
type Pt = [number, number]
const TAU = Math.PI * 2

/** The eye: centre, the city's radius, the bezel's two rings and the compass ring (card cells). */
export const EYE = { x: 72, y: 72, r: 45, inner: 47.5, outer: 50.5, ticks: 54.5 } as const
/** The city's lattice: one site every K cells across the card. */
export const K = 1, NK = Math.floor((TILE.cols - 1) / K) + 1

const sites = (pts: Pt[], size: number): LatticeField => ({ field: () => 1, sites: pts, size })
const polar = (r: number, a: number): Pt => [EYE.x + r * Math.sin(a), EYE.y - r * Math.cos(a)]
const line = (x0: number, y0: number, x1: number, y1: number, sp: number): Pt[] => {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / sp)), out: Pt[] = []
  for (let i = 0; i <= n; i++) out.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n])
  return out
}

// ── the eye ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const city = new Float32Array(NK * NK), baked = new Float32Array(NK * NK)
let bakedFor = ''
const grid = latticeGrid(TILE, K, [0, 0])
const cityField: Field = (u, v) => city[Math.round(v * (grid.rows - 1)) * NK + Math.round(u * (grid.cols - 1))] ?? 0
// the sampler reads the buffer straight (a raster on the lattice's own grid), and only the eye's square
cityField.cells = { data: city, cols: NK, rows: NK }
const edge = (c: number) => Math.min(NK - 1, Math.max(0, Math.round(c / K)))
cityField.bounds = [edge(EYE.x - EYE.r - K), edge(EYE.y - EYE.r - K), edge(EYE.x + EYE.r + K), edge(EYE.y + EYE.r + K)]
/** A disk of clear air: centre and radius in card cells. */
export type Air = readonly [x: number, y: number, r: number]
/**
 * The city under the eye, dark inside each `air` disk (the air around each drone). The view moves in whole sites, so
 * one bake serves every frame until it steps; the disks are stamped on a copy each frame.
 */
export function eyeLayer(view: CityView, air: readonly Air[] = []): Layer {
  const key = `${view.x},${view.y},${view.scale},${view.alt}`
  if (key !== bakedFor) { bakeCity(view, K, NK, EYE.x, EYE.y, EYE.r, baked); bakedFor = key }
  city.set(baked)
  for (const [x, y, r] of air) {
    const lo = (c: number) => Math.max(0, Math.floor((c - r) / K)), hi = (c: number) => Math.min(NK - 1, Math.ceil((c + r) / K))
    for (let j = lo(y); j <= hi(y); j++) for (let i = lo(x); i <= hi(x); i++) {
      if ((i * K + K / 2 - x) ** 2 + (j * K + K / 2 - y) ** 2 < r * r) city[j * NK + i] = 0
    }
  }
  return layer({ field: cityField, lattice: K, origin: [0, 0] }, 'value')
}

/** The bezel: two heavy rings of big dots, the hardware around the glass. */
const BEZEL_IN = T.dotRing(EYE.x, EYE.y, EYE.inner, { spacing: 2.6, size: 2.2 })
const BEZEL_OUT = polarRing(EYE.outer, 3)
function polarRing(r: number, spacing: number): Pt[] {
  const n = Math.round((TAU * r) / spacing), out: Pt[] = []
  for (let i = 0; i < n; i++) out.push(polar(r, (i / n) * TAU))
  return out
}
/** The radar sweep: the arc of the outer bezel behind the beam, brightest at its head. */
function sweepSites(a: number): [Pt[], Pt[], Pt[]] {
  const head: Pt[] = [], mid: Pt[] = [], dark: Pt[] = []
  BEZEL_OUT.forEach((p, i) => {
    const pa = (i / BEZEL_OUT.length) * TAU, behind = (((a - pa) % TAU) + TAU) % TAU
    ;(behind < .3 ? head : behind < .9 ? mid : dark).push(p)
  })
  return [head, mid, dark]
}
/** Compass: north up (the map never turns), a tick every 10°, a long one every 30°, N at the top. */
const MINOR: Pt[] = [], MAJOR: Pt[] = []
for (let i = 0; i < 36; i++) {
  const a = (i / 36) * TAU
  if (i % 3) MINOR.push(polar(EYE.ticks, a))
  else if (i) MAJOR.push(polar(EYE.ticks - 1.2, a), polar(EYE.ticks + 1.3, a), polar(EYE.ticks + 3.8, a))
}
export function ringLayers(sweep: number): Layer[] {
  const [head, mid, dark] = sweepSites(sweep)
  return [
    layer(BEZEL_IN, 'mid'),
    layer(sites(dark, 2.6), 'mid'), layer(sites(mid, 2.6), 'idle'), layer(sites(head, 2.8), 'value'),
    layer(sites(MINOR, 1.3), 'mid'), layer(sites(MAJOR, 1.9), 'idle'),
    layer(T.big('N', EYE.x - 2.5, EYE.y - EYE.ticks - 4.5, { lattice: 1 }), 'value'),
  ]
}

// ── targets ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Kind = 'quad' | 'wing'
/** A quadcopter from above: four rotor rings, the X of its arms, a body. */
function quad(x: number, y: number, s: number): Layer[] {
  const hubs: Pt[] = [[x - s, y - s], [x + s, y - s], [x - s, y + s], [x + s, y + s]]
  const rotors: Pt[] = hubs.flatMap(([hx, hy]) => { const n = 9, o: Pt[] = []; for (let i = 0; i < n; i++) o.push([hx + s * .62 * Math.sin((i / n) * TAU), hy - s * .62 * Math.cos((i / n) * TAU)]); return o })
  return [
    layer(sites(rotors, 1.6), 'idle'),
    layer(sites(hubs.flatMap(([hx, hy]) => line(x, y, hx, hy, 2.2).slice(1)), 1.7), 'value'),
    layer(sites([[x - 1.1, y - 1.1], [x + 1.1, y - 1.1], [x - 1.1, y + 1.1], [x + 1.1, y + 1.1]], 2), 'value'),
  ]
}
/** A fixed-wing drone from above, nose up: a thin body with a bright nose, long swept wings, a short tailplane. */
const PLANE: [Pt[], number][] = [
  [line(0, -10, 0, 9, 2.2), 2.2],
  // each wing two rows deep (leading and trailing edge), so it reads as a surface across the body at any heading
  [[-1, 1].flatMap(sx => [...line(sx * 15, 2, 0, -2.5, 2.2), ...line(sx * 14, 4.4, sx * 2.2, 1.6, 2.2)]), 2],
  [line(-5.5, 9, 5.5, 9, 2.2), 1.8],
]
/** The plane turned to heading `a` (clockwise from north) about (x, y). */
function wing(x: number, y: number, a: number): Layer[] {
  const s = Math.sin(a), c = Math.cos(a), turn = (pts: Pt[]) => pts.map(([u, v]): Pt => [x + u * c - v * s, y + u * s + v * c])
  return [...PLANE.map(([pts, size]) => layer(sites(turn(pts), size), 'value')), layer(sites(turn([[0, -11.5]]), 2.8), 'value')]
}
export interface Target { kind: Kind; x: number; y: number; a: number }
export const targetLayers = (g: Target): Layer[] => (g.kind === 'quad' ? quad(g.x, g.y, 6) : wing(g.x, g.y, g.a))
/** The clear air around a drone: the city stays dark within this many cells, so the drone reads on its own. */
export const AIR: Record<Kind, number> = { quad: 13, wing: 17 }

/** Four L corners around (x, y): half-size `h`, arms `arm` long. */
export function brackets(x: number, y: number, h: number, arm: number): LatticeField {
  const pts: Pt[] = []
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    pts.push(...line(x + sx * h, y + sy * h, x + sx * (h - arm), y + sy * h, 2.4), ...line(x + sx * h, y + sy * h, x + sx * h, y + sy * (h - arm), 2.4).slice(1))
  }
  return sites(pts, 2.2)
}
/** The reticle: a ring and four ticks pointing in. */
export function reticle(x: number, y: number): Layer[] {
  const ring = T.dotRing(x, y, 5, { spacing: 2.6, size: 1.5 })
  return [layer(ring, 'value'), layer(sites([[x - 9, y], [x + 9, y], [x, y - 9], [x, y + 9]], 1.9), 'value')]
}
/** A burst u ∈ [0, 1) through its life: twelve dots flying out and shrinking. */
export function burst(x: number, y: number, u: number): Layer[] {
  const r = 3 + 15 * Math.sqrt(u), pts: Pt[] = []
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + .2; pts.push([x + r * Math.sin(a), y - r * Math.cos(a)]) }
  return [layer(sites(pts, 2.6 * (1 - u) + .6), u < .5 ? 'value' : 'idle'), ...(u < .25 ? [layer(sites([[x, y]], 5), 'value')] : [])]
}

// ── the corners ─────────────────────────────────────────────────────────────────────────────────────────────────────
const BIG = { lattice: 1.3 }, SMALL = { lattice: 1 }
/** Top left: the heading, in degrees. */
export function headingCorner(deg: number): Layer[] {
  return [layer(T.big('HDG', 4, 4, SMALL), 'idle'), layer(T.big(String(Math.round(((deg % 360) + 360) % 360)).padStart(3, '0'), 4, 14, BIG), 'value')]
}
/** The target card's bitmaps (7 × 7, on the corner's own lattice). */
const ICON: Record<Kind, string[]> = {
  quad: ['##...##', '##...##', '..#.#..', '...#...', '..#.#..', '##...##', '##...##'],
  wing: ['...#...', '..###..', '.#####.', '#######', '..###..', '...#...', '.#####.'],
}
/** Top right: the selected target's type word, its range and its bitmap; dashes while nothing is selected. */
export function targetCorner(kind: Kind | null, range: number): Layer[] {
  const g = T.lattice(1.6, 128.4, 4)
  return [
    ...(kind ? [layer(g.at(g.sprite(ICON[kind], 0, 0)), 'value')] : []),
    layer(T.big(kind ? kind.toUpperCase() : 'NONE', 124, 4, { ...SMALL, align: 'right' }), kind ? 'idle' : 'mid'),
    layer(T.big(kind ? `${Math.round(range)}M` : '---', 140, 17, { ...BIG, align: 'right' }), kind ? 'value' : 'mid'),
  ]
}
/** Bottom left: the energy steps, a staircase of bars, the lit ones charged. */
export function energyCorner(level: number, of = 5): Layer[] {
  const on: Pt[] = [], off: Pt[] = []
  for (let i = 0; i < of; i++) for (let j = 0; j <= i + 1; j++) for (const dx of [0, 2.6]) (i < level ? on : off).push([5 + i * 6.4 + dx, 139 - j * 3.2])
  return [layer(T.big('PWR', 4, 114, SMALL), 'idle'), layer(sites(on, 2.2), 'value'), layer(sites(off, 2.2), 'faint')]
}
/** The lock time as the corner shows it: one decimal, held at 9.9 past ten seconds. */
export const heldText = (held: number | null) => (held === null ? '-.-' : Math.min(9.9, Math.max(0, held)).toFixed(1))
/** Bottom right: the lock word, the three clicks and how long the lock has held. */
export function lockCorner(word: string, clicks: number, held: number | null): Layer[] {
  const pips: Pt[] = [[100, 133.5], [105.5, 133.5], [111, 133.5]]
  return [
    layer(T.big(word, 140, 114, { ...BIG, align: 'right' }), word === 'LOCK' ? 'value' : 'idle'),
    layer(sites(pips.slice(0, clicks), 2.6), 'value'), layer(sites(pips.slice(clicks), 2.2), 'faint'),
    layer(T.big(heldText(held), 140, 129, { ...BIG, align: 'right' }), held === null ? 'mid' : 'value'),
  ]
}
