/**
 * FRAMES · the filling station in the snow (#934): the scene's timelines. The picture itself is light baked in 3D
 * (`./frames-snow-light.ts`, rebuilt by scripts/snow/bake.py); `./frames-snow-base.ts` adds its lights up and tones
 * them, `./frames-snow-paint.ts` draws a frame with the falling snow on top.
 *
 * The place: one small island of light in a black winter forest at two in the morning. A canopy under a thick slab of
 * snow, seen three-quarter on from out in the snowfield, its lamps and lit band burning; two pumps under it, dark
 * against the shop's two windows and its door; a narrow red totem sign on its mast to the left (the one red); snowy
 * pines lit only on the side facing the station, a wall of them behind, lost in the dark; tyre ruts in the snow.
 *
 * The loop (32 s): snow falls in three planes. Twice a loop a car nobody sees turns in or out beyond the left edge:
 * its headlights swing across the forest and the snow toward the station and go out, then later swing back out
 * (`headAt`). A tap on the canopy (or Enter) makes the lamps flicker out and come back (`lampAt`). A frame is a pure
 * function of loop time, the wind and the visitor's marks.
 */
import { hash01, smoothstep } from '../../engine/math'
import { W, H } from './frames-skyline'
import { LIGHT } from './frames-snow-light'

/** Loop length (s). */
export const P = 32
/** The canopy (its roof, the space under it and its posts) and the sign as boxes on the scene grid: x0, y0, x1, y1. */
export const CANOPY_BOX = LIGHT.canopy as unknown as [number, number, number, number]
export const SIGN_BOX = LIGHT.sign as unknown as [number, number, number, number]

// ── the headlights ────────────────────────────────────────────────────────────
/**
 * When the hidden car's lights show (loop time, s). Coming in: they come up on the forest, swing across the snow to
 * the station, rest there and go out. Going out: they come on at the station and swing back out to the forest.
 */
export const HEAD = { inOn: 8, inSwing: 9, inRest: 12, inOff: 14, inGone: 15, outOn: 22, outSwing: 23, outRest: 26, outGone: 27 }
/** The baked keys of the swing, forest to station. */
export const KEYS = 3
/**
 * How strongly each headlight key shows at loop time lt (0 none, 1 full): the swing is a crossfade along the keys,
 * the coming on and going out a fade of the whole.
 */
export function headAt(lt: number): number[] {
  const w = [0, 0, 0], h = HEAD
  // position along the keys (0 forest, 2 station) and how bright
  let pos = 0, on = 0
  if (lt >= h.inOn && lt < h.inGone) {
    pos = 2 * smoothstep(h.inSwing, h.inRest, lt)
    on = smoothstep(h.inOn, h.inOn + .6, lt) * (1 - smoothstep(h.inOff, h.inGone, lt))
  } else if (lt >= h.outOn && lt < h.outGone) {
    pos = 2 - 2 * smoothstep(h.outSwing, h.outRest, lt)
    on = smoothstep(h.outOn, h.outOn + .6, lt) * (1 - smoothstep(h.outRest, h.outGone, lt))
  }
  if (on <= 0) return w
  const k = Math.min(KEYS - 2, Math.floor(pos)), f = pos - k
  w[k] = on * (1 - f); w[k + 1] = on * f
  return w
}

// ── the lamps ─────────────────────────────────────────────────────────────────
/** Lamp levels: out, dim (a flash or warming up), on. */
export const OUT = 0, DIM = 1, ON = 2
/**
 * The lamps s seconds after a tap: they flicker out, stay dark for a while, then flicker back and warm up. A flash
 * lights them for .15 s; there are never more than two in a second.
 */
export const FLICKER = 4.6
export function lampAt(s: number): number {
  if (!(s >= 0) || s >= FLICKER) return ON
  if (s < .12) return OUT
  if (s < .3) return DIM
  if (s < .9) return OUT
  if (s < 1.05) return ON
  if (s < 3.4) return OUT
  if (s < 3.55) return DIM
  if (s < 3.9) return OUT
  return DIM
}

// ── the snow ──────────────────────────────────────────────────────────────────
/** Margins round the frame the flakes wrap through (cells). */
export const MX = 12, MY = 6, SX = W + 2 * MX, SY = H + 2 * MY
/**
 * The three planes, far to near: how many flakes, laps down the frame per loop, laps across per step of wind, the
 * sway's reach (cells), and whether the station and the trees hide them (the far plane falls behind them).
 */
export interface Plane { n: number; fall: number; drift: number; sway: number; behind: boolean; seed: number }
export const PLANES: readonly Plane[] = [
  { n: 1300, fall: 3, drift: 1, sway: .6, behind: true, seed: 9350 },
  { n: 340, fall: 6, drift: 2, sway: 1.2, behind: false, seed: 9351 },
  { n: 90, fall: 9, drift: 3, sway: 1.8, behind: false, seed: 9352 },
]
/** A plane's flakes: start x, start y, sway beats a loop, sway phase, brightness share. */
export interface Flakes { x0: Float32Array; y0: Float32Array; beat: Uint8Array; ph: Float32Array; v: Float32Array }
export const flakes: Flakes[] = PLANES.map(p => {
  const f: Flakes = { x0: new Float32Array(p.n), y0: new Float32Array(p.n), beat: new Uint8Array(p.n), ph: new Float32Array(p.n), v: new Float32Array(p.n) }
  for (let i = 0; i < p.n; i++) {
    f.x0[i] = hash01(i, 1, p.seed) * SX; f.y0[i] = hash01(i, 2, p.seed) * SY
    f.beat[i] = 2 + Math.floor(hash01(i, 3, p.seed) * 4); f.ph[i] = hash01(i, 4, p.seed); f.v[i] = hash01(i, 5, p.seed)
  }
  return f
})
/** The wind's steps (the arrow keys), and the step a card opens on: a light breeze to the right. */
export const WIND_MIN = -3, WIND_MAX = 3, WIND_DEFAULT = 1
export const windOf = (data: Record<string, number>) => Math.max(WIND_MIN, Math.min(WIND_MAX, Math.round(data.wind ?? WIND_DEFAULT)))
/** The wind as the title row reads it: CALM, or arrows the way it blows, one a step. */
export const windText = (w: number) => (w === 0 ? 'CALM' : `WIND ${(w > 0 ? '>' : '<').repeat(Math.abs(w))}`)
/** The same reading in words, for a screen reader and the card's name (#413): the arrows are drawn, not said. */
export const windSaid = (w: number) => (w === 0 ? 'CALM' : `WIND ${Math.abs(w)} ${w > 0 ? 'RIGHT' : 'LEFT'}`)
/** The scene grid's size, for the modules that index it. */
export { W, H }
