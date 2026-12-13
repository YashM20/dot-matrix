/**
 * COMPONENTS, the pickers (#652): a two-thumb range slider, a select menu and a date picker, in the board's kit and its
 * hover, press and focus grammar (components.ts). TILE cards, pure functions of ctx like the rest of the board: they
 * keep no state of their own, so a pure draw (`describe()`, exports, X-ray) changes nothing.
 * - RANGE: two pins on one dotted rail, the upper one above it and the lower one below, so a press always says which
 *   pin it means. A drag stops at the other pin (the drag `map` reads the other value at press).
 * - SELECT: a trigger that opens a list of four units over the card. Picking an option closes it (`handover`), and the
 *   list answers the pointer only while it is open. The chosen unit converts the speed under the trigger.
 * - DATE: one month of 2026 on a 7 × 6 grid, Monday first, a ring round the chosen day, the chevrons step the month.
 */
import type { Control } from '../../engine/context'
import { clamp } from '../../engine/math'
import type { Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor, tileCircleStyle, type WidgetContext, type WidgetPreset } from '../types'
import { OUTLINE, PRESS, at, circle, clear, dimmed, glow, marching, onCard, rr, states, ui } from './components-kit'

const T = layoutFor(TILE)
const style = tileCircleStyle
const BODY = { lattice: 1.3 }
type Pt = [number, number]
type Ctx = WidgetContext
const int = (x: number, lo: number, hi: number) => Math.round(clamp(Number.isFinite(x) ? x : lo, lo, hi))
const num = (d: Readonly<Record<string, number>>, k: string, lo: number, hi: number) => int(d[k], lo, hi)
/** Primary pointer (card cells), when the input layer provides one. */
const ptr = (ctx: Ctx) => ctx.pointers?.find(q => !q.up)

// ── RANGE ───────────────────────────────────────────────────────────────────
/** A price filter from 0 to 150 in steps of 5: one rail site per step, a pin of stem and knob per end. */
const RANGE = { x0: 12, x1: 132, y: 88, max: 150, step: 5, pitch: 4, stem: 5, pin: 15, knob: 11, band: 22 }
const rangeX = (v: number) => RANGE.x0 + (clamp(v, 0, RANGE.max) / RANGE.max) * (RANGE.x1 - RANGE.x0)
const rangeAt = (x: number) => clamp((x - RANGE.x0) / (RANGE.x1 - RANGE.x0)) * RANGE.max
const PINS = [
  { key: 'hi', side: -1, label: 'Price to', other: 'lo' },
  { key: 'lo', side: 1, label: 'Price from', other: 'hi' },
] as const
export const rangeCard: WidgetPreset = {
  id: 'ui-range', name: 'Range', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { lo: 30, hi: 105 },
  // each pin owns the band on its side of the rail; a drag stops at the other pin
  controls: PINS.map(({ key, side, label, other }): Control => ({
    key, kind: 'slider', min: 0, max: RANGE.max, step: RANGE.step, label, group: 'range',
    box: [RANGE.x0 - 6, side < 0 ? RANGE.y - RANGE.band : RANGE.y, RANGE.x1 - RANGE.x0 + 12, RANGE.band],
    map: (x, _y, _v, d = {}) => { const o = num(d, other, 0, RANGE.max), v = rangeAt(x); return key === 'lo' ? Math.min(v, o) : Math.max(v, o) },
    valueText: v => `${Math.round(v)} euros`,
  })),
  layers: ctx => {
    const lo = num(ctx.data, 'lo', 0, RANGE.max), hi = num(ctx.data, 'hi', 0, RANGE.max), a = Math.min(lo, hi), b = Math.max(lo, hi)
    const xa = rangeX(a), xb = rangeX(b), inside: Pt[] = [], outside: Pt[] = []
    for (let x = RANGE.x0; x <= RANGE.x1 + 1e-9; x += RANGE.pitch) (x >= xa - 1e-9 && x <= xb + 1e-9 ? inside : outside).push([x, RANGE.y])
    const pin = ({ key, side }: typeof PINS[number]): Layer[] => {
      const s = ui(ctx, key), x = rangeX(key === 'lo' ? lo : hi), ky = RANGE.y + side * RANGE.pin, v = s.pressed ? PRESS : 1
      return [
        layer(at(T.dots([[x, RANGE.y + side * RANGE.stem]], 2.4), v), 'value'),
        layer(at(T.dots([[x, ky]], RANGE.knob), v), 'value'),
        ...states(s, ctx.t, circle(x, ky, 6.5), circle(x, ky, 6.5), 4),
      ]
    }
    return [
      layer(T.big(`${a}-${b}`, 72, 34, { lattice: 1.8, smooth: true, align: 'center' }), 'value'),
      layer(T.dots(outside, 2.1), 'mid'), layer(T.dots(inside, 2.1), 'idle'),
      layer(T.dots([[xa, RANGE.y], [xb, RANGE.y]], 3.4), 'value'),
      ...PINS.flatMap(pin),
      layer(T.text('0', RANGE.x0, 120, { align: 'center' }), 'mid'),
      layer(T.text('EUR', 72, 120, { align: 'center' }), 'idle'),
      layer(T.text(String(RANGE.max), RANGE.x1, 120, { align: 'center' }), 'mid'),
    ]
  },
}

