/**
 * Sankey (#674): sources in a column on the left, uses on the right, one ribbon per flow between them. A node's height
 * is its value times `k` (cells per unit), so a ribbon is as wide as its flow at both ends, and the ribbons leaving a
 * node stack inside it with no gap and no overlap. Node values are the sums of their flows, so the two columns always
 * add up to the same total.
 *
 * A ribbon is drawn as an even band of dots: whole dot rows `pitch` apart that follow its S-curve, on dot columns
 * `pitch` apart along x. Pulses travel each band at one speed, one per `every` units of flow, so a thick ribbon
 * carries more of them. Positions are a pure function of t.
 */
import type { Tone } from '../types'
import { emptyChart, type Chart, type Mark, type Pt } from './marks'
import { pickIndex } from './readout'

export interface SankeySpec {
  /** Columns of the node bars: sources at x0, uses at x1. Ribbons run between them, `inset` cells clear of each bar. */
  x0: number; x1: number; inset: number
  /** Both columns are centred on the middle of rows top … base. */
  top: number; base: number
  /** Cells between two nodes of a column, and cells per unit of value. */
  gap: number; k: number
  /** Ribbon bands: dot columns and rows `pitch` apart, dots `fillSize` big. */
  pitch: number; fillSize: number
  /** Node bars: their dots' size (on the bands' lattice). */
  bar: { size: number }
  /** Pulses: their dots' size, speed in cells per second along x, and one pulse per `every` units of flow. */
  dot: { size: number; speed: number; every: number }
}
/** A node: its column (0 sources, 1 uses), value and rows y0 … y1. Node ids run sources first, then uses. */
export interface SankeyNode { side: 0 | 1; value: number; y0: number; y1: number }
/** A ribbon from source `s` to use `t` (node ids), its value and its rows at both ends. */
export interface SankeyLink { s: number; t: number; value: number; sy0: number; sy1: number; ty0: number; ty1: number }
export interface SankeyLayout { nodes: SankeyNode[]; links: SankeyLink[] }

const clean = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0)

/** Nodes and ribbons for `flows[source][use]`. Ribbons leave a source in use order and reach a use in source order. */
export function sankeyLayout(flows: readonly (readonly number[])[], s: SankeySpec): SankeyLayout {
  const S = flows.length, U = S ? Math.max(...flows.map(r => r.length)) : 0
  const f = (i: number, j: number) => clean(flows[i]?.[j] ?? 0)
  const src = Array.from({ length: S }, (_, i) => Array.from({ length: U }, (_, j) => f(i, j)).reduce((a, b) => a + b, 0))
  const use = Array.from({ length: U }, (_, j) => Array.from({ length: S }, (_, i) => f(i, j)).reduce((a, b) => a + b, 0))
  const mid = (s.top + s.base) / 2
  const stack = (vs: number[], side: 0 | 1): SankeyNode[] => {
    const h = vs.reduce((a, v) => a + v * s.k, 0) + s.gap * Math.max(0, vs.length - 1)
    let y = mid - h / 2
    return vs.map(value => { const y0 = y; y += value * s.k; const n: SankeyNode = { side, value, y0, y1: y }; y += s.gap; return n })
  }
  const nodes = [...stack(src, 0), ...stack(use, 1)], out = nodes.map(n => n.y0), inn = nodes.map(n => n.y0), links: SankeyLink[] = []
  for (let i = 0; i < S; i++) for (let j = 0; j < U; j++) {
    const value = f(i, j), w = value * s.k
    if (!(value > 0)) continue
    const t = S + j
    links.push({ s: i, t, value, sy0: out[i], sy1: out[i] + w, ty0: inn[t], ty1: inn[t] + w })
    out[i] += w; inn[t] += w
  }
  return { nodes, links }
}

/** Smoothstep: the ribbon's S-curve from 0 to 1, flat at both ends. */
const curve = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
/**
 * Dot rows across ribbon `l`: one row per `pitch` of its width, less one, so two ribbons that meet at a node keep a
 * blank row between them (their outer rows are 1.5 to 2.5 pitches apart). At least one row.
 */
export const bandRows = (l: SankeyLink, s: SankeySpec) => Math.max(1, Math.round((l.sy1 - l.sy0) / s.pitch) - 1)
/**
 * Row of dot row `m` of `R` across ribbon `l` at x. Every ribbon's rows sit on one lattice, `pitch` apart from `top`,
 * so crossing ribbons share dot positions and nothing lands between two rows: the band is the `R` lattice rows nearest
 * its S-curve, and its edges step a whole row at a time.
 */
export function rowAt(l: SankeyLink, s: SankeySpec, x: number, m: number, R: number): number {
  const xa = s.x0 + s.inset, xb = s.x1 - s.inset, e = curve((x - xa) / (xb - xa))
  const sc = (l.sy0 + l.sy1) / 2, tc = (l.ty0 + l.ty1) / 2, first = sc + (tc - sc) * e - ((R - 1) / 2) * s.pitch
  return s.top + (Math.round((first - s.top) / s.pitch) + m) * s.pitch
}

/** Fractional part, for the pulses' loop. */
const frac = (x: number) => x - Math.floor(x)

