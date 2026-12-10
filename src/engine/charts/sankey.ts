/**
 * Sankey (#674): sources in a column on the left, uses on the right, one ribbon per flow between them. A node's height
 * is its value times `k` (cells per unit), so a ribbon is as wide as its flow at both ends, and the ribbons leaving a
 * node stack inside it with no gap and no overlap. Node values are the sums of their flows, so the two columns always
 * add up to the same total.
 *
 * The ribbons are drawn as threads of dot sites: a ribbon `w` cells wide carries round(w / pitch) threads (at least
 * one) that follow its curve, sites `pitch` apart along x. A ribbon thinner than one thread draws smaller sites. Dots
 * travel along the threads at one speed; a ribbon carries one dot per `every` units of flow, so a thick ribbon is busy
 * and a thin one carries a single dot. Positions are a pure function of t.
 */
import type { Tone } from '../types'
import { column, emptyChart, type Chart, type Mark, type Pt } from './marks'
import { pickIndex } from './readout'

export interface SankeySpec {
  /** Columns of the node bars: sources at x0, uses at x1. Ribbons run between them, `inset` cells clear of each bar. */
  x0: number; x1: number; inset: number
  /** Both columns are centred on the middle of rows top … base. */
  top: number; base: number
  /** Cells between two nodes of a column, and cells per unit of value. */
  gap: number; k: number
  /** Ribbon threads: sites `pitch` apart along x, threads about `pitch` apart across a ribbon, `gutter` cells clear of its edges. */
  pitch: number; fillSize: number; gutter: number
  bar: { pitch: number; size: number }
  /** Travelling dots: size, speed in cells per second along x, and one dot per `every` units of flow. */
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
 * Row of thread `m` of `M` across ribbon `l` at x. The threads keep `gutter` cells (up to a quarter of the ribbon) clear
 * of the ribbon's edges, so two ribbons that meet at a node read as two.
 */
export function threadAt(l: SankeyLink, s: SankeySpec, x: number, m: number, M: number): number {
  const xa = s.x0 + s.inset, xb = s.x1 - s.inset, e = curve((x - xa) / (xb - xa)), w = l.sy1 - l.sy0, g = Math.min(s.gutter, w / 4)
  return l.sy0 + (l.ty0 - l.sy0) * e + g + (w - 2 * g) * ((m + .5) / M)
}
export const threads = (l: SankeyLink, s: SankeySpec) => Math.max(1, Math.round((l.sy1 - l.sy0 - 2 * s.gutter) / s.pitch) + 1)

/** Fractional part, for the travelling dots' loop. */
const frac = (x: number) => x - Math.floor(x)

export interface SankeyView {
  /** Seconds on the motion clock (0 holds every dot still). */
  t: number
  /** 0 … 1: how far the ribbons have grown in from the left. */
  reach: number
  /** Tones: the picked path's ribbons and dots, and the rest. */
  tones: { lit: Tone; rest: Tone; litDot: Tone; restDot: Tone }
}

/**
 * The ribbons as marks (the picked node's ribbons last, so they draw on top), and each node's middle as its anchor.
 * `pick` is a node id; its ribbons are the lit path. Bars and labels are the card's.
 */
export function sankeyChart(lay: SankeyLayout, pick: number, s: SankeySpec, v: SankeyView): Chart & { lit: boolean[] } {
  const n = lay.nodes.length, hot = pickIndex(pick, n)
  if (!n) return { ...emptyChart(), lit: [] }
  const xa = s.x0 + s.inset, xb = s.x1 - s.inset, span = xb - xa, cols = Math.max(1, Math.round(span / s.pitch))
  const lit = lay.links.map(l => l.s === hot || l.t === hot), reach = Math.max(0, Math.min(1, v.reach))
  // the dots first: the threads give way to them
  const dots: Pt[][] = [[], []]
  lay.links.forEach((l, li) => {
    const M = threads(l, s), count = Math.max(1, Math.round(l.value / s.dot.every)), shift = frac(li * .618)
    for (let q = 0; q < count; q++) {
      const u = frac((q + shift) / count + (v.t * s.dot.speed) / span)
      if (u > reach) continue
      const x = xa + u * span
      dots[lit[li] ? 1 : 0].push([x, threadAt(l, s, x, (q * 3) % M, M)])
    }
  })
  const near = (p: Pt, over: Pt[], r2: number) => over.some(o => (o[0] - p[0]) ** 2 + (o[1] - p[1]) ** 2 < r2)
  const knock = [...dots[0], ...dots[1]], kr2 = (.5 * (s.dot.size + s.fillSize) + .5) ** 2
  // per column, the sites already taken: a crossing thread of a lower ribbon gives way (lit ribbons go first)
  const taken: number[][] = Array.from({ length: cols + 1 }, () => [])
  const order = lay.links.map((_, i) => i).sort((a, b) => Number(lit[b]) - Number(lit[a]) || a - b)
  const marks: Mark[] = []
  const ribbon: (Mark | undefined)[] = []
  for (const li of order) {
    const l = lay.links[li], M = threads(l, s), w = l.sy1 - l.sy0, sites: Pt[] = []
    for (let c = 0; c <= cols; c++) {
      const x = xa + (c * span) / cols
      if (c / cols > reach + 1e-9) break
      const ys: number[] = []
      for (let m = 0; m < M; m++) {
        const y = threadAt(l, s, x, m, M), p: Pt = [x, y]
        if (taken[c].some(o => Math.abs(o - y) < s.pitch * .4) || near(p, knock, kr2)) continue
        sites.push(p); ys.push(y)
      }
      taken[c].push(...ys)
    }
    // a ribbon narrower than one thread: smaller sites, quantized by the sampler
    ribbon[li] = { sites, size: s.fillSize, tone: lit[li] ? v.tones.lit : v.tones.rest, value: Math.max(.35, Math.min(1, w / s.pitch)) }
  }
  for (const li of lay.links.map((_, i) => i).sort((a, b) => Number(lit[a]) - Number(lit[b]) || a - b)) marks.push(ribbon[li]!)
  marks.push({ sites: dots[0], size: s.dot.size, tone: v.tones.restDot }, { sites: dots[1], size: s.dot.size, tone: v.tones.litDot })
  const x = (side: 0 | 1) => (side ? s.x1 : s.x0)
  return { marks, labels: [], anchors: lay.nodes.map((nd): Pt => [x(nd.side), (nd.y0 + nd.y1) / 2]), pick: hot, lit }
}

/** A node's bar: a column of big sites inside its rows (one site for a node thinner than the pitch). */
export const nodeBar = (nd: SankeyNode, s: SankeySpec): Pt[] => (nd.value > 0 ? column(nd.side ? s.x1 : s.x0, nd.y0 + s.bar.pitch * .4, nd.y1 - s.bar.pitch * .4, s.bar.pitch, true) : [])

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
