/**
 * PINBALL's score display (#463), a dot-matrix strip over the table (rows 0 to 17, the table starts under it).
 * - Right: six digit places on the 2-cell lattice, every font pixel a dot: the unlit pixels stay faint, the lit ones
 *   carry the score (or the attract game's), like a DMD.
 * - Left, in the card's small type: the card number and name, and under it the status line: the ball in play, event
 *   words on hits (BUMPER, LANE, TARGETS, BALL 2, NEW BEST), the bonus at a drain, and the attract and end prompts.
 */
import type { Control } from '../../engine/context'
import { glyph, GLYPH_H, GLYPH_W } from '../../engine/fields/bitmapFont'
import type { Layer, Tone } from '../../engine/types'
import { BALLS, BONUS_EACH, saying, type Pin } from '../../game/pinball/sim'
import type { Pt } from '../../game/pinball/table'
import { clock, marching, rr, ui } from '../dot-controls'
import { pad2 } from '../numbered'
import { asLabel, layer, type LatticeField, type WidgetContext } from '../types'
import { T, saveBest } from './arcade-kit'

export const PIN_ID = 'pinball'
export const saveBestPin = (score: number) => saveBest(PIN_ID, score)

/** Digit places, the right edge's last pixel column, the top pixel row (2-cell lattice sites, 12 cells a place). */
const PLACES = 6, RIGHT = 142.5, TOP = 2.5, PITCH = 2, ADV = 12
const placeX = (j: number) => RIGHT - (GLYPH_W - 1) * PITCH - (PLACES - 1 - j) * ADV
const UNLIT: Pt[] = Array.from({ length: PLACES }, (_, j) => j).flatMap(j =>
  Array.from({ length: GLYPH_W * GLYPH_H }, (_, k): Pt => [placeX(j) + (k % GLYPH_W) * PITCH, TOP + Math.floor(k / GLYPH_W) * PITCH]))
const pts = (p: Pt[], size: number): LatticeField => ({ field: () => 1, sites: p, size })

/** The lit pixels of `str` set right-aligned in the digit places (its last six characters). */
function litPixels(str: string): Pt[] {
  const chars = [...str].slice(-PLACES), out: Pt[] = []
  chars.forEach((ch, i) => {
    const j = PLACES - chars.length + i
    glyph(ch).forEach((row, y) => row.forEach((on, x) => { if (on) out.push([placeX(j) + x * PITCH, TOP + y * PITCH]) }))
  })
  return out
}

export type PinMode = 'attract' | 'play' | 'over'
/** The status line: its words and how bright. */
function status(s: Pin, mode: PinMode, best: number, record: boolean, lamp: number): [string, Tone] {
  if (mode === 'attract') return Math.floor(lamp / 12) % 2 && best > 0 ? [`BEST ${best}`, 'idle'] : ['TAP TO PLAY', 'value']
  if (mode === 'over') {
    const k = Math.floor(lamp / 12) % 3
    return k === 0 ? ['GAME OVER', 'value'] : k === 1 ? [record ? 'NEW BEST' : `BEST ${best}`, 'idle'] : ['TAP TO PLAY', 'value']
  }
  if (s.drain >= 0) {
    if (s.bonus > 0 && s.drain < 36) return [`BONUS ${s.bonus * BONUS_EACH}`, 'value']
    return s.ball >= BALLS ? ['GAME OVER', 'value'] : [`BALL ${s.ball + 1}`, 'idle']
  }
  const word = saying(s)
  return word ? [word, 'value'] : [`BALL ${s.ball}`, 'mid']
}

/** The display's layers for this frame; `number` is the card's place on its board. */
export function pinDmd(s: Pin, mode: PinMode, best: number, record: boolean, lamp: number, number: number): Layer[] {
  const [line, tone] = status(s, mode, best, record, lamp), lit = litPixels(String(s.score)), on = new Set(lit.map(String))
  return [
    // the status line first, so the card's accessible name opens with its news, then the name and the number
    layer(T.text(line, 0, 10), tone),
    asLabel(layer(T.text('PINBALL', 24, 0), 'idle')),
    asLabel(layer(T.text(pad2(number), 0, 0), 'idle')),
    layer(pts(UNLIT.filter(p => !on.has(String(p))), 1), 'faint'),
    layer(pts(lit, 1.75), 'value'),
  ]
}

/** The table behind the end of a game: every part faint. */
export const dimmed = (table: Layer[]): Layer[] => table.map(l => (l.sites ? { ...l, tone: 'faint' } : l))

/** The marching focus ring round whichever control has keyboard focus. */
export function pinFocus(ctx: WidgetContext, controls: Control[]): Layer[] {
  return controls.flatMap(c => {
    const s = ui(ctx, c.key)
    if (!s.focus) return []
    const [x, y, w, h] = c.box
    return [marching(rr(x + 3, Math.max(22, y + 2), w - 6, Math.min(121, h - 4), 6), clock(s, ctx.t), 0)]
  })
}
