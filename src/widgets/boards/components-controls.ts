/**
 * COMPONENTS v2 · the value and choice controls: SEGMENTED, STEPPED SLIDER, KNOB, STEPPER, CHECKBOX + RADIO, TABS and
 * CHIPS. Each declares `controls` and is a pure function of ctx (the interaction grammar is in `./components.ts`).
 */
import type { Control } from '../../engine/context'
import { clamp } from '../../engine/math'
import type { Layer, Tone } from '../../engine/types'
import { TAU, TILE, layer, type WidgetPreset } from '../types'
import { OUTLINE, PRESS, at, circle, clear, dimmed, glow, marching, onCard, rr, states, ui } from './components-kit'
import { switchTrack, type SwitchSpec } from '../dot-controls'
import { dialArc, polar } from '../dials'
import { divider } from '../captions'
import { BODY, T, cross, int, ptr, style, type Pt } from './components-shared'

// ── SEGMENTED ───────────────────────────────────────────────────────────────
/** A three-stop switch: the toggle's track and knob, mid detents at the free stops, labels below. */
const SEG = { x: 6, y: 44, w: 132, h: 40, labels: ['LOW', 'MID', 'HIGH'] }
const segX = (i: number) => SEG.x + SEG.h / 2 + (i * (SEG.w - SEG.h)) / 2
const SEG_SWITCH: SwitchSpec = { ...SEG, ...OUTLINE, outline: 'rrect' }
export const segmentedCard: WidgetPreset = {
  id: 'ui-segmented', name: 'Segmented', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { seg: 1 },
  controls: [{ key: 'seg', kind: 'segmented', options: 3, optionLabels: SEG.labels, box: [SEG.x, SEG.y, SEG.w, SEG.h + 28], label: 'Fan speed' }],
  layers: ctx => {
    const s = ui(ctx, 'seg'), sel = int(ctx.data.seg, 0, 2), cy = SEG.y + SEG.h / 2, track = rr(SEG.x, SEG.y, SEG.w, SEG.h, SEG.h / 2)
    const [rail, knob] = switchTrack(SEG_SWITCH, sel / 2, ['mid', 'value'], s.pressed ? PRESS : 1)
    return [
      rail,
      layer(T.dots([0, 1, 2].filter(i => i !== sel).map((i): Pt => [segX(i), cy]), 4), 'mid'),
      knob,
      ...SEG.labels.map((l, i) => layer(T.big(l, segX(i), SEG.y + SEG.h + 14, { ...BODY, align: 'center' }), i === sel ? 'value' : 'mid')),
      ...states(s, ctx.t, track),
    ]
  },
}

// ── STEPPED SLIDER ──────────────────────────────────────────────────────────
/**
 * Slider with 9 detents: big detent dots, fine dots between, the value as the hero above. The scrubber's site index
 * with a knob gap, drawn here because its rail has two site sizes (detents and fine dots), which `scrubber` has not.
 */
const DET = { x0: 12, x1: 132, y: 100, n: 8, sub: 4, knob: 18, gap: 10 }
export const steppedSliderCard: WidgetPreset = {
  id: 'ui-stepped-slider', name: 'Stepped Slider', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { step: .625 },
  controls: [{ key: 'step', kind: 'slider', step: 1 / DET.n, box: [DET.x0 - 8, DET.y - 12, DET.x1 - DET.x0 + 16, 24], label: 'Level', valueText: v => String(Math.round(v * DET.n)) }],
  layers: ctx => {
    const s = ui(ctx, 'step'), k = int(ctx.data.step * DET.n, 0, DET.n), pitch = (DET.x1 - DET.x0) / (DET.n * DET.sub), kx = DET.x0 + k * DET.sub * pitch
    const fine: Pt[][] = [[], []], det: Pt[][] = [[], []]
    for (let i = 0; i <= DET.n * DET.sub; i++) {
      const x = DET.x0 + i * pitch
      if (Math.abs(x - kx) >= DET.gap) (i % DET.sub ? fine : det)[x < kx ? 0 : 1].push([x, DET.y])
    }
    return [
      layer(T.big(String(k), 72, 34, { lattice: 2.5, smooth: true, align: 'center' }), 'value'),
      layer(T.dots(fine[0], 1.5), 'idle'), layer(T.dots(fine[1], 1.5), 'faint'),
      layer(T.dots(det[0], 3.4), 'idle'), layer(T.dots(det[1], 3.4), 'mid'),
      layer(at(T.dots([[kx, DET.y]], DET.knob), s.pressed ? PRESS : 1), 'value'),
      ...[0, DET.n / 2, DET.n].map(i => layer(T.text(String(i), DET.x0 + i * DET.sub * pitch, DET.y + 12, { align: 'center' }), 'mid')),
      ...states(s, ctx.t, circle(kx, DET.y, 7.5)),
    ]
  },
}

