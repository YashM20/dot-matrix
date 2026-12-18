/**
 * COMPONENTS v2 · feedback: PROGRESS (a determinate rail with a red live head), LOADERS (spinner, bounce, pulse) and
 * TOAST (a notification stack with an auto-dismiss rail).
 */
import { clamp } from '../../engine/math'
import type { Layer, Tone } from '../../engine/types'
import { TAU, TILE, dim, layer, type WidgetPreset } from '../types'
import { OUTLINE, PRESS, at, circle, clear, dimmed, onCard, rr, rrect, states, ui } from './components-kit'
import { scrubber } from '../dot-controls'
import { BODY, T, frac, style, type Pt } from './components-shared'

// ── PROGRESS ────────────────────────────────────────────────────────────────
/** Determinate progress: percentage hero, the slider's dot rail filled to a red live head, a caption row. */
const PROG = { x0: 6, x1: 138, y: 98, top: 38, spacing: 4.4, size: 2.1, knob: 8, gap: 6, total: 3.2 }
export const progressCard: WidgetPreset = {
  id: 'ui-progress', name: 'Progress', group: 'composite', chrome: 'dots', grid: TILE, style,
  defaults: { progress: .64 },
  controls: [{ key: 'progress', kind: 'slider', box: [PROG.x0 - 4, PROG.y - 10, PROG.x1 - PROG.x0 + 8, 20], label: 'Sync progress' }],
  layers: ctx => {
    const s = ui(ctx, 'progress'), v = clamp(ctx.data.progress), pct = Math.round(v * 100)
    const span = PROG.x1 - PROG.x0, big = { lattice: 2.5, smooth: true }, pctOpts = { lattice: 1.6 }
    const hw = T.bigSize(String(pct), big)[0], pw = T.bigSize('%', pctOpts)[0], left = 72 - (hw + 3 + pw) / 2, pv = s.pressed ? PRESS : 1
    const bar = rr(PROG.x0 - 3, PROG.y - 3, span + 6, 6, 3)
    // the bar runs to 3 cells from each edge: its glow drops the sites the card would cut (#736)
    return [
      layer(T.big(String(pct), left, PROG.top, big), 'value'),
      layer(T.heroUnit(String(pct), '%', left, PROG.top, big, pctOpts), 'idle'),
      ...scrubber(PROG, v, ['value', 'faint', 'active'], pv),
      layer(T.text('SYNC', PROG.x0, PROG.y + 12), 'idle'),
      layer(T.text(`${(PROG.total * v).toFixed(1)}/${PROG.total} GB`, PROG.x1, PROG.y + 12, { align: 'right' }), 'mid'),
      ...states(s, ctx.t, clear(bar, onCard), bar, 5),
    ]
  },
}

// ── LOADERS ─────────────────────────────────────────────────────────────────
/** Three indeterminate loaders, pure in t: a tone-stepping spinner (red head), a bounce, a pulse. `run` 0 parks them. */
const LOAD = { y: 72, xs: [26, 72, 118] as const, names: ['SPIN', 'BOUNCE', 'PULSE'] }
const SPIN_TONES: Tone[] = ['active', 'value', 'idle', 'mid']
const spinner = (cx: number, cy: number, t: number, run: boolean): Layer[] => {
  const n = 12, head = Math.floor(t * 10) % n
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU, age = (head - i + n) % n
    return layer(T.dots([[cx + 16 * Math.sin(a), cy - 16 * Math.cos(a)]], 4.4), run ? SPIN_TONES[age] ?? 'faint' : 'faint')
  })
}
const bounce = (cx: number, cy: number, t: number, run: boolean): Layer[] => [-1, 0, 1].map(k => {
  const lift = run ? Math.round(Math.max(0, Math.sin(t * 1.6 * TAU - (k + 1) * .9)) * 9) : 0
  return layer(T.dots([[cx + k * 12, cy + 4 - lift]], 7), lift > 4 ? 'value' : 'idle')
})
const pulse = (cx: number, cy: number, t: number, run: boolean): Layer[] => [
  layer(T.dots([[cx, cy]], 7), 'value'),
  ...(run ? [0, 1, 2].map(k => {
    const age = frac(t * .8 + k / 3), r = Math.round(6 + age * 14)
    return layer(T.dotRing(cx, cy, r, { spacing: 3.3, size: 1.5 }), age < .34 ? 'value' : age < .67 ? 'idle' : 'mid')
  }) : []),
]
export const loadersCard: WidgetPreset = {
  id: 'ui-loaders', name: 'Loaders', group: 'composite', chrome: 'dots', grid: TILE, style, animated: true,
  defaults: { run: 1 },
  controls: [{ key: 'run', kind: 'toggle', box: [2, LOAD.y - 24, 140, 48], label: 'Loading' }],
  layers: ctx => {
    const s = ui(ctx, 'run'), run = ctx.data.run >= .5, [a, b, c] = LOAD.xs, y = LOAD.y
    const all = [...spinner(a, y, ctx.t, run), ...bounce(b, y, ctx.t, run), ...pulse(c, y, ctx.t, run)]
    const area = rr(2, y - 24, 140, 48, 24)
    return [
      ...(s.pressed ? all.map(l => ({ ...l, field: dim(l.field, PRESS) })) : all),
      ...LOAD.names.map((name, i) => layer(T.text(name, LOAD.xs[i], y + 32, { align: 'center' }), 'mid')),
      ...states(s, ctx.t, clear(area, onCard), area, 0),
    ]
  },
}

