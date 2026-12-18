/**
 * COMPONENTS v2 · text and code entry: KEYPAD (a PIN pad with a ripple per press) and TEXT FIELD (a callsign with a
 * blinking red caret and a counter).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { TILE, layer, type WidgetPreset } from '../types'
import { OUTLINE, PRESS, at, circle, dimmed, rr, states, ui } from './components-kit'
import { BODY, T, frac, int, ptr, style, type Pt } from './components-shared'

// ── KEYPAD ──────────────────────────────────────────────────────────────────
/** PIN pad: four entry dots over a 3×4 grid of keys. A press dims the key and sends a ripple ring out from it. */
const PAD = { xs: [32, 72, 112], ys: [50, 76, 102, 128], keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'], pinY: 26, ripple: .5 }
const padId = (k: string) => `k${k === '*' ? 'star' : k === '#' ? 'hash' : k}`
const padKeys = PAD.keys.map((k, i) => ({ k, id: padId(k), x: PAD.xs[i % 3], y: PAD.ys[Math.floor(i / 3)] }))
export const keypadCard: WidgetPreset = {
  id: 'ui-keypad', name: 'Keypad', group: 'composite', chrome: 'dots', grid: TILE, style, animated: true,
  defaults: { pin: 2, ...Object.fromEntries(padKeys.map(k => [k.id, 0])) },
  controls: padKeys.map(({ k, id, x, y }): Control => ({ key: id, kind: 'button', box: [x - 18, y - 13, 36, 26], label: k === '*' ? 'Star' : k === '#' ? 'Hash' : k })),
  layers: ctx => {
    const pin = int(ctx.data.pin, 0, 4), p = ptr(ctx), out: Layer[] = []
    out.push(layer(T.dots([0, 1, 2, 3].filter(i => i < pin).map((i): Pt => [72 + (i - 1.5) * 12, PAD.pinY]), 5), 'value'))
    out.push(layer(T.dots([0, 1, 2, 3].filter(i => i >= pin).map((i): Pt => [72 + (i - 1.5) * 12, PAD.pinY]), 3), 'mid'))
    for (const { k, id, x, y } of padKeys) {
      const s = ui(ctx, id)
      out.push(layer(dimmed(T.big(k, x, y - 5.6, { lattice: 1.6, align: 'center' }), s.pressed ? PRESS : 1), 'value'))
      if (s.pressed) out.push(layer(at(T.dotRing(x, y, 11, { spacing: 2.6, size: 1.3 }), PRESS), 'idle'))
      out.push(...states(s, ctx.t, circle(x, y, 9), circle(x, y, 11), 0))
      // ripple: from the pointer's press time; a pressed key without pointer data shows an early frame
      // (a released touch lingers in `pointers` as `up`, so the ripple finishes on the key it was released over)
      const rel = ctx.pointers?.find(q => q.up && Math.abs(q.x - x) <= 18 && Math.abs(q.y - y) <= 13)
      const age = p && (s.pressed || s.hover) ? ctx.t - p.tDown : s.pressed ? .12 : rel ? ctx.t - rel.tDown : -1
      if (age >= 0 && age < PAD.ripple) {
        const f = age / PAD.ripple
        out.push(layer(T.dotRing(x, y, Math.round(12 + f * 14), { spacing: 3.3, size: 1.5 }), f < .34 ? 'value' : f < .67 ? 'idle' : 'mid'))
      }
    }
    return out
  },
}

// ── TEXT FIELD ──────────────────────────────────────────────────────────────
/** Dotted field with a caption, typed text, a blinking red caret and a character counter. */
const FIELD = { x: 6, y: 56, w: 132, h: 34, r: 8, pad: 10, text: 'DOT/480 NODE', blink: 1.06 }
export const textFieldCard: WidgetPreset = {
  id: 'ui-text-field', name: 'Text Field', group: 'composite', chrome: 'dots', grid: TILE, style, animated: true,
  defaults: { len: 7 },
  controls: [{ key: 'len', kind: 'stepper', min: 0, max: FIELD.text.length, step: 1, box: [FIELD.x, FIELD.y, FIELD.w, FIELD.h], label: 'Callsign', valueText: v => FIELD.text.slice(0, Math.round(v)) || 'empty' }],
  layers: ctx => {
    const s = ui(ctx, 'len'), len = int(ctx.data.len, 0, FIELD.text.length), cy = FIELD.y + FIELD.h / 2, tx = FIELD.x + FIELD.pad
    // the caret sits two cells past the last glyph column, so it never touches it
    const box = rr(FIELD.x, FIELD.y, FIELD.w, FIELD.h, FIELD.r), cx = tx + len * 6 * BODY.lattice + 2
    const caret = frac(ctx.t / FIELD.blink) < .5
    return [
      layer(T.text('CALLSIGN', FIELD.x + 2, FIELD.y - 14), 'idle'),
      layer(at(T.dots(box(0, OUTLINE.spacing), OUTLINE.size), s.pressed ? PRESS : 1), s.focus ? 'value' : 'mid'),
      ...(len ? [layer(T.big(FIELD.text.slice(0, len), tx, cy - 4.5, BODY), 'value')] : []),
      ...(caret ? [layer(T.dotLine(cx, cy - 7, cx, cy + 7, { spacing: 2.33, size: 1.6 }), 'active')] : []),
      layer(T.text(`${String(len).padStart(2, '0')}/${FIELD.text.length}`, FIELD.x + FIELD.w - 2, FIELD.y + FIELD.h + 8, { align: 'right' }), 'mid'),
      ...states(s, ctx.t, box, box, 5),
    ]
  },
}