// ── SELECT ──────────────────────────────────────────────────────────────────
/** Speed units: the trigger shows the chosen one, the hero shows 100 km/h in it, the list lists all four. */
const UNITS = [{ name: 'KM/H', label: 'Kilometres per hour', k: 1 }, { name: 'MPH', label: 'Miles per hour', k: .621371 }, { name: 'M/S', label: 'Metres per second', k: 1 / 3.6 }, { name: 'KNOTS', label: 'Knots', k: .539957 }]
const SEL = { x: 6, y: 30, w: 132, h: 26, r: 8, listY: 62, row: 17, pad: 4 }
const LIST_H = UNITS.length * SEL.row + 2 * SEL.pad
const rowY = (i: number) => SEL.listY + SEL.pad + i * SEL.row
const rowAt = (y: number) => int(Math.floor((y - SEL.listY - SEL.pad) / SEL.row), 0, UNITS.length - 1)
/** A chevron of five sites, pointing down (or up when `up`). */
const chevron = (cx: number, cy: number, up: boolean): Pt[] => [-2, -1, 0, 1, 2].map((i): Pt => [cx + i * 2.2, cy + (up ? -1 : 1) * (2.2 - Math.abs(i) * 2.2)])
export const selectCard: WidgetPreset = {
  id: 'ui-select', name: 'Select', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { open: 0, unit: 1 }, handover: 'open',
  controls: [
    { key: 'open', kind: 'toggle', box: [SEL.x, SEL.y, SEL.w, SEL.h], label: 'Speed unit menu' },
    // the list answers only while the menu is open; a pick closes it (`handover`)
    {
      key: 'unit', kind: 'segmented', options: UNITS.length, optionLabels: UNITS.map(u => u.label), orientation: 'vertical',
      box: [SEL.x, SEL.listY, SEL.w, LIST_H], label: 'Speed unit', map: (_x, y, v, d = {}) => (d.open >= .5 ? rowAt(y) : v),
    },
  ],
  layers: ctx => {
    const o = ui(ctx, 'open'), l = ui(ctx, 'unit'), open = ctx.data.open >= .5, sel = int(ctx.data.unit, 0, UNITS.length - 1)
    const box = rr(SEL.x, SEL.y, SEL.w, SEL.h, SEL.r), cy = SEL.y + SEL.h / 2, v = o.pressed ? PRESS : 1
    const trigger: Layer[] = [
      layer(T.text('UNIT', SEL.x + 2, SEL.y - 12), 'idle'),
      layer(at(T.dots(box(0, OUTLINE.spacing), OUTLINE.size), v), open || o.focus || l.focus ? 'value' : 'mid'),
      layer(dimmed(T.big(UNITS[sel].name, SEL.x + 10, cy - 4.5, BODY), v), 'value'),
      layer(at(T.dots(chevron(SEL.x + SEL.w - 14, cy, open), 1.8), v), 'value'),
      ...states(o, ctx.t, box, box, 5),
    ]
    if (!open) {
      // closed: 100 km/h in the chosen unit, and the unit list's focus ring sits on the trigger it changes
      const speed = 100 * UNITS[sel].k, text = speed < 10 ? speed.toFixed(1) : String(Math.round(speed)), hero = { lattice: 2.5, smooth: true }
      return [
        ...trigger,
        layer(T.big(text, 72, 70, { ...hero, align: 'center' }), 'value'),
        layer(T.text('100 KM/H', 72, 78 + T.bigSize(text, hero)[1], { align: 'center' }), 'mid'),
        ...(l.focus ? [marching(box, ctx.t, 5)] : []),
      ]
    }
    const p = ptr(ctx), hot = l.hover && p ? rowAt(p.y) : -1, panel = rr(SEL.x, SEL.listY, SEL.w, LIST_H, SEL.r)
    return [
      ...trigger,
      layer(T.dots(panel(0, OUTLINE.spacing), OUTLINE.size), 'idle'),
      ...UNITS.flatMap((u, i): Layer[] => {
        const y = rowY(i) + SEL.row / 2, chosen = i === sel, pv = l.pressed && hot === i ? PRESS : 1
        return [
          ...(chosen ? [layer(at(T.dots([[SEL.x + 12, y]], 5), pv), 'value')] : []),
          layer(dimmed(T.big(u.name, SEL.x + 22, y - 4.5, BODY), pv), chosen ? 'value' : 'mid'),
          // the rows sit too close for the two-step halo: the row under the pointer gets its inner step only
          ...(hot === i ? [layer(at(T.dots(rr(SEL.x + 4, rowY(i) + 1, SEL.w - 8, SEL.row - 2, (SEL.row - 2) / 2)(0, OUTLINE.spacing), OUTLINE.size), .5), 'value')] : []),
        ]
      }),
      ...(l.focus ? [marching(panel, ctx.t, 2)] : []),
    ]
  },
}