export interface SankeyView {
  /** Seconds on the motion clock (0 holds every pulse still). */
  t: number
  /** 0 … 1: how far the ribbons have grown in from the left. */
  reach: number
  /** Tones: the picked path's ribbons and pulses, and the rest. */
  tones: { lit: Tone; rest: Tone; litDot: Tone; restDot: Tone }
}

/**
 * The ribbons as marks, and each node's middle as its anchor. `pick` is a node id; its ribbons are the lit path.
 * `bands` holds each ribbon's drawn sites (band and pulse dots), for the checks.
 *
 * Every ribbon is an even band: dot columns `pitch` apart along x (the same columns for every ribbon), `bandRows`
 * rows a column on one lattice, all one size and one tone. Where ribbons cross, the one on top (the lit path, then
 * the thicker) keeps its dots and the one below leaves a blank lattice row either side of it, so the crossing reads as one band over
 * another. Pulses travel each ribbon: a column of the band in the brighter tone, one per `dot.every` units of flow,
 * stepping column to column. Bars and labels are the card's.
 */
export function sankeyChart(lay: SankeyLayout, pick: number, s: SankeySpec, v: SankeyView): Chart & { lit: boolean[]; bands: Pt[][] } {
  const n = lay.nodes.length, hot = pickIndex(pick, n)
  if (!n) return { ...emptyChart(), lit: [], bands: [] }
  const xa = s.x0 + s.inset, xb = s.x1 - s.inset, span = xb - xa, cols = Math.max(1, Math.round(span / s.pitch))
  const lit = lay.links.map(l => l.s === hot || l.t === hot), reach = Math.max(0, Math.min(1, v.reach))
  const last = Math.min(cols, Math.floor(reach * cols + 1e-9)), clear = s.pitch + 1e-6
  // top first: the lit path, then thicker ribbons over thinner ones
  const order = lay.links.map((_, i) => i).sort((a, b) => Number(lit[b]) - Number(lit[a]) || lay.links[b].value - lay.links[a].value || a - b)
  // per column, the rows [lo, hi] the ribbons above already hold
  const held: [number, number][][] = Array.from({ length: cols + 1 }, () => [])
  const band: Pt[][] = [[], []], pulse: Pt[][] = [[], []], bands: Pt[][] = lay.links.map(() => [])
  for (const li of order) {
    const l = lay.links[li], R = bandRows(l, s), on = lit[li] ? 1 : 0
    const count = Math.max(1, Math.round(l.value / s.dot.every)), shift = frac(li * .618), hits = new Set<number>()
    for (let q = 0; q < count; q++) hits.add(Math.round(frac((q + shift) / count + (v.t * s.dot.speed) / span) * cols))
    for (let c = 0; c <= last; c++) {
      const x = xa + (c * span) / cols, lo = rowAt(l, s, x, 0, R), hi = rowAt(l, s, x, R - 1, R)
      for (let m = 0; m < R; m++) {
        const y = lo + m * s.pitch
        if (held[c].some(([a, b]) => y > a - clear && y < b + clear)) continue
        const p: Pt = [x, y]
        ;(hits.has(c) ? pulse : band)[on].push(p); bands[li].push(p)
      }
      held[c].push([lo, hi])
    }
  }
  const marks: Mark[] = [
    { sites: band[0], size: s.fillSize, tone: v.tones.rest }, { sites: pulse[0], size: s.dot.size, tone: v.tones.restDot },
    { sites: band[1], size: s.fillSize, tone: v.tones.lit }, { sites: pulse[1], size: s.dot.size, tone: v.tones.litDot },
  ]
  const x = (side: 0 | 1) => (side ? s.x1 : s.x0)
  return { marks, labels: [], anchors: lay.nodes.map((nd): Pt => [x(nd.side), (nd.y0 + nd.y1) / 2]), pick: hot, lit, bands }
}

/**
 * A node's bar: big sites on the ribbons' lattice rows inside its rows (the row nearest its middle for a node thinner
 * than the pitch), so the bar's dots line up with the bands leaving it.
 */
export function nodeBar(nd: SankeyNode, s: SankeySpec): Pt[] {
  if (!(nd.value > 0)) return []
  const x = nd.side ? s.x1 : s.x0, k0 = Math.ceil((nd.y0 - s.top) / s.pitch - 1e-9), k1 = Math.floor((nd.y1 - s.top) / s.pitch + 1e-9)
  if (k1 < k0) return [[x, s.top + Math.round(((nd.y0 + nd.y1) / 2 - s.top) / s.pitch) * s.pitch]]
  return Array.from({ length: k1 - k0 + 1 }, (_, i): Pt => [x, s.top + (k0 + i) * s.pitch])
}

/** The node nearest to (x, y): the column on x's side of the middle, then the node whose rows are closest to y. */
export function sankeyNodeAt(lay: SankeyLayout, s: SankeySpec, x: number, y: number): number {
  const side = x < (s.x0 + s.x1) / 2 ? 0 : 1
  let best = -1, d = Infinity
  lay.nodes.forEach((nd, i) => {
    if (nd.side !== side) return
    const e = y < nd.y0 ? nd.y0 - y : y > nd.y1 ? y - nd.y1 : 0
    if (e < d) { d = e; best = i }
  })
  return best
}
