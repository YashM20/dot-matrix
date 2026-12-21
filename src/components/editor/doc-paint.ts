/** Paint layers in the MAKE editor document (doc.ts): the cell under a point, the brush, stroke lines and cell encoding. */
import { toBase64 } from '../../spec/codec'
import { type PaintLayer } from '../studio/doc'
import { type EditorFrame, pitchOf } from './doc-model'

// ── paint ──────────────────────────────────────────────────────────────────
/** The paint cell under frame-local px `x`, `y` (may be outside the layer). */
export const paintCellAt = (f: EditorFrame, l: PaintLayer, x: number, y: number) => {
  const k = pitchOf(f.card) * l.lattice
  return [Math.floor(x / k), Math.floor(y / k)] as const
}
/** Stamp a round brush of `size` cells (1 = one cell) at `c`,`r`; returns how many cells changed. */
export function stamp(a: Uint8Array, cols: number, rows: number, c: number, r: number, size: number, value: number): number {
  let n = 0
  const v = Math.round(Math.max(0, Math.min(1, value)) * 255)
  for (let dy = -size + 1; dy < size; dy++) for (let dx = -size + 1; dx < size; dx++) {
    if (Math.hypot(dx, dy) > size - .5) continue
    const x = c + dx, y = r + dy
    if (x < 0 || y < 0 || x >= cols || y >= rows) continue
    const i = y * cols + x
    if (a[i] !== v) { a[i] = v; n++ }
  }
  return n
}
/** Whole-cell line between two cells (Bresenham), for strokes faster than one cell per event. */
export function line(c0: number, r0: number, c1: number, r1: number): [number, number][] {
  const out: [number, number][] = [], dx = Math.abs(c1 - c0), dy = -Math.abs(r1 - r0), sx = c0 < c1 ? 1 : -1, sy = r0 < r1 ? 1 : -1
  let err = dx + dy, x = c0, y = r0
  for (let i = 0; i < 4096; i++) {
    out.push([x, y])
    if (x === c1 && y === r1) break
    const e2 = 2 * err
    if (e2 >= dy) { err += dy; x += sx }
    if (e2 <= dx) { err += dx; y += sy }
  }
  return out
}
export const encodeCells = (a: Uint8Array) => toBase64(a)
/** A 0..1 matrix (an auto-traced photo, an old DRAW JSON) into a paint layer's cells, resampled nearest. */
export function cellsFromMatrix(l: PaintLayer, m: number[][]): string {
  const rows = m.length, cols = m[0]?.length ?? 0, out = new Uint8Array(l.cols * l.rows)
  if (!rows || !cols) return toBase64(out)
  for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
    const v = m[Math.min(rows - 1, Math.floor((r * rows) / l.rows))]?.[Math.min(cols - 1, Math.floor((c * cols) / l.cols))] ?? 0
    out[r * l.cols + c] = Math.round(Math.max(0, Math.min(1, v)) * 255)
  }
  return toBase64(out)
}
