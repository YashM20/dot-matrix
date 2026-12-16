/**
 * 10 WATERFALL (#634): a pixel-art waterfall in 8 frames, after solutionb's tutorial sheet ("waterfall in 8 frames.
 * Built in Aseprite"), drawn again in dots. Water falls between two rock ledges with grass tufts into a pool, with
 * streaks sliding down at three speeds, rolling foam at the foot and rings on the pool (`./waterfall-art.ts`).
 *
 * Each pixel of the scene is one card cell under the label row: 144 × 132 from card row 12, about 14,350 dots a
 * frame. The frame is a pure function of t (frame = floor(t / 0.1) mod 8), so goldens, exports and `describe()` see
 * the frame their t gives, and the card has no state of its own. It takes no input. At 10 fps (phones too) each
 * 100 ms frame gets exactly one tick, so the loop keeps an even beat; reduced motion holds frame 0.
 */
import { toneIndex } from '../../../engine/buffer/dotBuffer'
import { stableLayers } from '../../../engine/sampler/repeat'
import type { Field, Layer } from '../../../engine/types'
import type { WidgetPreset } from '../../types'
import { FRAMES, H, TONES, W, frame, type Frame } from './waterfall-art'
import { caption, tile } from './shared'

/** The frame of board time t: 100 ms each, looping every 8 (the epsilon keeps t = 0.3 on frame 3). */
export const frameAt = (t: number) => ((Math.floor(t * 10 + 1e-6) % FRAMES) + FRAMES) % FRAMES
const ORIGIN: [number, number] = [0, 12]
const CAPTION = caption('8 FRAMES')
const TONE_MAP = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))

const at = (u: number, v: number) => Math.round(v * (H - 1)) * W + Math.round(u * (W - 1))
/** Frame f as one multi-tone layer with direct `Field.cells` (values + tones); one layer object per frame, made on first use. */
const layerOf = (fr: Frame): Layer => {
  const tones = new Int8Array(fr.tone.length)
  for (let i = 0; i < fr.tone.length; i++) tones[i] = TONE_MAP[fr.tone[i]] ?? -1
  const field: Field = (u, v) => fr.v[at(u, v)] ?? 0
  field.cells = { cols: W, rows: H, data: fr.v, tones }
  return { field, lattice: 1, origin: ORIGIN, toneOf: (_, u, v) => TONES[fr.tone[at(u, v)] ?? 0] }
}
const frames: (Layer[] | undefined)[] = []
const layersAt = (f: number) => (frames[f] ??= stableLayers([CAPTION, layerOf(frame(f))]))

export const pondWaterfall: WidgetPreset = {
  id: 'pond-waterfall', name: 'Pond Waterfall', label: 'WATERFALL', numbered: true, ...tile, mainThread: false, fps: 10,
  credit: { by: ['solutionb'], title: 'Waterfall in 8 frames', source: 'https://x.com/SolutionB2u', note: 'the steps and the 8-frame timing; drawn again in dots' },
  layers: ctx => layersAt(ctx.reducedMotion ? 0 : frameAt(ctx.t)),
}
