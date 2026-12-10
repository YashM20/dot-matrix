/**
 * SANKEY checks (#674, src/engine/charts/sankey.ts, src/widgets/boards/charts-sankey.ts):
 * - The numbers add up: in both months the sources sum to the uses (1200 and 630 kWh), and every node is its flows.
 * - The layout: a node is value × k tall; the ribbons leaving or reaching a node tile its rows exactly (no gap, no
 *   overlap, none past its edges) and a ribbon is equally wide at both ends; the same holds mid-morph.
 * - The bands: every ribbon is an even band of whole dot rows on one lattice (columns and rows `pitch` apart, one
 *   size, field value 1), as many rows as its width allows less one, starting and ending on its own nodes; two
 *   ribbons' dots in a column keep a blank row between them, and the lit path is whole in every column.
 * - Picking: a pointer on a node picks it, and hovering draws the same frame as picking it by key; the readout says
 *   the node and its kWh per month; the picked node's own name lights up and the readout doesn't repeat it; a pure
 *   draw leaves the drawn layout alone.
 * - Motion: live frames move the pulses, reduced motion holds them still, a visitor's July is the loop's July frame.
 * - The one red: only the picked node's bar and the pulses on its ribbons.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load), mid-morph with the biggest node picked.
 * Runs as the `sankey` group of `pnpm verify` (scripts/verify/groups.ts); also alone: `pnpm exec tsx scripts/charts-sankey.ts`.
 */
import { tween } from '../src/engine/charts/motion'
import { bandRows, nodeBar, rowAt, sankeyChart, sankeyLayout, type SankeyLayout } from '../src/engine/charts/sankey'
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
    const xa = SANKEY.x0 + SANKEY.inset, xb = SANKEY.x1 - SANKEY.inset, P = SANKEY.pitch, cols = Math.round((xb - xa) / P), out: string[] = []
    const onLattice = (v: number, o: number) => Math.abs((v - o) / P - Math.round((v - o) / P)) < 1e-6
    for (const set of [0, .5, 1]) for (let pick = 0; pick < NODES.length; pick++) {
      const lay = at(set), c = sankeyChart(lay, pick, SANKEY, { t: 1.7, reach: 1, tones: { lit: 'value', rest: 'mid', litDot: 'active', restDot: 'idle' } })
      const tag = `set ${set} pick ${NODES[pick]}`
      if (Math.abs(cols * P - (xb - xa)) > EPS) out.push('the columns are not pitch apart')
      if (c.marks.length !== 4 || c.marks.some(m => (m.value ?? 1) !== 1 || m.size !== SANKEY.fillSize)) out.push(`${tag}: a ribbon dot is half lit or another size`)
      c.bands.forEach((sites, li) => {
        const l = lay.links[li], R = bandRows(l, SANKEY), name = `${tag} ${NODES[l.s]}→${NODES[l.t]}`
        if (R !== Math.max(1, Math.round((l.sy1 - l.sy0) / P) - 1)) out.push(`${name} rows`)
        if (sites.some(([x, y]) => !onLattice(x, xa) || !onLattice(y, SANKEY.top))) out.push(`${name} off the lattice`)
        // its band at both ends sits on its own nodes (half a row of slack for a ribbon thinner than one row)
        for (const [x, nd] of [[xa, lay.nodes[l.s]], [xb, lay.nodes[l.t]]] as const) {
          const lo = rowAt(l, SANKEY, x, 0, R), hi = rowAt(l, SANKEY, x, R - 1, R)
          if (lo < nd.y0 - P / 2 - EPS || hi > nd.y1 + P / 2 + EPS) out.push(`${name} leaves its node at ${x}`)
        }
        // the lit path is whole in every column, except where it shares a node too small for a blank row between two lit ribbons
        if (c.lit[li]) for (let k = 0; k <= cols; k++) {
          const x = xa + k * P, n = sites.filter(q => Math.abs(q[0] - x) < 1e-6).length, lo = rowAt(l, SANKEY, x, 0, R), hi = rowAt(l, SANKEY, x, R - 1, R)
          const litNear = c.bands.some((o, lj) => lj !== li && c.lit[lj] && o.some(([ox, oy]) => Math.abs(ox - x) < 1e-6 && oy > lo - 4 * P && oy < hi + 4 * P))
          if (n !== R && !litNear) { out.push(`${name} lit path not whole at ${x}`); break }
        }
      })
      // two ribbons' dots in one column: a blank row between them
      const col = new Map<number, [number, number][]>()
      c.bands.forEach((sites, li) => { for (const [x, y] of sites) { const k = Math.round(x * 100); col.set(k, [...(col.get(k) ?? []), [y, li]]) } })
      for (const ys of col.values()) for (const [y, a] of ys) if (ys.some(([z, b]) => b !== a && Math.abs(z - y) < 2 * P - 1e-6)) { out.push(`${tag} ribbons touch`); break }
    }
    // the node bars stand on the same lattice rows, inside their nodes
    const bars = [0, 1].flatMap(s => at(s).nodes.flatMap(nd => nodeBar(nd, SANKEY).filter(([, y]) => !onLattice(y, SANKEY.top) || (nd.y1 - nd.y0 >= P && (y < nd.y0 - EPS || y > nd.y1 + EPS)))))
    assert('sankey: every ribbon is an even band (whole dot rows on one lattice, one size, fully lit, one row fewer than its width), on its own nodes, a blank row from any other ribbon, the lit path whole (bar two lit ribbons in a small node); the bars share the lattice', !out.length && !bars.length, [...new Set(out)].slice(0, 6).join('; ') + (bars.length ? ` bars ${bars.length}` : ''))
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
    const lay = sankeyLayout(FLOWS[0], SANKEY), c = sankeyChart(lay, 5, SANKEY, { t: 1, reach: 1, tones: { lit: 'value', rest: 'mid', litDot: 'active', restDot: 'idle' } })
    const litDots = c.marks.filter(m => m.tone === 'active').reduce((a, m) => a + m.sites.length, 0)
    const n = red({}), bar = n - litDots
    assert('sankey: red is only the picked node\'s bar and the dots on its ribbons', n > 0 && bar >= 1 && bar <= 6 && c.marks.filter(m => m.tone === 'active').length === 1, `${n} red, ${litDots} dots`)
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
