/**
 * COMPONENTS · the primitive strip (bottom row of public/images/henry-example-interface-system.png): TOGGLE, PILL,
 * SLIDER, ICON BUTTON and STATUS DOT.
 */
import type { Control } from '../../engine/context'
import type { Tone } from '../../engine/types'
import { TAU, TILE, layer, type WidgetPreset } from '../types'
import { OUTLINE, PRESS, at, circle, clear, dimmed, onCard, rr, stadium, states, ui } from './components-kit'
import { scrubber, switchTrack } from '../dot-controls'
import { BODY, T, cross, style, type Pt } from './components-shared'

const outline = (x: number, y: number, w: number, h: number) => T.dots(stadium(x, y, w, h, OUTLINE.spacing), OUTLINE.size)

// ── TOGGLE ──────────────────────────────────────────────────────────────────
const TRACK = { x: 22, w: 100, h: 46 }
const toggle = (top: number, on: boolean) =>
  switchTrack({ ...TRACK, y: top, ...OUTLINE }, on ? 1 : 0, on ? 'value' : 'mid')
export const toggleCard: WidgetPreset = {
  id: 'ui-toggle', name: 'Toggle', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { on: 1, on2: 0 },
  controls: [
    { key: 'on', kind: 'toggle', box: [TRACK.x, 28, TRACK.w, TRACK.h], label: 'Toggle' },
    { key: 'on2', kind: 'toggle', box: [TRACK.x, 86, TRACK.w, TRACK.h], label: 'Second toggle' },
  ],
  // two switches, each on its own key; they start in opposite states
  layers: ctx => [
    ...toggle(28, ctx.data.on >= .5), ...toggle(86, (ctx.data.on2 ?? 0) >= .5),
    ...states(ui(ctx, 'on'), ctx.t, rr(TRACK.x, 28, TRACK.w, TRACK.h, TRACK.h / 2)),
    ...states(ui(ctx, 'on2'), ctx.t, rr(TRACK.x, 86, TRACK.w, TRACK.h, TRACK.h / 2)),
  ],
}

// ── PILL ────────────────────────────────────────────────────────────────────
const PILL = { x: 6, w: 132, h: 34 }
const pill = (top: number, text: string, tone: Tone, textTone: Tone, v = 1) => [
  layer(at(outline(PILL.x, top, PILL.w, PILL.h), v), tone),
  layer(dimmed(T.big(text, 72, top + PILL.h / 2 - 4.2, { ...BODY, align: 'center' }), v), textTone),
]
const PILLS = [{ key: 'action', top: 34, text: 'ACTION', tone: 'value', textTone: 'idle', label: 'Action' }, { key: 'destroy', top: 88, text: 'DESTRUCTIVE', tone: 'active', textTone: 'active', label: 'Destructive' }] as const
export const pillCard: WidgetPreset = {
  id: 'ui-pill', name: 'Pill', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { action: 0, destroy: 0 },
  controls: PILLS.map((p): Control => ({ key: p.key, kind: 'button', box: [PILL.x, p.top, PILL.w, PILL.h], label: p.label })),
  // press drops the pill one quantize step; hover glows, focus marches round it
  layers: ctx => PILLS.flatMap(p => {
    const s = ui(ctx, p.key)
    return [...pill(p.top, p.text, p.tone, p.textTone, s.pressed ? PRESS : 1), ...states(s, ctx.t, rr(PILL.x, p.top, PILL.w, PILL.h, PILL.h / 2), rr(PILL.x, p.top, PILL.w, PILL.h, PILL.h / 2), 4)]
  }),
}

// ── SLIDER ──────────────────────────────────────────────────────────────────
const RAIL = { x0: 6, x1: 138, spacing: 4.4, size: 2.1, knob: 18, gap: 11 }
/** Dotted rail with a knob at `value`; the filled side takes `fill`, the rest stays dim. */
const slider = (y: number, value: number, fill: Tone, knobTone: Tone) => scrubber({ ...RAIL, y }, value, [fill, 'mid', knobTone])
export const sliderCard: WidgetPreset = {
  id: 'ui-slider', name: 'Slider', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { value: .55, level: .4 },
  // P2-A test hook: both rails are draggable (detents match the 30 rail dots)
  controls: [
    { key: 'value', kind: 'slider', box: [RAIL.x0, 51 - RAIL.knob / 2, RAIL.x1 - RAIL.x0, RAIL.knob], step: 1 / 30, label: 'Value' },
    { key: 'level', kind: 'slider', box: [RAIL.x0, 105 - RAIL.knob / 2, RAIL.x1 - RAIL.x0, RAIL.knob], step: 1 / 30, label: 'Level' },
  ],
  layers: ctx => {
    const ring = (y: number) => rr(RAIL.x0 + 2, y - 6, RAIL.x1 - RAIL.x0 - 4, 12, 6)
    return [
      ...slider(51, ctx.data.value, 'idle', 'value'), ...slider(105, ctx.data.level, 'active', 'active'),
      ...states(ui(ctx, 'value'), ctx.t, ring(51), ring(51), 4), ...states(ui(ctx, 'level'), ctx.t, ring(105), ring(105), 4),
    ]
  },
}