// ── KNOB ────────────────────────────────────────────────────────────────────
/** 270° dotted track with the value arc on its sites, one huge site as the knob, readout in the gap. */
const KNOB = { cx: 72, cy: 78, r: 46, body: 50, bodyR: 21, start: (TAU * 5) / 8, sweep: (TAU * 3) / 4 }
export const knobCard: WidgetPreset = {
  id: 'ui-knob', name: 'Knob', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { gain: .64 },
  controls: [{ key: 'gain', kind: 'knob', box: [KNOB.cx - KNOB.r - 4, KNOB.cy - KNOB.r - 4, 2 * KNOB.r + 8, 2 * KNOB.r + 8], label: 'Gain' }],
  layers: ctx => {
    const { cx, cy, r } = KNOB, s = ui(ctx, 'gain'), v = clamp(ctx.data.gain), a = KNOB.start + v * KNOB.sweep, pv = s.pressed ? PRESS : 1
    return [
      // the dash dials' track (`dialArc`): at 0 no track site is lit (#360)
      ...dialArc(KNOB, 0, v),
      layer(at(T.dots([[cx, cy]], KNOB.body), pv), 'mid'),
      layer(at(T.dots([polar(cx, cy, 13, a)], 6), pv), 'value'),
      layer(T.big(String(Math.round(v * 100)), cx, cy + r - 8, { ...BODY, align: 'center' }), 'idle'),
      ...states(s, ctx.t, circle(cx, cy, KNOB.bodyR), circle(cx, cy, r)),
    ]
  },
}

// ── STEPPER ─────────────────────────────────────────────────────────────────
/** − value +: icon-button rings either side of a hero count; a button at its limit drops to mid. */
const STEPPER = { y: 70, r: 17, xs: [22, 122] as const, min: 0, max: 20 }
export const stepperCard: WidgetPreset = {
  id: 'ui-stepper', name: 'Stepper', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { guests: 12 },
  controls: [{ key: 'guests', kind: 'stepper', min: STEPPER.min, max: STEPPER.max, step: 1, box: [2, STEPPER.y - 20, 140, 40], label: 'Guests', valueText: v => `${Math.round(v)} guests` }],
  layers: ctx => {
    const { y, r, min, max } = STEPPER, s = ui(ctx, 'guests'), n = int(ctx.data.guests, min, max)
    // with a pointer, only the half under it reacts; without one (keyboard, snapshots) both do
    const p = ptr(ctx), over = (i: number) => !p || (p.x < 72 ? 0 : 1) === i
    const button = (i: number): Layer[] => {
      const x = STEPPER.xs[i], tone: Tone = (i ? n >= max : n <= min) ? 'mid' : 'value', v = s.pressed && over(i) ? PRESS : 1
      return [
        layer(at(T.dotRing(x, y, r, { spacing: 2.6, size: 1.3 }), v), tone),
        layer(at(cross(x, y, 7.8, i === 1), v), tone),
        ...(s.hover && over(i) ? glow(clear(circle(x, y, r), onCard)) : []),
      ]
    }
    return [
      ...button(0), ...button(1),
      layer(T.big(String(n), 72, y - 10, { lattice: 3, align: 'center' }), 'value'),
      layer(T.text('GUESTS', 72, y + 30, { align: 'center' }), 'mid'),
      ...(s.focus ? [marching(rr(2, y - r - 4, 140, 2 * r + 8, r + 4), ctx.t, 0)] : []),
    ]
  },
}

