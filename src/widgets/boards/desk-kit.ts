/**
 * DESK · what the calculator and the label maker share (#618): a cell raster with a tone per dot (one layer for the
 * paper, tape and ink, as the printer paints its own in `./desk-paint.ts`) and a reader for button presses.
 *
 * Presses: on a clocked frame a pointer press counts once, at its `tDown`, on the control under it; a key (Space or
 * Enter on a focused control, or a held key on the card's page) counts when its data goes up and no pointer is on
 * that control. In a still (reduced motion, no clock) every press may carry the same `tDown`, so there a press is
 * only the data going up, which a pointer press sets too (like the arcade sessions, #495).
 */
import type { Control } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { TONE } from '../../engine/buffer/dotBuffer'
import { GLYPH_ADVANCE, glyph } from '../../engine/fields/bitmapFont'
import { pick } from '../../engine/interaction/controls'
import { TILE, type WidgetContext } from '../types'

export const COLS = TILE.cols, ROWS = TILE.rows
/** Tones by index, as the printer keeps them. */
export const Tn = { None: 0, Faint: 1, Mid: 2, Value: 3, Active: 4, Idle: 5 } as const
export type Tn = typeof Tn[keyof typeof Tn]
const TONES: Tone[] = ['faint', 'faint', 'mid', 'value', 'active', 'idle']
const TN_IDX = [-1, TONE.faint, TONE.mid, TONE.value, TONE.active, TONE.idle]

/** A 144 × 144 raster of dot values and tones, drawn as one cell layer. */
export class Cells {
  readonly v = new Float32Array(COLS * ROWS)
  readonly tn = new Uint8Array(COLS * ROWS)
  readonly tnIdx = new Int8Array(COLS * ROWS).fill(-1)
  clear() { this.v.fill(0); this.tn.fill(Tn.None); this.tnIdx.fill(-1) }
  set(x: number, y: number, v: number, tn: Tn) {
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return
    const i = y * COLS + x
    this.v[i] = v; this.tn[i] = tn; this.tnIdx[i] = TN_IDX[tn]
  }
  /** A 5 × 7 line, top-left at (x, y), only rows inside [top, bottom]; the first `n` glyphs (all by default). */
  text(s: string, x: number, y: number, tn: Tn, top = 0, bottom = ROWS - 1, n = Infinity) {
    ;[...s].slice(0, n).forEach((ch, i) => glyph(ch).forEach((bits, gy) => bits.forEach((on, gx) => {
      if (on && y + gy >= top && y + gy <= bottom) this.set(x + i * GLYPH_ADVANCE + gx, y + gy, 1, tn)
    })))
  }
  /** The raster as a layer; `text` is what it says, for `describe()` and screen readers. */
  layer(text: string): Layer {
    const at = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
    const field: Field = Object.assign((u: number, v: number) => this.v[at(u, v)], { text })
    field.cells = { cols: COLS, rows: ROWS, data: this.v, tones: this.tnIdx }
    return { field, toneOf: (_v, u, v) => TONES[this.tn[at(u, v)]] }
  }
}
/** Cells a 5 × 7 line of `s` takes across. */
export const width1 = (s: string) => Math.max(0, [...s].length * GLYPH_ADVANCE - 1)

/** Reads this frame's presses on `keys` (data keys of buttons in `controls`), in order. */
export function pressReader(controls: readonly Control[], keys: readonly string[]) {
  let lastDown = -Infinity
  const held = new Map<string, boolean>()
  return {
    reset(ctx?: WidgetContext) {
      held.clear()
      lastDown = Math.max(-Infinity, ...(ctx?.pointers ?? []).map(p => p.tDown))
    },
    read(ctx: WidgetContext, still: boolean): string[] {
      const out: { at: number; key: string }[] = [], ps = ctx.pointers ?? [], t = ctx.t
      const mine = (key: string) => keys.includes(key)
      let newest = lastDown
      for (const p of ps) {
        if (!(p.tDown > lastDown && p.tDown > 0)) continue
        const key = pick(controls, p.x, p.y)
        if (!still && key && mine(key)) out.push({ at: p.tDown, key })
        newest = Math.max(newest, p.tDown)
      }
      lastDown = newest
      for (const key of keys) {
        const on = (ctx.data[key] ?? 0) >= .5
        const pointed = !still && ps.some(p => (p.down || t - p.tDown < .35) && pick(controls, p.x, p.y) === key)
        if (on && !held.get(key) && !pointed) out.push({ at: t, key })
        held.set(key, on)
      }
      return out.sort((a, b) => a.at - b.at).map(o => o.key)
    },
  }
}

/**
 * `make()` on the first call, the same value after. The calculator, the label maker and the typewriter build their
 * fixed parts (key caps, the body's outline, rasters) this way: the sampling worker draws them until a visitor
 * presses a key, so the main thread loads their code with the printer's and builds nothing it doesn't draw (#794).
 */
export const once = <V>(make: () => V) => { let v: V | undefined; return () => (v ??= make()) }

/** Smoothstep. */
export const ease = (p: number) => { const q = Math.min(1, Math.max(0, p)); return q * q * (3 - 2 * q) }
