/**
 * 10 WATERFALL (#634): the pixel buffer the scene paints into, and its inks. One pixel is one card cell of the
 * 144 × 132 area under the label row. An ink is a tone of the board's greys and a value (the dot's size and
 * opacity); there is no red (see `./waterfall-art.ts`).
 */
import type { Tone } from '../../../engine/types'

/** The scene in pixels: the card's columns, and its rows from row 12. */
export const W = 144, H = 132
/** The loop: 8 frames of 100 ms. */
export const FRAMES = 8

/** Tone index → tone: 0 is an empty pixel. */
export const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value']
/** An ink: tone index (0 clears the pixel) and value. */
export type Ink = readonly [tone: number, value: number]
export const CLEAR: Ink = [0, 0]

// the fall, darkest to brightest
export const W_DARK: Ink = [1, 1], W_BACK: Ink = [2, .75], W_MID: Ink = [2, 1], W_LIGHT: Ink = [3, .75], W_PALE: Ink = [3, 1]
export const W_WHITE: Ink = [4, .75], W_HOT: Ink = [4, 1]
// rocks: dark underside, face, upper face, lit top edge
export const R_UNDER: Ink = [1, 1], R_FACE: Ink = [2, .5], R_UP: Ink = [2, 1], R_TOP: Ink = [3, 1]
// grass: the clump, blades, the lighter blades
export const G_BASE: Ink = [3, .75], G_BLADE: Ink = [3, 1], G_LIT: Ink = [4, .75]
// the pool, front (darkest) to back, its ripples and the fall's reflection
export const P_FRONT: Ink = [1, 1], P_DEEP: Ink = [2, .5], P_BODY: Ink = [2, .75], P_BACK: Ink = [2, 1], P_RIPPLE: Ink = [3, .75]
export const P_RING: Ink = [4, .75], P_RING_FAR: Ink = [3, 1], P_GLINT: Ink = [3, 1]
// spray and mist
export const MIST: Ink = [3, .25], SPRAY: Ink = [3, .5], DROP: Ink = [4, .5]

/** One painted frame: value and tone index per pixel, row by row. */
export interface Frame { v: Float32Array; tone: Uint8Array }
export type Put = (x: number, y: number, ink: Ink) => void
export const newFrame = (): Frame => ({ v: new Float32Array(W * H), tone: new Uint8Array(W * H) })
/** Set pixel (x, y) of `fr` to `ink` (outside the scene: nothing). */
export const putter = (fr: Frame): Put => (x, y, [t, v]) => {
  x = Math.round(x); y = Math.round(y)
  if (x >= 0 && x < W && y >= 0 && y < H) { const i = y * W + x; fr.v[i] = v; fr.tone[i] = t }
}