// ── CHECKBOX + RADIO ────────────────────────────────────────────────────────
/** A checkbox row over a two-option radio group; checked/selected parts go to `value`. */
const CHK = { x: 25, labelX: 46, box: 22, rows: [36, 84, 114], labels: ['NOTIFY', 'DAILY', 'WEEKLY'] }
const checkMark = (cx: number, cy: number): Pt[] => {
  const path: Pt[] = [[cx - 6, cy], [cx - 2, cy + 4.5], [cx + 6, cy - 5]], pts: Pt[] = []
  for (let k = 0; k < path.length - 1; k++) {
    const [x0, y0] = path[k], [x1, y1] = path[k + 1], n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 2.2)
    for (let i = k ? 1 : 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n])
  }
  return pts
}
export const checkCard: WidgetPreset = {
  id: 'ui-check', name: 'Checkbox', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { notify: 1, period: 0 },
  controls: [
    { key: 'notify', kind: 'toggle', box: [10, CHK.rows[0] - 14, 124, 28], label: 'Notify' },
    { key: 'period', kind: 'segmented', options: 2, optionLabels: CHK.labels.slice(1), orientation: 'vertical', box: [10, CHK.rows[1] - 14, 124, CHK.rows[2] - CHK.rows[1] + 28], label: 'Period' },
  ],
  layers: ctx => {
    const c = ui(ctx, 'notify'), g = ui(ctx, 'period'), on = ctx.data.notify >= .5, sel = int(ctx.data.period, 0, 1)
    const [y0, y1, y2] = CHK.rows, half = CHK.box / 2, box = rr(CHK.x - half, y0 - half, CHK.box, CHK.box, 5)
    const p = ptr(ctx), hot = p ? (p.y < (y1 + y2) / 2 ? 0 : 1) : sel // radio under the pointer
    const radio = (i: number): Layer[] => {
      const y = i ? y2 : y1, chosen = i === sel, v = g.pressed && hot === i ? PRESS : 1
      return [
        layer(at(T.dotRing(CHK.x, y, 11, { spacing: 2.6, size: 1.3 }), v), chosen ? 'value' : 'idle'),
        ...(chosen ? [layer(at(T.dots([[CHK.x, y]], 12), v), 'value')] : []),
        layer(T.big(CHK.labels[i + 1], CHK.labelX, y - 4.5, BODY), chosen ? 'value' : 'mid'),
        ...(g.hover && hot === i ? glow(circle(CHK.x, y, 11)) : []),
      ]
    }
    const cv = c.pressed ? PRESS : 1
    return [
      layer(at(T.dots(box(0, OUTLINE.spacing), OUTLINE.size), cv), on ? 'value' : 'mid'),
      ...(on ? [layer(at(T.dots(checkMark(CHK.x, y0), 2.4), cv), 'value')] : []),
      layer(T.big(CHK.labels[0], CHK.labelX, y0 - 4.5, BODY), on ? 'value' : 'mid'),
      ...states(c, ctx.t, box, rr(10, y0 - 14, 124, 28, 8), 0),
      divider(CHK.x - half, 134, 60),
      ...radio(0), ...radio(1),
      ...(g.focus ? [marching(rr(10, y1 - 14, 124, y2 - y1 + 28, 8), ctx.t, 0)] : []),
    ]
  },
}

