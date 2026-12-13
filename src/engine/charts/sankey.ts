/**
 * Sankey (#674): sources in a column on the left, uses on the right, one ribbon per flow between them. A node's height
 * is its value times `k` (cells per unit), so a ribbon is as wide as its flow at both ends, and the ribbons leaving a
 * node stack inside it with no gap and no overlap. Node values are the sums of their flows, so the two columns always
 * add up to the same total.
 *
 * A ribbon is drawn as a filled band of card dots that follows its S-curve at one width. Pulses travel each band at
 * one speed, one per `every` units of flow, so a thick ribbon carries more of them. Positions are a pure function of t.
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
  /**
   * Ribbon bands, filled on the card grid: dot `size`; no band drawn thinner than `min` cells; an edge row covered at
   * least `full` is a whole dot, at least `drop` a smaller one (field value `edge`), less is left out; `gap` blank rows
   * between a ribbon and the one on top of it.
   */
  band: { size: number; min: number; full: number; drop: number; edge: number; gap: number }
  /** Node bars: solid blocks `cols` card dots wide, dots `size` big. */
  bar: { size: number; cols: number }
  /** Pulses: `len` columns of a band, speed in cells per second along x, and one pulse per `every` units of flow. */
  dot: { len: number; speed: number; every: number }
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
/** Fractional part, for the pulses' loop. */
const frac = (x: number) => x - Math.floor(x)

/**
 * Ribbon `l` at column x: its centre row, its slope and its half height. The width is kept square to the curve, so a
 * steep stretch is drawn as wide as a flat one, and no ribbon is drawn thinner than `band.min` cells.
 */
export function bandAt(l: SankeyLink, s: SankeySpec, x: number): { y: number; slope: number; half: number } {
  const xa = s.x0 + s.inset, span = s.x1 - s.inset - xa, u = (x - xa) / span
  const sc = (l.sy0 + l.sy1) / 2, d = (l.ty0 + l.ty1) / 2 - sc, slope = u <= 0 || u >= 1 ? 0 : (d * 6 * u * (1 - u)) / span
  return { y: sc + d * curve(u), slope, half: (Math.max(l.sy1 - l.sy0, s.band.min) / 2) * Math.sqrt(1 + slope * slope) }
}
/** How much of card row y (the cell from y − ½ to y + ½) a band from lo to hi covers, 0 … 1. */
export const cover = (y: number, lo: number, hi: number) => Math.max(0, Math.min(y + .5, hi) - Math.max(y - .5, lo))

export interface SankeyView {
  /** Seconds on the motion clock (0 holds every pulse still). */
  t: number
  /** 0 … 1: how far the ribbons have grown in from the left. */
  reach: number
  /** Tones: the picked path's ribbons and pulses, and the rest. */
  tones: { lit: Tone; rest: Tone; litDot: Tone; restDot: Tone }
  /** Also list each ribbon's drawn dots in `bands` (the checks ask; a frame doesn't need them). */
  bands?: boolean
}
/** One drawn ribbon dot: its cell and its field value (1 inside the band, `band.edge` on a half-covered edge row). */
export type BandDot = [x: number, y: number, v: number]

/**
 * The ribbons as marks, and each node's middle as its anchor. `pick` is a node id; its ribbons are the lit path.
 * `bands` holds each ribbon's drawn dots when `v.bands` asks (for the checks), else it is empty.
 *
 * Every ribbon is a filled band on the card's own grid: in each column from the left end to the right, the rows its
 * S-curve covers, one card dot each (no holes). A row the band covers only in part is an edge row: drawn smaller
 * when it is mostly outside (`band.edge`), dropped when it is barely touched, so the edges follow the curve smoothly.
 * Where ribbons overlap, the one on top (the lit path, then the thicker) keeps its dots and the one below leaves a
 * blank row either side of it: a gap where they cross, and a blank row between two ribbons leaving one node.
 * Pulses travel each ribbon: `dot.len` columns of the band in the brighter tone, one per `dot.every` units of flow.
 */
