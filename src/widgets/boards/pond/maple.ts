/**
 * 11 MAPLE and 12 MAPLE in grey (#715): "Koi Beneath the Maple" by @BeyondTheBoxCN, copied pixel for pixel. One
 * picture pixel is one card cell: 129 × 132 from column 7, row 12 (`./maple-art.ts`), about 17,000 dots.
 *
 * Two looks of one scene (`./maple-scene.ts`) until the owner picks:
 * - `pond-maple`: the reference's own 48 inks (`Layer.inks`), the documented exception to the one accent
 *   (DESIGN.md "Full colour pictures"). Every dot is full size; the colour carries the picture.
 * - `pond-maple-mono`: the board's greys, darkest ink to brightest on an eight-step ladder of tone and dot size, with the
 *   accent only on the koi's red and the maple's red leaves (their reflections and shaded leaves in the dim accent).
 *
 * The frame is a pure function of t (the koi swim and sway, their shadows follow), so the cards keep no state and
 * `pureDraw` frames need nothing special. At t = 0, and always under reduced motion, the frame is the reference.
 */
import { frameMemo } from '../../../engine/sampler/repeat'
import type { Field, Layer, Tone } from '../../../engine/types'
import { TILE, type WidgetContext, type WidgetPreset } from '../../types'
import { KOI_MAPLE } from '../../creditSources'
import { H, INKS, KOI_RED, W } from './maple-art'
import { MAPLE_AT, newFrame, paint, poseKey } from './maple-scene'
import { caption, tile } from './shared'

/** Where the picture sits: its top-left card cell. The lattice under it spans the rest of the card (GW columns). */
export const ORIGIN: [number, number] = [7, 12]
const GW = TILE.cols - ORIGIN[0]

/**
 * Grey ladder, darkest first: tone and dot value (the style's quarter steps). `RUNG_L` is each rung's lightness (L*)
 * on the dark card, from the tone's luminance times the dot's opacity and area (the tile style ties both to the value).
 */
const LADDER: readonly (readonly [Tone, number])[] = [
  ['faint', .5], ['faint', .75], ['faint', 1], ['mid', .75], ['mid', 1], ['idle', 1], ['value', .75], ['value', 1],
]
const RUNG_L = [5, 12, 20, 28, 40, 59, 72, 96]
/** An ink's lightness (CIE L*). */
const lightness = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), lin = (c: number) => { c /= 255; return c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92 }
  const y = .2126 * lin(n >> 16) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255)
  return y > .008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y
}
const LIGHT = INKS.map(lightness), LO = Math.min(...LIGHT), HI = Math.max(...LIGHT)
/** How light the brightest ink gets: the inks are stretched from the bottom rung to here, so the greys use the whole ladder. */
const TOP = 90
/** Each ink's rung: the one nearest its stretched lightness. */
const RUNG = LIGHT.map(l => {
  const want = RUNG_L[0] + (l - LO) / (HI - LO) * (TOP - RUNG_L[0])
  return RUNG_L.reduce((best, r, i) => (Math.abs(r - want) < Math.abs(RUNG_L[best] - want) ? i : best), 0)
})
/** The rung (idle) from which a koi's own pixels draw white. */
const KOI_WHITE = 5
/** Accent value by brightness: the accent has one colour, so its shade is the dot's size. */
const accentValue = (ink: number) => (LIGHT[ink] > 50 ? 1 : LIGHT[ink] > 35 ? .75 : .5)
/** Tone codes of the grey frame: the ladder's tones, then the two accents. */
const TONES: readonly Tone[] = ['faint', 'mid', 'idle', 'value', 'active', 'activeDim']
const TONE_CODE = new Map(TONES.map((t, i) => [t, i]))

/**
 * The grey version's dot for ink `ink` on a pixel that shows a koi (`what` 1), a shadow (2) or the floor (0), with the
 * maple's accent mark `maple` (0 none, 1 bright, 2 dim): the koi's red and the unshaded maple leaves take the accent,
 * a koi's pale body draws white, everything else stands on the ladder.
 */
export function greyOf(ink: number, what: number, maple: number): readonly [Tone, number] {
  const accent = what === 1 ? KOI_RED[ink] : what === 0 ? maple : 0
  if (accent) return [accent === 1 ? 'active' : 'activeDim', accentValue(ink)]
  return LADDER[what === 1 && RUNG[ink] >= KOI_WHITE ? LADDER.length - 1 : RUNG[ink]]
}

type Look = 'colour' | 'grey'
/** One look's layer factory: the painted frame copied onto the lattice's cells, one layer object per distinct pose. */
function scene(look: Look) {
  const fr = newFrame(), values = new Float32Array(GW * H), inks = new Uint8Array(GW * H), tones = new Int8Array(GW * H)
  const at = (u: number, v: number) => Math.round(v * (H - 1)) * GW + Math.round(u * (GW - 1))
  const fill = (t: number) => {
    paint(fr, t)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const p = y * W + x, c = y * GW + x, ink = fr.ink[p]
      if (look === 'colour') { values[c] = 1; inks[c] = ink; continue }
      const [tone, value] = greyOf(ink, fr.what[p], MAPLE_AT[p])
      values[c] = value; tones[c] = TONE_CODE.get(tone)!
    }
  }
  return (t: number): Layer => {
    fill(t)
    const field: Field = (u, v) => values[at(u, v)] ?? 0
    field.cells = { cols: GW, rows: H, data: values }
    const base = { field, lattice: 1, origin: ORIGIN }
    return look === 'colour'
      ? { ...base, inks: INKS, inkOf: (_, u, v) => inks[at(u, v)] }
      : { ...base, toneOf: (_, u, v) => TONES[tones[at(u, v)]] }
  }
}

function preset(id: string, name: string, look: Look, words: string): WidgetPreset {
  const layerAt = scene(look), memo = frameMemo(), label = caption(words)
  return {
    id, name, label: 'MAPLE', numbered: true, ...tile, fps: 12, inset: 'dark', credit: KOI_MAPLE,
    layers: (ctx: WidgetContext) => { const t = ctx.reducedMotion ? 0 : ctx.t; return memo(poseKey(t), () => [label, layerAt(t)]) },
  }
}

export const pondMaple = preset('pond-maple', 'Pond Maple', 'colour', 'FULL COLOUR')
export const pondMapleMono = preset('pond-maple-mono', 'Pond Maple Grey', 'grey', 'ONE ACCENT')
