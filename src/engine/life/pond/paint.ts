/**
 * What both looks of the koi scene draw with (`draw.ts` for the DOTS tiles, `type.ts` for the TYPE font glyphs): the
 * shared scratch, the quantize steps, the draw options, the calm surface's contour lines and the moon's reflection.
 */
import { noise2 } from '../../noise'
import { rippleGrad } from '../ripple'
import { createBodyRaster } from '../body'
import { moonAcross, nightTile } from '../sky'
import { edgeOfTangent, putGlyph, T_VALUE, type Alphabet, type Glyph, type TileRaster } from '../glyphTiles'
import type { KoiPond } from './layout'

/** Water crest light (screen), ∇h·L > .12 → '='. */
export const WL = [-.6, -.8] as const
/** Scratch shared by both looks: the body raster, a ripple gradient and the koi draw order. */
export const body = createBodyRaster()
export const grad = new Float32Array(3)
export const tileOrder: number[] = []

/** Quantize-friendly value steps: 1 → .8 → .6 → 0 (no dot). */
export const stepDown = (v: number, k: number) => { let x = v >= .95 ? 2 : v >= .75 ? 1 : 0; x -= k; return x >= 2 ? 1 : x === 1 ? .8 : x === 0 ? .6 : 0 }

export interface KoiDrawOpts {
  /** Unit light for the koi shading (x right, y down, z up; L3.6: the hub's tilt light). Default KOI_LIGHT. */
  light?: readonly [number, number, number]
  /** The hub's tilt (tx, ty): lily pads drift 3 cells per unit downhill (render-time). Default none. */
  tilt?: readonly [number, number]
}
/**
 * The calm surface: contour lines of a slowly drifting noise field (|n| < .055), drawn as faint line glyphs along the
 * contour. Pure in t; the field drifts about .4 cells/s, so a tile changes a few times a minute.
 */
export const sgrad = new Float64Array(2)
export function surfaceLine(seed: number, tx: number, ty: number, t: number): boolean {
  const x = tx / 4.2 + .035 * t, y = ty / 2.6 + .02 * t, n = noise2(x, y, seed + 3)
  if (n > .055 || n < -.055) return false
  sgrad[0] = (noise2(x + .1, y, seed + 3) - noise2(x - .1, y, seed + 3)) / 4.2; sgrad[1] = (noise2(x, y + .1, seed + 3) - noise2(x, y - .1, seed + 3)) / 2.6
  return true
}

/** The moon's reflection (L3.3, #696): its centre's height in card cells and its radius on the DOTS tiles and on the TYPE font tiles. */
export const MOON = { y: 64, r: 10, rType: 15 } as const
/**
 * The moon's reflection at night (L3.3): the pond is seen from straight above, so the moon shows as its own small disc
 * on the water. A ring of `value` line glyphs along its edge and `-` glyphs inside, at the moon's place on its arc
 * (sky.ts `moonAcross`, so it crosses the pond from left to right through the night). The water's slope (∇h) at its
 * centre sways the whole disc, so ripples move it; the dashes inside shimmer; at dusk and dawn the STBN night dither
 * thins it. It used to be a long broken column of `-` glyphs (a glitter path), which only reads when you look across
 * the water at a low angle; from above it read as a stray line (#696). Works on any tile grid of the scene's card
 * (`water` and `shore` are that grid's); glyph centres come from the glyph size, ripple coordinates from the scene's tiles.
 */
export function moonDisc(p: KoiPond, s: Float32Array, t: number, hour: number, nl: number, r: TileRaster, a: Alphabet, dash: Glyph, water = p.water, shore = p.shore) {
  const g = r.grid, py = g.pitchY ?? g.pitch, kt = p.spec.tiles, seed = p.spec.seed, R = g.pitch === 4 ? MOON.r : MOON.rType
  const hx = (dash.w - 1) / 2, hy = (dash.h - 1) / 2, edge = .75 * Math.max(g.pitch, py)
  let cx = moonAcross(hour) * p.spec.card.cols, cy: number = MOON.y
  rippleGrad(p.ripple, s, (cx - kt.ox - 1.5) / kt.pitch, (cy - kt.oy - 1.5) / kt.pitch, grad)
  const sway = (v: number) => Math.max(-R, Math.min(R, 24 * v))
  cx += sway(grad[1]); cy += sway(grad[2])
  const tx0 = Math.max(0, Math.floor((cx - R - g.ox) / g.pitch)), tx1 = Math.min(g.cols - 1, Math.ceil((cx + R - g.ox) / g.pitch))
  const ty0 = Math.max(0, Math.floor((cy - R - g.oy) / py)), ty1 = Math.min(g.rows - 1, Math.ceil((cy + R - g.oy) / py))
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    const i = ty * g.cols + tx
    if (!water[i] || shore[i] >= 0 || !nightTile(tx, ty, nl)) continue
    const qx = g.ox + tx * g.pitch + hx - cx, qy = g.oy + ty * py + hy - cy, d = Math.sqrt(qx * qx + qy * qy)
    if (d > R) continue
    if (d > R - edge) putGlyph(r, tx, ty, edgeOfTangent(a, -qy, qx), T_VALUE, .8)
    else if (noise2(tx * .9 + ty * 1.7, t * 1.2, seed + 12) > -.35) putGlyph(r, tx, ty, dash, T_VALUE, 1)
  }
}
