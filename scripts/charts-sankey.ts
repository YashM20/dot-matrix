/**
 * SANKEY checks (#674, src/engine/charts/sankey.ts, src/widgets/boards/charts-sankey.ts):
 * - The numbers add up: in both months the sources sum to the uses (1200 and 630 kWh), and every node is its flows.
 * - The layout: a node is value × k tall; the ribbons leaving or reaching a node tile its rows exactly (no gap, no
 *   overlap, none past its edges) and a ribbon is equally wide at both ends; the same holds mid-morph.
 * - The bands: every ribbon is a filled band of card dots (no holes, smaller dots only on its edges, every column),
 *   starting and ending on its own nodes; no cell is drawn twice and two ribbons keep a blank row between them; the
 *   lit path is whole and keeps its width square to its S-curve; the node bars are solid blocks on the card grid.
 * - Picking: a pointer on a node picks it, and hovering draws the same frame as picking it by key; the readout says
 *   the node and its kWh per month; the picked node's own name lights up and the readout doesn't repeat it; a pure
 *   draw leaves the drawn layout alone.
 * - Motion: live frames move the pulses, reduced motion holds them still, a visitor's July is the loop's July frame.
 * - The one red: only the picked node's bar and the pulses on its ribbons.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load), mid-morph with the biggest node picked.
 * Runs as the `sankey` group of `pnpm verify` (scripts/verify/groups.ts); also alone: `pnpm exec tsx scripts/charts-sankey.ts`.
 */
