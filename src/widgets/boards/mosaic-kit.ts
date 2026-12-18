/**
 * MOSAIC · what the board's cards share: the photo style, fields written in card cells and limited to a box, polygon
 * and segment tests, dotted paths and rounded frames, the 0.72 caption tier and its tags, and the card header (the red
 * "NN" number and a grey glyph top-right). Only the mosaic board's own modules import it.
 */
import { clamp, len } from '../../engine/math'
import type { Field } from '../../engine/types'
import { TILE, asLabel, layer, layoutFor, tileStyle, type LatticeField, type WidgetPreset } from '../types'
import { pad2 } from '../numbered'

export const T = layoutFor(TILE)
export type Pt = [number, number]
export const N = TILE.cols - 1
/** Photo-like cards: continuous dot sizes, no quantization (luminance in, halftone out). */
export const photoStyle = { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0 }
/**
 * A field written in card cells (x,y ∈ 0..143), limited to a cell box: it reads 0 outside the box (so it
 * renders the same with or without `bounds`) and carries the box as `bounds` so the sampler skips the rest.
 */
export const cells = (f: (x: number, y: number) => number, box: [number, number, number, number] = [0, 0, N, N]): Field => {
  // the sampler visits whole cells floor(c0)…ceil(c1); clip to exactly those
  const c0 = Math.floor(box[0]), r0 = Math.floor(box[1]), c1 = Math.ceil(box[2]), r1 = Math.ceil(box[3])
  // a fresh closure, so the bounds go straight on it (no `bounded()` wrapper call per cell)
  const field: Field = (u, v) => {
    const x = u * N, y = v * N, c = Math.round(x), r = Math.round(y)
    return c < c0 || c > c1 || r < r0 || r > r1 ? 0 : f(x, y)
  }
  field.bounds = [box[0], box[1], box[2], box[3]]
  return field
}
export type Box = [number, number, number, number]
export const bbox = (pts: Pt[]): Box => [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]
/** Point in polygon (even-odd). `box` is the polygon's bbox: a point outside it is never inside, so most cells skip the edge walk. */
export const inPoly = (pts: Pt[], x: number, y: number, box?: Box) => {
  if (box && (x < box[0] || x > box[2] || y < box[1] || y > box[3])) return false
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
export const segDist = (x: number, y: number, [ax, ay]: Pt, [bx, by]: Pt) => {
  const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return len(x - ax - t * dx, y - ay - t * dy)
}

/** Evenly spaced dot sites along a polyline (spacing carried across corners, size capped so dots never touch). */
export const dotPath = (pts: Pt[], spacing: number, size: number): LatticeField => T.dotPath(pts, spacing, size)
/**
 * Rounded outline (pills, stat panels) as evenly spaced fine sites over the cell box [x, x + w - 1] × [y, y + h - 1],
 * kept a cell inside the card so no corner meets the edge.
 */
export const FRAME = { spacing: 2.2, size: 1.05 }
export const frame = (x: number, y: number, w: number, h: number, r: number): LatticeField => {
  const x0 = Math.max(1, x), x1 = Math.min(x + w - 1, N - 1)
  return T.rrect(x0, y, x1 - x0, h - 1, r, FRAME)
}
/**
 * Caption tier: the 5×7 font on a 0.72 lattice (glyph ≈ 5 cells tall, advance ≈ 4.3 cells). The
 * reference captions sit a step below the card label, so long secondary lines use this, not `T.text`.
 */
export const CAP = .72
export const cap = (s: string, col: number, row: number, align?: 'left' | 'center' | 'right') => T.big(s, col, row, { lattice: CAP, align })
export const capW = (s: string) => T.size(s)[0] * CAP
/** Dashed tag box with its caption (vision camera detections). */
export const TAG_H = 11
export const tagW = (text: string) => Math.round(capW(text)) + 8
export const tag = (x: number, y: number, text: string) => [layer(T.box(x, y, tagW(text), TAG_H, 2), 'idle'), layer(cap(text, x + 4, y + 3), 'value')]

// ── header: "NN  TITLE" label (the board number, numberBoard, in red over the chrome label) + a grey glyph top-right ──────
export const num = (p: WidgetPreset) => asLabel(layer(T.text(pad2(p.number ?? 0), 0, 0), 'active'))
/** The ⁘ menu glyph: two columns of three dots with two small dots between the rows. */
export const menuGlyph = [layer(T.dots([[137, .5], [142, .5], [137, 3.5], [142, 3.5], [137, 6.5], [142, 6.5]], 1.35), 'idle'), layer(T.dots([[139.5, 2], [139.5, 5]], 1), 'idle')]
// the bolt as sites 1.5 apart, so its dots read like the menu glyph's instead of a fine-grid cluster
const BOLT = ['..##', '.##.', '####', '.##.', '##..', '#...']
export const boltGlyph = [layer(T.dots(BOLT.flatMap((r, j) => [...r].flatMap((c, i): Pt[] => c === '#' ? [[137.5 + i * 1.5, .5 + j * 1.5]] : [])), 1.2), 'idle')]
export const waveGlyph = [layer(T.dots([[131, 3]], 1.3), 'idle'), layer(T.dotLine(134, 1.5, 134, 4.5, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dotLine(137, 0, 137, 6, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dotLine(140, 1.5, 140, 4.5, { spacing: 1, size: 1.1 }), 'idle'), layer(T.dots([[143, 3]], 1.3), 'idle')]
/** The y of a polyline (points left to right) at x, flat past its ends. */
export const along = (pts: Pt[], x: number) => {
  for (let i = 0; i < pts.length - 1; i++) if (x <= pts[i + 1][0]) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) }
  return pts[pts.length - 1][1]
}