export function sankeyChart(lay: SankeyLayout, pick: number, s: SankeySpec, v: SankeyView): Chart & { lit: boolean[]; bands: BandDot[][] } {
  const n = lay.nodes.length, hot = pickIndex(pick, n)
  if (!n) return { ...emptyChart(), lit: [], bands: [] }
  const xa = s.x0 + s.inset, cols = Math.round(s.x1 - s.inset - xa)
  const lit = lay.links.map(l => l.s === hot || l.t === hot), reach = Math.max(0, Math.min(1, v.reach))
  const last = Math.min(cols, Math.floor(reach * cols + 1e-9)), G = s.band.gap
  // top first: the lit path, then thicker ribbons over thinner ones
  const order = lay.links.map((_, i) => i).sort((a, b) => Number(lit[b]) - Number(lit[a]) || lay.links[b].value - lay.links[a].value || a - b)
  // per column, the rows [first, last] the ribbons above already drew and the blank rows to keep around them
  const held: [number, number, number][][] = Array.from({ length: cols + 1 }, () => [])
  // [tone][full or edge]: band and pulse dots, rest then lit
  const band: Pt[][][] = [[[], []], [[], []]], pulse: Pt[][][] = [[[], []], [[], []]], bands: BandDot[][] = v.bands ? lay.links.map(() => []) : []
  for (const li of order) {
    const l = lay.links[li], on = lit[li] ? 1 : 0, run = new Uint8Array(cols + 1)
    const count = Math.max(1, Math.round(l.value / s.dot.every)), shift = frac(li * .618)
    for (let q = 0; q < count; q++) {
      const head = Math.floor(frac((q + shift) / count + (v.t * s.dot.speed) / cols) * (cols + 1))
      for (let k = 0; k < s.dot.len; k++) run[(head + k) % (cols + 1)] = 1
    }
    for (let c = 0; c <= last; c++) {
      const x = xa + c, { y, half, slope } = bandAt(l, s, x), lo = y - half, hi = y + half
      let a = Infinity, b = -Infinity
      for (let r = Math.floor(lo + .5); r <= Math.ceil(hi - .5); r++) {
        const k = cover(r, lo, hi)
        if (k < s.band.drop || held[c].some(([p, q, g]) => r >= p - g && r <= q + g)) continue
        const full = k >= s.band.full ? 0 : 1
        ;(run[c] ? pulse : band)[on][full].push([x, r]); if (v.bands) bands[li].push([x, r, full ? s.band.edge : 1])
        a = Math.min(a, r); b = Math.max(b, r)
      }
      // the gap is kept square to the band on top too, so a steep crossing keeps a clear gap
      if (a <= b) held[c].push([a, b, Math.round(G * Math.sqrt(1 + slope * slope))])
    }
  }
  const marks: Mark[] = [0, 1].flatMap(on => [0, 1].flatMap(e => {
    const value = e ? s.band.edge : 1
    return [
      { sites: band[on][e], size: s.band.size, tone: on ? v.tones.lit : v.tones.rest, value, cells: true },
      { sites: pulse[on][e], size: s.band.size, tone: on ? v.tones.litDot : v.tones.restDot, value, cells: true },
    ]
  }))
  const x = (side: 0 | 1) => (side ? s.x1 : s.x0)
  return { marks, labels: [], anchors: lay.nodes.map((nd): Pt => [x(nd.side), (nd.y0 + nd.y1) / 2]), pick: hot, lit, bands }
}

/**
 * A node's bar: a solid block of card dots `bar.cols` wide on the rows inside its value (at least the row nearest its
 * middle), on the outer side of the column, so the bar reads as the end the ribbons leave from.
 */
export function nodeBar(nd: SankeyNode, s: SankeySpec): Pt[] {
  if (!(nd.value > 0)) return []
  const r0 = Math.round(nd.y0), r1 = Math.max(r0, Math.round(nd.y1) - 1), out: Pt[] = []
  for (let k = 0; k < s.bar.cols; k++) for (let r = r0; r <= r1; r++) out.push([nd.side ? s.x1 + k : s.x0 - k, r])
  return out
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
