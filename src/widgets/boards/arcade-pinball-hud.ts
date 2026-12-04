/**
 * PINBALL's words over the table (#463): the score top right, and a message panel for the attract loop, a drained
 * ball and the end of a game. The panel clears the playfield texture and lamps under it, so the words read, and keeps
 * the rails, flippers and ball.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { BALLS, type Pin } from '../../game/pinball/sim'
import { clock, marching, rr, ui } from '../dot-controls'
import { layer, type WidgetContext } from '../types'
import { T, corner, saveBest } from './arcade-kit'

export const PIN_ID = 'pinball'
export const saveBestPin = (score: number) => saveBest(PIN_ID, score)

/** The band between the bumpers and the slingshots where a one-line message sits, and the end panel's box. */
const BAND: Box = [28, 80, 105, 93], END: Box = [16, 62, 117, 112]
type Box = [number, number, number, number]
const inBox = ([x0, y0, x1, y1]: Box, [x, y]: [number, number]) => x > x0 && x < x1 && y > y0 && y < y1
/** Cleared copies of the layers that are the same object every frame (the static table), per box. */
const kept = new WeakMap<Layer, Layer>()
/** Site layers with nothing in `box`; the ball's red stays. */
const clearing = (layers: Layer[], box: Box, dim: boolean): Layer[] => layers.map(l => {
  if (!l.sites || l.tone === 'active' || l.tone === 'activeDim') return l
  const memo = box === BAND && !dim, hit = memo ? kept.get(l) : undefined
  if (hit) return hit
  const out: Layer = { ...l, sites: l.sites.filter(p => !inBox(box, p)), tone: dim ? 'faint' : l.tone }
  if (memo) kept.set(l, out)
  return out
})

export function pinOverlay(table: Layer[], s: Pin, mode: 'attract' | 'play' | 'over', best: number, record: boolean, lamp: number): Layer[] {
  const top = corner(mode === 'attract' ? `BEST ${best}` : `${s.score}`)
  if (mode === 'over') {
    // the table dims behind the result
    return [
      ...clearing(table, END, true), top,
      layer(T.big('GAME OVER', 67, END[1] + 6, { lattice: 1.3, align: 'center' }), 'value'),
      layer(T.text(`SCORE ${s.score}`, 67, END[1] + 22, { align: 'center' }), 'idle'),
      layer(T.text(record ? 'NEW BEST' : `BEST ${best}`, 67, END[1] + 31, { align: 'center' }), 'idle'),
      ...(lamp % 6 < 4 ? [layer(T.text('TAP TO PLAY AGAIN', 67, END[1] + 41, { align: 'center' }), 'mid')] : []),
    ]
  }
  // the attract line steps aside while the ball rolls through it
  const word = mode === 'attract' ? (s.drain < 0 && inBox([BAND[0] - 3, BAND[1] - 3, BAND[2] + 3, BAND[3] + 3], [s.x, s.y]) ? '' : 'TAP TO PLAY') : s.drain > 8 ? (s.ball >= BALLS ? 'GAME OVER' : `BALL ${s.ball + 1}`) : ''
  if (!word) return [...table, top]
  return [...clearing(table, BAND, false), top, layer(T.big(word, 67, BAND[1] + 3, { lattice: 1, align: 'center' }), 'value')]
}

/** The marching focus ring round whichever control has keyboard focus. */
export function pinFocus(ctx: WidgetContext, controls: Control[]): Layer[] {
  return controls.flatMap(c => {
    const s = ui(ctx, c.key)
    if (!s.focus) return []
    const [x, y, w, h] = c.box
    return [marching(rr(x + 3, Math.max(14, y + 2), w - 6, Math.min(127, h - 4), 6), clock(s, ctx.t), 0)]
  })
}
