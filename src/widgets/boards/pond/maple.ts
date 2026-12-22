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
import { toneIndex } from '../../../engine/buffer/dotBuffer'
import { frameMemo } from '../../../engine/sampler/repeat'
import type { Field, Layer, Tone } from '../../../engine/types'
import { TILE, type WidgetContext, type WidgetPreset } from '../../types'
import { KOI_MAPLE } from '../../creditSources'
import { H, INKS, KOI_RED, W } from './maple-art'
import { getMapleAt, newFrame, paint, poseKey, warmScene, type Frame } from './maple-scene'
import { warmSlices } from '../../slices'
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
const TONE_IDX = new Int8Array(TONES.map(t => toneIndex(t, 0)))
const TONE_CODE = new Map(TONES.map((t, i) => [t, i]))
/** Lookup tables per ink (what = 0 floor / 2 shadow, what = 1 koi, accent = 1 active / 2 activeDim). */
const FLOOR_VAL = new Float32Array(INKS.length), FLOOR_TONE = new Int8Array(INKS.length)
const KOI_VAL = new Float32Array(INKS.length), KOI_TONE = new Int8Array(INKS.length)
const ACC1_VAL = new Float32Array(INKS.length)
for (let i = 0; i < INKS.length; i++) {
  const [ft, fv] = LADDER[RUNG[i]]
  FLOOR_VAL[i] = fv; FLOOR_TONE[i] = TONE_IDX[TONE_CODE.get(ft)!]
  const [kt, kv] = LADDER[RUNG[i] >= KOI_WHITE ? LADDER.length - 1 : RUNG[i]]
  KOI_VAL[i] = KOI_RED[i] ? accentValue(i) : kv
  KOI_TONE[i] = KOI_RED[i] ? toneIndex(KOI_RED[i] === 1 ? 'active' : 'activeDim', 0) : TONE_IDX[TONE_CODE.get(kt)!]
  ACC1_VAL[i] = accentValue(i)
}
const TONE_ACTIVE = toneIndex('active', 0), TONE_ACTIVE_DIM = toneIndex('activeDim', 0)
const TONE_NAME: readonly Tone[] = ['faint', 'mid', 'idle', 'value', 'activeDim', 'active']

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
  let fr: Frame | undefined, values: Float32Array | undefined, inks: Uint8Array | undefined, tones: Int8Array | undefined
  const at = (u: number, v: number) => Math.round(v * (H - 1)) * GW + Math.round(u * (GW - 1))
  const fill = (t: number) => {
    fr ??= newFrame()
    values ??= new Float32Array(GW * H)
    if (look === 'colour') inks ??= new Uint8Array(GW * H)
    else tones ??= new Int8Array(GW * H)
    paint(fr, t)
    const fInk = fr.ink, fWhat = fr.what
    if (look === 'colour') {
      for (let y = 0; y < H; y++) {
        const py = y * W, cy = y * GW
        for (let x = 0; x < W; x++) { values[cy + x] = 1; inks![cy + x] = fInk[py + x] }
      }
      return
    }
    const mapleAt = getMapleAt()
    for (let y = 0; y < H; y++) {
      const py = y * W, cy = y * GW
      for (let x = 0; x < W; x++) {
        const p = py + x, c = cy + x, ink = fInk[p], w = fWhat[p]
        if (w === 1) { values[c] = KOI_VAL[ink]; tones![c] = KOI_TONE[ink] }
        else if (w === 0 && mapleAt[p]) { values[c] = ACC1_VAL[ink]; tones![c] = mapleAt[p] === 1 ? TONE_ACTIVE : TONE_ACTIVE_DIM }
        else { values[c] = FLOOR_VAL[ink]; tones![c] = FLOOR_TONE[ink] }
      }
    }
  }
  return (t: number): Layer => {
    fill(t)
    const vals = values!, field: Field = (u, v) => vals[at(u, v)] ?? 0
    if (look === 'colour') {
      const inkBuf = inks!
      field.cells = { cols: GW, rows: H, data: vals, inks: inkBuf }
      return { field, lattice: 1, origin: ORIGIN, inks: INKS, inkOf: (_, u, v) => inkBuf[at(u, v)] }
    }
    const toneBuf = tones!
    field.cells = { cols: GW, rows: H, data: vals, tones: toneBuf }
    return { field, lattice: 1, origin: ORIGIN, toneOf: (_, u, v) => TONE_NAME[toneBuf[at(u, v)]] }
  }
}

function preset(id: string, name: string, look: Look, words: string): WidgetPreset {
  const layerAt = scene(look), memo = frameMemo(), label = caption(words)
  const frameAt = (t: number) => memo(poseKey(t), () => [label, layerAt(t)])
  let warm = false
  return {
    id, name, label: 'MAPLE', numbered: true, ...tile, mainThread: false, inset: 'dark', credit: KOI_MAPLE,
    // before the first draw (#794): the scene's one-time build in slices, then the frame at the clock in a slice of its
    // own (the same frame `layers` makes; if the koi have moved by the draw, it paints theirs with its code warm)
    prepare: (_, reducedMotion, at) => (warm ? undefined : warmSlices(() => {
      if (warmScene()) return true
      frameAt(reducedMotion || !at ? 0 : at())
      warm = true
      return false
    }, 4)),
    layers: (ctx: WidgetContext) => frameAt(ctx.reducedMotion ? 0 : ctx.t),
  }
}

export const pondMaple = preset('pond-maple', 'Pond Maple', 'colour', 'FULL COLOUR')
export const pondMapleMono = preset('pond-maple-mono', 'Pond Maple Grey', 'grey', 'ONE ACCENT')