// ── TABS ────────────────────────────────────────────────────────────────────
/** Three tabs over a dotted rule; the selected tab's stretch of the rule thickens. The panel is a bar chart per tab. */
const TABS = { y: 22, rule: 40, xs: [26, 72, 118], half: 20, names: ['DAY', 'WEEK', 'YEAR'] }
const TAB_DATA = [
  [.18, .12, .1, .22, .46, .72, .58, .64, .8, .66, .52, .7, .44, .3],
  [.42, .55, .5, .68, .6, .74, .9, .62, .58, .7, .76, .64, .82, .7],
  [.3, .34, .4, .38, .5, .56, .62, .6, .7, .74, .72, .84, .9, .96],
]
export const tabsCard: WidgetPreset = {
  id: 'ui-tabs', name: 'Tabs', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { tab: 1 },
  controls: [{ key: 'tab', kind: 'segmented', options: 3, optionLabels: TABS.names, box: [4, TABS.y - 6, 136, TABS.rule - TABS.y + 10], label: 'Range' }],
  layers: ctx => {
    const s = ui(ctx, 'tab'), sel = int(ctx.data.tab, 0, 2), p = ptr(ctx), hot = p ? int(p.x / 48 - .5, 0, 2) : sel
    const thin: Pt[] = [], thick: Pt[] = []
    for (let x = 6; x <= 138 + 1e-9; x += 3.3) (Math.abs(x - TABS.xs[sel]) <= TABS.half ? thick : thin).push([x, TABS.rule])
    const bars = TAB_DATA[sel], last = bars.length - 1
    const col = { gap: 9, pitch: 3.3, height: 70, size: 2.2 }, x0 = 14, base = 132
    return [
      ...TABS.names.map((name, i) => layer(dimmed(T.big(name, TABS.xs[i], TABS.y, { ...BODY, align: 'center' }), s.pressed && i === hot ? PRESS : 1), i === sel ? 'value' : 'mid')),
      layer(T.dots(thin, 1.2), 'faint'), layer(T.dots(thick, 2.4), 'value'),
      ...(s.hover ? glow(rr(TABS.xs[hot] - TABS.half, TABS.y - 4, 2 * TABS.half, 17, 8.5)) : []),
      ...(s.focus ? [marching(rr(3, TABS.y - 6, 138, TABS.rule - TABS.y + 10, 6), ctx.t, 0)] : []),
      layer(T.dotBars(bars.slice(0, last), x0, base, col), 'mid'),
      layer(T.dotBars([bars[last]], x0 + last * col.gap, base, col), 'value'),
    ]
  },
}

// ── CHIPS ───────────────────────────────────────────────────────────────────
/** Four stadium filter chips, each its own toggle: on = value outline + label, off = mid. */
const CHIPS = { w: 62, h: 24, xs: [6, 76], ys: [46, 84], items: [{ key: 'all', label: 'ALL' }, { key: 'live', label: 'LIVE' }, { key: 'saved', label: 'SAVED' }, { key: 'muted', label: 'MUTED' }] }
const chipBox = (i: number) => [CHIPS.xs[i % 2], CHIPS.ys[Math.floor(i / 2)]] as const
export const chipsCard: WidgetPreset = {
  id: 'ui-chips', name: 'Chips', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { all: 0, live: 1, saved: 1, muted: 0 },
  controls: CHIPS.items.map(({ key, label }, i): Control => {
    const [x, y] = chipBox(i)
    return { key, kind: 'toggle', box: [x, y, CHIPS.w, CHIPS.h], label }
  }),
  layers: ctx => {
    const out: Layer[] = [layer(T.text('FILTERS', 6, 24), 'idle')]
    const n = CHIPS.items.reduce((a, { key }) => a + (ctx.data[key] >= .5 ? 1 : 0), 0)
    CHIPS.items.forEach(({ key, label }, i) => {
      const s = ui(ctx, key), on = ctx.data[key] >= .5, [x, y] = chipBox(i), v = s.pressed ? PRESS : 1, shape = rr(x, y, CHIPS.w, CHIPS.h, CHIPS.h / 2)
      out.push(
        layer(at(T.dots(shape(0, OUTLINE.spacing), OUTLINE.size), v), on ? 'value' : 'mid'),
        layer(dimmed(T.big(label, x + CHIPS.w / 2, y + CHIPS.h / 2 - 4.5, { ...BODY, align: 'center' }), v), on ? 'value' : 'mid'),
        ...states(s, ctx.t, shape, shape, 5),
      )
    })
    out.push(layer(T.text(`${n} ACTIVE`, 138, 132, { align: 'right' }), 'mid'))
    return out
  },
}

