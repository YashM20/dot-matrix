/**
 * CHARTS · SANKEY (#674): a household's energy for one month, January against July, as a Sankey flow chart. Three
 * sources on the left (solar, the grid, gas), four uses on the right (heating, hot water, the house, an electric car),
 * one ribbon per flow, as wide as its kWh. Dots travel along every ribbon, one per 40 kWh, so the busy ribbons read
 * as the big flows. Node values are sums of the flows, so the two columns always add up (1200 kWh in January, 630 in
 * July: `FLOWS` in ./charts-data.ts).
 *
 * The kit's card (./charts-kit.ts): the demo loop grows the ribbons in from the left and morphs January into July, the
 * label row switches the month, and the readout picks a node. Hover, a tap or the arrow keys pick one of the seven
 * nodes; its ribbons light up, their dots turn red and the other ribbons stay dim. The picked node is the card's one
 * red thing. Under reduced motion the dots hold still (the kit's clock is 0).
 */
import { fmt, readout, type Label, type Mark } from '../../engine/charts/marks'
import { ease, tween } from '../../engine/charts/motion'
import { nodeBar, sankeyChart, sankeyLayout, sankeyNodeAt, type SankeyLayout, type SankeySpec } from '../../engine/charts/sankey'
import type { Tone } from '../../engine/types'
import { FLOWS, SOURCES, USES } from './charts-data'
import { chartCard } from './charts-kit'

export const NODES = [...SOURCES, ...USES]
/**
 * Bars at columns 32 and 111, names outside them (5 letters fit: SOLAR ends at column 28, WATER at 143). The use
 * column (four nodes, three gaps) fills rows 52 … 140 at January's 1200 kWh, so `k` is the same for both months and
 * July's thinner ribbons are honestly thinner.
 */
export const SANKEY: SankeySpec = {
  x0: 32, x1: 111, inset: 3, top: 52, base: 140, gap: 7, k: (88 - 3 * 7) / 1200,
  pitch: 3, fillSize: 1.3, gutter: 1, bar: { pitch: 3, size: 2.6 }, dot: { size: 2, speed: 12, every: 40 },
}
const flat = (m: readonly (readonly number[])[]) => m.flat()
const A = flat(FLOWS[0]), B = flat(FLOWS[1]), W = USES.length
const unflat = (vs: readonly number[]) => SOURCES.map((_, i) => vs.slice(i * W, (i + 1) * W))
/** A month's node values: each source's flows and each use's flows, summed. */
export const nodeValues = (set: 0 | 1) => sankeyLayout(FLOWS[set], SANKEY).nodes.map(n => n.value)
/** The layout on screen (a tap picks by what is drawn; January until a frame is drawn). Pure draws leave it. */
let drawn: SankeyLayout = sankeyLayout(FLOWS[0], SANKEY)
export const sankeyPick = (x: number, y: number) => sankeyNodeAt(drawn, SANKEY, x, y)

export const sankeyCard = chartCard({
  id: 'chart-sankey', name: 'Sankey Chart', label: 'SANKEY / ENERGY', sets: ['JAN', 'JUL'], n: NODES.length, offset: 2.8, pick0: 5,
  say: { point: i => NODES[i].toLowerCase(), value: (i, s) => `${nodeValues(s)[i]} kWh` },
  box: [0, 48, 144, 96], map: sankeyPick,
  draw: v => {
    const lay = sankeyLayout(unflat(tween(A, B, v.set)), SANKEY)
    if (!v.pure) drawn = lay
    const c = sankeyChart(lay, v.pick, SANKEY, { t: v.t ?? 0, reach: ease(v.intro), tones: { lit: 'value', rest: 'mid', litDot: 'active', restDot: 'idle' } })
    const p = c.pick, linked = new Set(lay.links.filter((_, i) => c.lit[i]).flatMap(l => [l.s, l.t]))
    const role = (i: number) => (i === p ? 0 : linked.has(i) ? 1 : 2)
    const bars: Mark[] = [[] as number[], [], []].map((_, r): Mark => ({
      sites: lay.nodes.flatMap((nd, i) => (role(i) === r ? nodeBar(nd, SANKEY) : [])), size: SANKEY.bar.size, tone: (['active', 'value', 'idle'] as Tone[])[r],
    }))
    const names: Label[] = lay.nodes.map((nd, i) => ({
      text: NODES[i], row: Math.round((nd.y0 + nd.y1) / 2) - 3, tone: (['value', 'idle', 'mid'] as Tone[])[role(i)],
      ...(nd.side ? { col: SANKEY.x1 + 4 } : { col: SANKEY.x0 - 4, align: 'right' as const }),
    }))
    const total = lay.nodes.reduce((a, nd) => a + (nd.side ? 0 : nd.value), 0), value = p < 0 ? 0 : lay.nodes[p].value
    return {
      marks: [...c.marks, ...bars],
      labels: [
        ...names,
        ...(p < 0 ? [] : readout(fmt(value), [{ text: NODES[p], tone: 'value' }, { text: `${fmt(total ? (value / total) * 100 : 0)}%`, tone: 'idle' }, { text: 'KWH', tone: 'mid' }])),
      ],
    }
  },
})
