/**
 * Charts board kit (#132): what every chart card shares. A card draws one chart from the engine's chart module
 * (src/engine/charts: data in, marks out, painted to layers) and gets the rest from here:
 * - the demo loop: grow in, hold, morph to the second data set, hold, fall away, grow back (`loopPhase`, pure in t;
 *   t = 0 and reduced motion are the settled first set). The first touch hands over (`handover: 'demo'`);
 * - the data-set switch in the label row (`set`, a two-stop segmented control on a data spring);
 * - the readout (`pick`, a slider over the plot whose `map` snaps a tap to the nearest point; arrows step points).
 *   Hovering the plot moves the readout without a tap. The picked point is the card's one red thing.
 */
import type { Control } from '../../engine/context'
import type { Layer, Tone } from '../../engine/types'
import { LOOP, settle, loopPhase } from '../../engine/charts/motion'
import { chartLayers } from '../../engine/charts/paint'
import type { Chart, Label } from '../../engine/charts/marks'
import { TILE, layoutFor, pureDraw, tileCircleStyle, type WidgetContext, type WidgetPreset } from '../types'
import { clock, marching, rr, ui } from './components-kit'
import { LABEL_SWITCH, labelSwitch } from '../dot-controls'

export const T = layoutFor(TILE)
/** Big sites and readout dots are true circles (n = 2), like the components board. */
export const style = tileCircleStyle
type Box = [number, number, number, number]

/**
 * What a card draws from: the data set (0 = A, 1 = B, between while it morphs), the intro (0 → 1) and the picked index.
 * `pure`: the call only draws (`pureDraw`, #565), so the card keeps nothing from it. `t`: the card's motion clock for
 * marks that move on their own (the Sankey's travelling dots), 0 under reduced motion so they hold still.
 */
export interface View { set: number; intro: number; pick: number; hover: boolean; pure?: boolean; t?: number }
export interface ChartCardSpec {
  id: string; name: string; label: string
  /** The two data sets' names, drawn as the switch. */
  sets: [string, string]
  /** Data points the readout steps through. */
  n: number
  /** The plot's hit box [col, row, width, height] and its pointer → nearest index. */
  box: Box; map: (x: number, y: number) => number
  /** Seconds this card's loop runs ahead, so the board doesn't morph in lockstep (keep t = 0 in the first hold). */
  offset: number
  /** The readout's resting point (default: the latest, `n - 1`). */
  pick0?: number
  /**
   * The readout as a screen reader says it: point `i`'s name ("DEC") and its value in data set `set` ("78 orders").
   * While the demo loop runs the card may show either set, so only the name is said (default: "point i of n").
   */
  say?: { point: (i: number) => string; value?: (i: number, set: 0 | 1) => string }
  style?: WidgetPreset['style']
  draw: (v: View) => Pick<Chart, 'marks' | 'labels'>
}

export function view(c: ChartCardSpec, ctx: WidgetContext): View {
  const t = ctx.reducedMotion ? 0 : ctx.t, demo = (ctx.data.demo ?? 1) >= .5
  const { intro, set } = demo ? loopPhase((t % LOOP.period) + c.offset) : { intro: 1, set: settle(ctx.data.set ?? 0) }
  const [bx, by, bw, bh] = c.box, p = ctx.pointers?.find(q => !q.up && q.inside)
  const hover = !!p && p.x >= bx && p.x <= bx + bw && p.y >= by && p.y <= by + bh
  const rest = c.pick0 ?? c.n - 1, raw = hover && p ? c.map(p.x, p.y) : Math.round(ctx.data.pick ?? rest)
  return { set, intro, pick: Math.max(0, Math.min(c.n - 1, Number.isFinite(raw) && raw >= 0 ? raw : rest)), hover, pure: pureDraw(ctx), t }
}

export function chartCard(c: ChartCardSpec): WidgetPreset {
  const sw = labelSwitch(c.sets)
  const controls: Control[] = [
    { key: 'set', kind: 'segmented', options: 2, optionLabels: c.sets, box: sw.box, label: 'Data set' },
    { key: 'pick', kind: 'slider', min: 0, max: Math.max(0, c.n - 1), step: 1, box: c.box, map: c.map, label: 'Readout', valueText: (v, data) => {
      const i = Math.max(0, Math.min(c.n - 1, Math.round(v)))
      if (!c.say) return `point ${i + 1} of ${c.n}`
      const demo = (data.demo ?? 1) >= .5, point = c.say.point(i)
      return demo || !c.say.value ? point : `${point}, ${c.say.value(i, (data.set ?? 0) >= .5 ? 1 : 0)}`
    } },
  ]
  return {
    id: c.id, name: c.name, label: c.label, group: 'chart', chrome: 'dots', grid: TILE, style: c.style ?? style, animated: true,
    defaults: { demo: 1, set: 0, pick: c.pick0 ?? c.n - 1 }, springKeys: ['set'], handover: 'demo', controls,
    layers: ctx => {
      const v = view(c, ctx), s = ui(ctx, 'set'), on = v.set >= .5 ? 1 : 0
      const names: Label[] = c.sets.map((text, i) => ({ text, col: sw.xs[i], row: 0, tone: (i === on ? 'value' : s.hover ? 'idle' : 'mid') as Tone }))
      const [bx, by, bw, bh] = c.box
      const out: Layer[] = [...chartLayers(c.draw(v), TILE), ...chartLayers({ marks: [], labels: names }, TILE)]
      const pk = ui(ctx, 'pick')
      // the shared focus clock (#388): both lines hold still under reduced motion (#408)
      if (s.focus) out.push(marching(rr(sw.box[0], LABEL_SWITCH.row, sw.box[2] - 1, 0, 0), clock(s, ctx.t), 0))
      if (pk.focus) out.push(marching(rr(bx, by, bw - 1, bh - 1, 4), clock(pk, ctx.t), 0))
      return out
    },
  }
}

/** A readout's second line: the change from the point before, signed (blank for the first point). */
export const change = (vs: readonly number[], i: number, f: (v: number) => string) => (i > 0 ? f(vs[i] - vs[i - 1]) : '')