// ── DATE ────────────────────────────────────────────────────────────────────
/** One month of 2026 on a Monday-first grid: weekday initials, day numbers, a ring round the chosen day. */
const YEAR = 2026
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const CAL = { x0: 15, dx: 19, y0: 50, dy: 15, head: 20, week: 33, nav: [112, 132] as const, ring: 7.5 }
const monthLen = (m: number) => new Date(Date.UTC(YEAR, m + 1, 0)).getUTCDate()
/** Column of the 1st, Monday = 0. */
const firstCol = (m: number) => (new Date(Date.UTC(YEAR, m, 1)).getUTCDay() + 6) % 7
const dayXY = (m: number, d: number): Pt => { const i = firstCol(m) + d - 1; return [CAL.x0 + (i % 7) * CAL.dx, CAL.y0 + Math.floor(i / 7) * CAL.dy] }
/** The day under (x, y); a blank cell before the 1st or after the last day gives the nearest day. */
const dayAt = (m: number, x: number, y: number) => {
  const c = int(Math.round((x - CAL.x0) / CAL.dx), 0, 6), r = int(Math.round((y - CAL.y0) / CAL.dy), 0, 5)
  return int(r * 7 + c - firstCol(m) + 1, 1, monthLen(m))
}
const dateText = (m: number, d: number) => `${DAY_NAMES[(firstCol(m) + d - 1) % 7]} ${d} ${MONTH_NAMES[m]} ${YEAR}`
export const dateCard: WidgetPreset = {
  id: 'ui-date', name: 'Date Picker', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { month: 11, day: 18 },
  controls: [
    {
      key: 'month', kind: 'stepper', min: 0, max: 11, step: 1, box: [CAL.nav[0] - 10, CAL.head - 7, CAL.nav[1] - CAL.nav[0] + 20, 14],
      label: 'Month', valueText: v => `${MONTH_NAMES[int(v, 0, 11)]} ${YEAR}`,
    },
    {
      key: 'day', kind: 'slider', min: 1, max: 31, step: 1, box: [CAL.x0 - 8, CAL.y0 - 7, 6 * CAL.dx + 16, 5 * CAL.dy + 14],
      label: 'Day', map: (x, y, _v, d = {}) => dayAt(num(d, 'month', 0, 11), x, y),
      valueText: (v, d) => { const m = num(d, 'month', 0, 11); return dateText(m, int(v, 1, monthLen(m))) },
    },
  ],
  layers: ctx => {
    const m = num(ctx.data, 'month', 0, 11), n = monthLen(m), day = num(ctx.data, 'day', 1, n)
    const ms = ui(ctx, 'month'), ds = ui(ctx, 'day'), p = ptr(ctx)
    // with a pointer, only the chevron under it reacts; without one (keyboard, snapshots) both do
    const over = (i: number) => !p || (p.x < (CAL.nav[0] + CAL.nav[1]) / 2 ? 0 : 1) === i
    const nav = (i: number): Layer[] => {
      const x = CAL.nav[i], tone: Tone = (i ? m >= 11 : m <= 0) ? 'mid' : 'value', v = ms.pressed && over(i) ? PRESS : 1
      return [
        layer(at(T.dotTri(i ? x + 2.6 : x - 2.6, CAL.head, 4, { k: 1.9, dir: i ? 'right' : 'left', size: 1.5 }), v), tone),
        ...(ms.hover && over(i) ? glow(clear(circle(x, CAL.head, 7), onCard)) : []),
      ]
    }
    const [sx, sy] = dayXY(m, day), dv = ds.pressed ? PRESS : 1
    const hot = ds.hover && p ? dayAt(m, p.x, p.y) : 0
    const days: Layer[] = []
    for (let d = 1; d <= n; d++) {
      const [x, y] = dayXY(m, d), weekend = (firstCol(m) + d - 1) % 7 >= 5
      days.push(layer(T.text(String(d), x, y - 3, { align: 'center' }), d === day ? 'value' : weekend ? 'mid' : 'idle'))
    }
    return [
      layer(T.big(MONTHS[m], 8, CAL.head - 4.5, BODY), 'value'),
      layer(T.text(String(YEAR), 8 + T.bigSize(MONTHS[m], BODY)[0] + 6, CAL.head - 3), 'mid'),
      ...nav(0), ...nav(1),
      ...(ms.focus ? [marching(rr(CAL.nav[0] - 9, CAL.head - 7, CAL.nav[1] - CAL.nav[0] + 18, 14, 7), ctx.t, 3)] : []),
      ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => layer(T.text(w, CAL.x0 + i * CAL.dx, CAL.week, { align: 'center' }), 'mid')),
      ...days,
      layer(at(T.dotRing(sx, sy, CAL.ring, { spacing: 2.6, size: 1.3 }), dv), 'value'),
      ...(hot && hot !== day ? glow(circle(...dayXY(m, hot), CAL.ring - 2.6)) : []),
      ...(ds.focus ? [marching(circle(sx, sy, CAL.ring), ctx.t, 2)] : []),
    ]
  },
}

export const pickerCards = [rangeCard, selectCard, dateCard]