import { tween } from '../src/engine/charts/motion'
import { bandAt, nodeBar, sankeyChart, sankeyLayout, type BandDot, type SankeyLayout } from '../src/engine/charts/sankey'
import type { Pointer } from '../src/engine/context'
import { sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { withChrome } from '../src/widgets'
import { FLOWS, SOURCES, USES } from '../src/widgets/boards/charts-data'
import { NODES, SANKEY, sankeyCard, sankeyDraw, sankeyPick } from '../src/widgets/boards/charts-sankey'
import { sampleCard, type CtxExtra } from './lib/cards'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const EPS = 1e-9
const p = sankeyCard
const key = (t: number, e: CtxExtra = {}) => JSON.stringify(sampleCard(p, t, p.style, undefined, e))
const ptr = (x: number, y: number): Pointer => ({ id: 1, x, y, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 })

/** Every way a layout can break: heights, tiling at both ends, equal widths. */
function layoutFaults(lay: SankeyLayout, tag: string): string[] {
  const bad: string[] = []
  lay.nodes.forEach((nd, i) => {
    if (Math.abs(nd.y1 - nd.y0 - nd.value * SANKEY.k) > EPS) bad.push(`${tag} ${NODES[i]} height`)
    const ends = lay.links.flatMap(l => (l.s === i ? [[l.sy0, l.sy1]] : l.t === i ? [[l.ty0, l.ty1]] : [])).sort((a, b) => a[0] - b[0])
    let y = nd.y0
    for (const [a, b] of ends) { if (Math.abs(a - y) > EPS || b < a - EPS) bad.push(`${tag} ${NODES[i]} tiles at ${a.toFixed(2)}`); y = b }
    if (Math.abs(y - nd.y1) > EPS) bad.push(`${tag} ${NODES[i]} ends at ${y.toFixed(2)} not ${nd.y1.toFixed(2)}`)
  })
  for (const l of lay.links) if (Math.abs(l.sy1 - l.sy0 - (l.ty1 - l.ty0)) > EPS || Math.abs(l.sy1 - l.sy0 - l.value * SANKEY.k) > EPS) bad.push(`${tag} ${NODES[l.s]}→${NODES[l.t]} width`)
  return bad
}

export function sankeyChecks(assert: Assert): void {
  // ── the numbers ──
  {
    const sums = FLOWS.map(m => [m.flat().reduce((a, b) => a + b, 0), USES.map((_, j) => m.reduce((a, r) => a + r[j], 0)).reduce((a, b) => a + b, 0)])
    const nodes = FLOWS.map(m => sankeyLayout(m, SANKEY).nodes.map(n => n.value))
    const want = FLOWS.map(m => [...m.map(r => r.reduce((a, b) => a + b, 0)), ...USES.map((_, j) => m.reduce((a, r) => a + r[j], 0))])
    const ok = sums[0][0] === 1200 && sums[1][0] === 630 && sums.every(([a, b]) => a === b) && JSON.stringify(nodes) === JSON.stringify(want)
      && FLOWS.every(m => m.length === SOURCES.length && m.every(r => r.length === USES.length && r.every(v => Number.isInteger(v) && v >= 0)))
    assert('sankey: the sources add up to the uses in both months (1200 and 630 kWh), and every node is the sum of its flows', ok, JSON.stringify(sums))
  }

  // ── the layout, settled and mid-morph ──
  {
    const A = FLOWS[0].flat(), B = FLOWS[1].flat(), W = USES.length
    const at = (s: number) => sankeyLayout(SOURCES.map((_, i) => tween(A, B, s).slice(i * W, (i + 1) * W)), SANKEY)
    const bad = [0, .25, .5, .8, 1].flatMap(s => layoutFaults(at(s), `set ${s}`))
    const inside = [0, 1].every(s => at(s).nodes.every(n => n.y0 >= SANKEY.top - EPS && n.y1 <= SANKEY.base + EPS))
    assert('sankey: a node is value × k tall, its ribbons tile its rows with no gap or overlap, a ribbon is as wide at both ends (settled and mid-morph)', !bad.length && inside, bad.length ? bad.slice(0, 6).join(', ') : inside ? '' : 'a column leaves the plot')

    // the bands, settled, mid-morph and with each node picked
    const BD = SANKEY.band, xa = SANKEY.x0 + SANKEY.inset, xb = SANKEY.x1 - SANKEY.inset, out: string[] = []
    const tones = { lit: 'value', rest: 'faint', litDot: 'active', restDot: 'mid' } as const
    for (const set of [0, .5, 1]) for (let pick = 0; pick < NODES.length; pick++) {
      const lay = at(set), c = sankeyChart(lay, pick, SANKEY, { t: 1.7, reach: 1, tones, bands: true }), tag = `set ${set} pick ${NODES[pick]}`
      if (c.marks.some(m => ![1, BD.edge].includes(m.value ?? 1) || m.size !== BD.size)) out.push(`${tag}: a ribbon dot is another size`)
      // whose dot each cell is: no cell drawn twice
      const owner = new Map<string, number>()
      c.bands.forEach((dots, li) => { for (const [x, y] of dots) { const k = `${x},${y}`; if (owner.has(k)) out.push(`${tag}: a cell drawn twice`); owner.set(k, li) } })
      c.bands.forEach((dots, li) => {
        const l = lay.links[li], name = `${tag} ${NODES[l.s]}→${NODES[l.t]}`, w = Math.max(l.sy1 - l.sy0, BD.min)
        if (dots.some(([x, y]) => !Number.isInteger(x) || !Number.isInteger(y) || x < xa || x > xb)) out.push(`${name} off the card grid`)
        const byCol = new Map<number, BandDot[]>()
        for (const d of dots) byCol.set(d[0], [...(byCol.get(d[0]) ?? []), d])
        // the lit path reaches every column (a ribbon below may be hidden where one on top crosses it), except under
        // another lit ribbon of the same small node, where the two run as one bundle
        if (c.lit[li]) for (let x = xa; x <= xb; x++) {
          if (byCol.has(x)) continue
          const { y, half } = bandAt(l, SANKEY, x)
          if (!c.bands.some((o, lj) => lj !== li && c.lit[lj] && o.some(([ox, oy]) => ox === x && Math.abs(oy - y) <= half + 3))) { out.push(`${name} misses column ${x}`); break }
        }
        for (const [x, ds] of byCol) {
          const rows = new Set(ds.map(d => d[1])), lo = Math.min(...rows), hi = Math.max(...rows)
          // no holes: a row missing inside the band is a gap kept around another ribbon's dot
          for (let r = lo + 1; r < hi; r++) if (!rows.has(r) && ![-3, -2, -1, 0, 1, 2, 3].some(d => (owner.get(`${x},${r + d}`) ?? li) !== li)) { out.push(`${name} has a hole at ${x},${r}`); break }
          // a small edge dot sits on the band's edge, never inside it
          if (ds.some(([, y, v]) => v !== 1 && rows.has(y - 1) && rows.has(y + 1))) out.push(`${name} has a small dot inside at ${x}`)
        }
        // both ends sit on its own nodes (a ribbon drawn wider than its flow may spill by the difference)
        for (const [x, nd] of [[xa, lay.nodes[l.s]], [xb, lay.nodes[l.t]]] as const) {
          const ys = (byCol.get(x) ?? []).map(d => d[1]), slack = .5 + (w - (l.sy1 - l.sy0)) / 2 + 1e-9
          if (ys.some(y => y < nd.y0 - slack || y > nd.y1 + slack)) out.push(`${name} leaves its node at ${x}`)
        }
        // the lit path is whole and keeps its width square to the curve, except beside another lit ribbon of a shared node
        if (c.lit[li]) for (const [x, ds] of byCol) {
          const { slope } = bandAt(l, SANKEY, x), across = ds.reduce((a, d) => a + (d[2] === 1 ? 1 : .5), 0) / Math.sqrt(1 + slope * slope)
          const shared = ds.length && c.bands.some((o, lj) => lj !== li && c.lit[lj] && o.some(([ox, oy]) => ox === x && Math.abs(oy - ds[0][1]) < w * 2 + 4))
          if (!shared && Math.abs(across - w) > 1.25) { out.push(`${name} is ${across.toFixed(1)} wide at ${x}, not ${w.toFixed(1)}`); break }
        }
      })
      // two ribbons' dots in one column: at least one blank row between them
      for (const [k, li] of owner) { const [x, y] = k.split(',').map(Number); if ([-1, 1].some(d => (owner.get(`${x},${y + d}`) ?? li) !== li)) { out.push(`${tag} ribbons touch at ${k}`); break } }
    }
    // the node bars: solid blocks of card dots on the rows inside their nodes
    const bars = [0, 1].flatMap(s => at(s).nodes.flatMap(nd => nodeBar(nd, SANKEY).filter(([x, y]) => !Number.isInteger(x) || !Number.isInteger(y) || (nd.y1 - nd.y0 >= 1 && (y < nd.y0 - .5 || y > nd.y1 + .5)))))
    assert('sankey: every ribbon is a filled band on the card grid (no holes, small dots only on its edges), on its own nodes, a blank row from any other ribbon, the lit path whole in every column and as wide square to the curve as its flow; the bars are solid', !out.length && !bars.length, [...new Set(out)].slice(0, 6).join('; ') + (bars.length ? ` bars ${bars.length}` : ''))
  }

  // ── picking and the readout ──
  {
    sampleCard(p, 0)
    const lay = sankeyLayout(FLOWS[0], SANKEY), map = p.controls![1].map!
    const mid = (i: number) => [lay.nodes[i].side ? SANKEY.x1 : SANKEY.x0, (lay.nodes[i].y0 + lay.nodes[i].y1) / 2] as const
    const wrong = NODES.flatMap((_, i) => { const [x, y] = mid(i); return map(x, y, 0) === i && sankeyPick(x + (lay.nodes[i].side ? 20 : -20), y) === i ? [] : [NODES[i]] })
    const hovered = NODES.flatMap((_, i) => { const [x, y] = mid(i); return key(0, { pointers: [ptr(x, y)] }) === key(0, { data: { pick: i } }) ? [] : [NODES[i]] })
    assert('sankey: a pointer on a node picks it (from either side of its bar), and hovering draws the same frame as picking it by key', !wrong.length && !hovered.length, [...wrong, ...hovered].join(', '))
    const ctl = p.controls![1], say = (i: number, set: number, demo = 0) => ctl.valueText!(i, { demo, set }, 'pick')
    // the readout names nothing the node's own label already says: the share, the month's total and the unit
    const twice = NODES.flatMap((name, i) => [0, 1].flatMap(set => {
      const ls = sankeyDraw({ set, intro: 1, pick: i, hover: false, pure: true, t: 0 }).labels, named = ls.filter(l => l.text === name)
      return named.length === 1 && named[0].tone === 'value' && ls.some(l => l.text === `OF ${set ? 630 : 1200}`) ? [] : [`${name} ${set}`]
    }))
    assert('sankey: the picked node\'s own name lights up and the readout doesn\'t repeat it (it shows the share and the month\'s total)', !twice.length, twice.join(', '))
    const said = ctl.max === NODES.length - 1 && ctl.step === 1 && say(5, 0) === 'home, 230 kWh' && say(5, 1) === 'home, 280 kWh' && say(0, 1) === 'solar, 380 kWh' && say(5, 0, 1) === 'home'
    assert('sankey: the arrow keys step all seven nodes and the readout says the node and its kWh per month (only the node during the demo)', said, `${say(5, 0)} / ${say(5, 1)} / ${say(5, 0, 1)}`)
    // a tap reads the layout the live card drew last; a pure draw of July (an export, describe) leaves it alone.
    // (110, 100) is WATER in January and HOME in July
    const draw = (set: number, live: boolean) => withChrome(p)({ t: 0, data: { ...p.defaults, demo: 0, set }, ...(live ? { grid: p.grid } : { pure: true, grid: p.grid }) })
    draw(0, true); const jan = sankeyPick(110, 100)
    draw(1, false); const pure = sankeyPick(110, 100)
    draw(1, true); const jul = sankeyPick(110, 100)
    draw(0, true)
    assert('sankey: a tap picks from the layout the live card drew, and a pure draw leaves it alone', jan === 4 && pure === 4 && jul === 5, `${jan} ${pure} ${jul}`)
  }

  // ── motion ──
  {
    const moves = key(1) !== key(1.5) && key(1.5) !== key(2)
    const still = key(0, { reducedMotion: true }) === key(7.3, { reducedMotion: true }) && key(0, { reducedMotion: true }) === key(0)
    const july = key(5.2) === key(5.2, { data: { demo: 0, set: 1 } }), jan = key(.5) === key(.5, { data: { demo: 0, set: 0 } })
    assert('sankey: live frames move the pulses, reduced motion holds them still (t = 0 is its frame), a visitor\'s month is the loop\'s frame', moves && still && july && jan, `moves ${moves} still ${still} jul ${july} jan ${jan}`)
  }

  // ── the one red ──
  {
    const red = (e: CtxExtra) => sampleCard(p, 1, p.style, undefined, e).filter(d => d.color === dot480.dotActive).length
    const lay = sankeyLayout(FLOWS[0], SANKEY), c = sankeyChart(lay, 5, SANKEY, { t: 1, reach: 1, tones: { lit: 'value', rest: 'faint', litDot: 'active', restDot: 'mid' }, bands: true })
    const red1 = c.marks.filter(m => m.tone === 'active'), litDots = red1.reduce((a, m) => a + m.sites.length, 0), lit = new Set(lay.links.flatMap((_, i) => (c.lit[i] ? [i] : [])))
    const onLit = red1.every(m => m.sites.every(([x, y]) => c.bands.some((b, i) => lit.has(i) && b.some(d => d[0] === x && d[1] === y))))
    const n = red({}), bar = n - litDots
    assert('sankey: red is only the picked node\'s bar and the pulses on its ribbons', litDots > 0 && onLit && bar === nodeBar(lay.nodes[5], SANKEY).length, `${n} red, ${litDots} pulse dots, bar ${bar}`)
  }

  // ── frame time ──
  {
    const frame = (t: number) => sampleLayersInto(withChrome(p)({ t, data: { ...p.defaults, pick: 2 } }), p.grid, p.style, dot480)
    for (let i = 0; i < 4; i++) frame(2.4 + i / 12)
    const r = medianLoaded(i => frame(2.4 + i * .05), 9)
    assert('sankey: frame ≤ 4 ms (layers + sample, median warm × load, mid-morph, GAS picked)', r.ms <= 4 * r.load, `${fmtLoaded(r)}, ${frame(2.6).n} dots`)
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('sankey')
  sankeyChecks(assert)
  done()
}