// ── TOAST ───────────────────────────────────────────────────────────────────
/**
 * Notification stack: the newest toast slides in from the top, an older one sits dimmer below it, and an
 * auto-dismiss rail drains under the newest. The × toggles `dismissed` (a data spring): the newest slides out
 * to the right and the older one rises into its slot; pressing × again brings it back.
 */
const TOAST = { x: 6, w: 132, h: 34, top: 34, gap: 12, bx: 118, reveal: .6, period: 6, dist: 60, rail: 3.6 }
const TOASTS = ['SYNC DONE', '3 FILES IN']
export const toastCard: WidgetPreset = {
  id: 'ui-toast', name: 'Toast', group: 'composite', chrome: 'dots', grid: TILE, style, animated: true,
  defaults: { dismissed: 0 }, springKeys: ['dismissed'],
  controls: [{ key: 'dismissed', kind: 'toggle', box: [TOAST.bx - 12, TOAST.top + TOAST.h / 2 - 12, 24, 24], label: 'Dismiss notification' }],
  layers: ctx => {
    const s = ui(ctx, 'dismissed'), gone = clamp(ctx.data.dismissed), v = s.pressed ? PRESS : 1
    // reduced motion: the newest toast fully in, its rail still full
    const age = ctx.reducedMotion ? TOAST.reveal : ctx.t % TOAST.period, e = 1 - (1 - clamp(age / TOAST.reveal)) ** 3
    const slot2 = TOAST.top + TOAST.h + TOAST.gap
    const toast = (text: string, x: number, y: number, a: number, close: boolean): Layer[] => {
      if (a <= .02) return []
      const cy = y + TOAST.h / 2, cx = x + TOAST.bx - TOAST.x
      const arm = (sx: number): Pt[] => [-3, -2, -1, 0, 1, 2, 3].map((i): Pt => [cx + i * 1.7, cy + sx * i * 1.7])
      return [
        layer(dimmed(T.dots(rrect(x, y, TOAST.w, TOAST.h, TOAST.h / 2, OUTLINE.spacing), OUTLINE.size), a), 'value'),
        layer(dimmed(T.big(text, x + 14, cy - 4.5, BODY), a), 'value'),
        ...(close ? [layer(at(T.dots([...arm(1), ...arm(-1)], 1.6), v * a), 'value')] : []),
      ]
    }
    // newest: slides down on arrival, out to the right when dismissed; older: rises into the top slot as the newest leaves
    const newest = toast(TOASTS[0], TOAST.x + gone * 150, TOAST.top - (1 - e) * TOAST.dist, e * (1 - gone), true)
    const older = toast(TOASTS[1], TOAST.x, slot2 - gone * (slot2 - TOAST.top), .45 + .55 * gone, gone > .5)
    // auto-dismiss rail under the stack: drains over `rail` seconds after the newest lands
    const n = 26, left = Math.round(n * (1 - clamp((age - TOAST.reveal) / TOAST.rail))) * (1 - gone)
    const rail: Pt[] = Array.from({ length: n }, (_, i): Pt => [12 + i * 120 / (n - 1), 126])
    return [
      layer(T.text(gone > .5 ? '1 NOTICE' : '2 NOTICES', TOAST.x + 2, 22), 'idle'),
      ...older, ...newest,
      layer(T.dots(rail.slice(0, Math.round(left)), 1.5), 'mid'),
      layer(T.dots(rail.slice(Math.round(left)), 1), 'faint'),
      ...(e > .99 ? states(s, ctx.t, circle(TOAST.bx, TOAST.top + TOAST.h / 2, 9), circle(TOAST.bx, TOAST.top + TOAST.h / 2, 9), 3) : []),
    ]
  },
}
