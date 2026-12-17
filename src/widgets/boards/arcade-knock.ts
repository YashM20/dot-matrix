/**
 * KNOCK on a card: eight pads round a ring, each a small dotted circle. The step under the cursor holds one red dot at
 * its centre. While the machine knocks, its beats fill their pads, swell and settle; on your bar the pattern is hidden
 * and only your own knocks fill. The result shows what went wrong: a knock where there was no beat lights the pad's
 * ring, a beat you missed leaves a dim dot. Phase word in the middle, lives and round under the ring.
 */
import type { Layer } from '../../engine/types'
import { KNOCK_LIVES, KNOCK_STEPS, knock, knockBeats, knockPhase, type Knock } from '../../game/mini/knock'
import { TAU, TILE, layer, tileStyle, type WidgetPreset } from '../types'
import { PLAY_BOX, T, frame, overlay, session, type View } from './arcade-kit'

type Pt = [number, number]
/** The ring sits clear of the label row above and of the attract text band below (rows 100 on). */
const CX = 72, CY = 55, R = 36, PAD = 6, PAD_SITES = 16
const site = (i: number): Pt => [CX + R * Math.sin((i / KNOCK_STEPS) * TAU), CY - R * Math.cos((i / KNOCK_STEPS) * TAU)]
/** The dotted outline of pad i. */
const padRing = (i: number): Pt[] => { const [x, y] = site(i); return Array.from({ length: PAD_SITES }, (_, k): Pt => [x + PAD * Math.cos((k / PAD_SITES) * TAU), y + PAD * Math.sin((k / PAD_SITES) * TAU)]) }
/** A swell that starts big and shrinks over half a step, in whole size steps. */
const swell = (f: number) => (f < 0 || f >= .5 ? 0 : Math.round((1 - f * 2) * 3) / 3)

export function knockLayers(s: Knock): Layer[] {
  const { phase, p, cursor } = knockPhase(s), out: Layer[] = []
  const lit: Pt[] = [], big: Pt[] = [], missed: Pt[] = [], dim: Pt[] = [], bright: Pt[] = []
  for (let i = 0; i < KNOCK_STEPS; i++) {
    const at = site(i)
    let ring = dim
    if (phase === 'listen' && s.pattern[i]) {
      const f = p - i
      if (swell(f) > 0) big.push(at); else if (f > 0) lit.push(at)
    } else if (phase === 'knock' || phase === 'result') {
      if (s.marks[i] === 1) (s.frame - s.knockAt < s.len / 2 && i === cursor ? big : lit).push(at)
      else if (s.marks[i] === 2) ring = bright
      else if (phase === 'result' && s.pattern[i]) missed.push(at)
    }
    ring.push(...padRing(i))
  }
  out.push(layer(T.dots(dim, 1.1), 'faint'), layer(T.dots(bright, 1.3), 'value'))
  out.push(layer(T.dots(lit, 6), 'idle'), layer(T.dots(big, 8.5), 'value'), layer(T.dots(missed, 3.4), 'mid'))
  // the cursor: one red dot at the centre of the current step's pad, over its fill
  if (cursor >= 0) out.push(layer(T.dots([site(cursor)], 2.6), 'active'))
  const word = phase === 'listen' ? 'LISTEN' : phase === 'ready' ? 'YOU' : phase === 'knock' ? 'KNOCK' : s.result === 1 ? 'CLEAN' : 'MISS'
  out.push(layer(T.big(word, CX, CY - 5, { lattice: 1.3, align: 'center' }), phase === 'knock' || phase === 'ready' ? 'value' : 'idle'))
  // lives left, then the round and its beats
  const lives: Pt[] = Array.from({ length: KNOCK_LIVES }, (_, i) => [10 + i * 7, 112])
  out.push(layer(T.dots(lives.slice(0, s.lives), 2.4), 'idle'), layer(T.dots(lives.slice(s.lives), 1.4), 'faint'))
  out.push(layer(T.text(`ROUND ${s.cleared + 1}  ${knockBeats(s)} BEATS`, 140, 109, { align: 'right' }), 'mid'))
  return out
}

const KEY = 'knock'
export const knockSession = session(knock, { key: KEY, kind: 'press', loop: 19, seed: 11, still: 2.2 })
export const KNOCK_HOWTO = ['LISTEN, THEN KNOCK', 'THE SAME BEATS BACK']
export function knockFrame(ctx: Parameters<WidgetPreset['layers']>[0], v: View<Knock>): Layer[] {
  const lines = overlay(v, KNOCK_HOWTO, 'OFFBEAT')
  return frame(ctx, KEY, v, knockLayers(v.s), lines, v.mode === 'attract' ? [100, 143] : [28, 106])
}

export const knockCard: WidgetPreset = {
  id: 'arc-knock', name: 'Knock', label: 'KNOCK', group: 'composite', chrome: 'dots', numbered: true, grid: TILE, style: tileStyle, animated: true, fps: 30,
  defaults: { [KEY]: 0 },
  controls: [{ key: KEY, kind: 'button', box: PLAY_BOX, label: 'Knock: press on the beat' }],
  layers: ctx => knockFrame(ctx, knockSession.frame(ctx)),
  playing: () => knockSession.playing(),
  localState: () => knockSession.local(),
}