// ── ICON BUTTON ─────────────────────────────────────────────────────────────
const BTN = { y: 76, r: 21, xs: [24, 72, 120] }
/** Heart outline: the classic parametric curve (~19 cells wide), resampled to dot sites `spacing` cells apart. */
const heart = (cx: number, cy: number, s = .58, spacing = 1.2): Pt[] => {
  const curve: Pt[] = Array.from({ length: 721 }, (_, i) => {
    const t = (i / 720) * TAU
    return [cx + s * 16 * Math.sin(t) ** 3, cy - s * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) - 1]
  })
  const sites: Pt[] = [curve[0]]; let acc = 0
  for (let i = 1; i < curve.length; i++) {
    acc += Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1])
    if (acc >= spacing) { sites.push(curve[i]); acc = 0 }
  }
  return sites
}
/** The heart filled: the same curve at shrinking scales, so the fill stays on dot sites. */
const heartFill = (cx: number, cy: number): Pt[] => [.46, .34, .22, .1].flatMap(s => heart(cx, cy, s, 2))
export const iconButtonCard: WidgetPreset = {
  id: 'ui-icon-button', name: 'Icon Button', group: 'icon', chrome: 'dots', grid: TILE, style,
  defaults: { add: 0, like: 0, more: 0 },
  controls: [
    { key: 'add', kind: 'button', box: [BTN.xs[0] - BTN.r, BTN.y - BTN.r, 2 * BTN.r, 2 * BTN.r], label: 'Add' },
    { key: 'like', kind: 'toggle', box: [BTN.xs[1] - BTN.r, BTN.y - BTN.r, 2 * BTN.r, 2 * BTN.r], label: 'Like' },
    { key: 'more', kind: 'button', box: [BTN.xs[2] - BTN.r, BTN.y - BTN.r, 2 * BTN.r, 2 * BTN.r], label: 'More' },
  ],
  // press drops a button one quantize step; the heart is a toggle that fills when on
  layers: ctx => {
    const [a, b, c] = BTN.xs, y = BTN.y, liked = (ctx.data.like ?? 0) >= .5
    const v = (key: string) => (ui(ctx, key).pressed ? PRESS : 1)
    return [
      ...BTN.xs.map((x, i) => layer(at(T.dotRing(x, y, BTN.r, { spacing: 2.6, size: 1.3 }), v(['add', 'like', 'more'][i])), 'value')),
      layer(at(cross(a, y, 7.8), v('add'))),
      layer(at(T.dots(heart(b, y, .58, 2), 1.2), v('like'))),
      ...(liked ? [layer(at(T.dots(heartFill(b, y), 1.2), v('like')))] : []),
      layer(at(T.dots([[c - 6, y], [c, y], [c + 6, y]], 3.4), v('more'))),
      // the outer buttons sit 3 cells from the edge: their glow drops the sites the card would cut (#736)
      ...(['add', 'like', 'more'] as const).flatMap((k, i) => states(ui(ctx, k), ctx.t, clear(circle(BTN.xs[i], y, BTN.r), onCard), circle(BTN.xs[i], y, BTN.r), 3)),
    ]
  },
}

// ── STATUS DOT ──────────────────────────────────────────────────────────────
/** Online (the live red dot), away (a ring), busy (a grey dot), each named in a `mid` caption under it. */
const STATUS = { y: 66, label: 20, xs: [24, 72, 120] as const, names: ['ONLINE', 'AWAY', 'BUSY'] }
export const statusDotCard: WidgetPreset = {
  id: 'ui-status-dot', name: 'Status Dot', group: 'icon', chrome: 'dots', grid: TILE, style,
  layers: () => {
    const [a, b, c] = STATUS.xs, y = STATUS.y
    return [
      layer(T.dots([[a, y]], 18), 'active'),
      layer(T.dotRing(b, y, 7, { spacing: 1.2, size: 1.4 }), 'value'),
      layer(T.dots([[c, y]], 18), 'mid'),
      ...STATUS.names.map((name, i) => layer(T.text(name, STATUS.xs[i], y + STATUS.label, { align: 'center' }), 'mid')),
    ]
  },
}
