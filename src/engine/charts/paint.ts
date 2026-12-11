/**
 * Chart marks to layers (#132): sites become site layers (one field value per mark, quantized by the sampler), labels
 * go through `textAt`: on the card grid for 5×7 text, on their own lattice for bigger type (`bigText`, the `T.big`
 * rule: `lattice` card cells per font pixel; `smooth` below a lattice of 1.5 draws the plain glyph at twice the lattice).
 */
import type { CellBounds, GridConfig, Layer, Tone } from '../types'
import { bigText, textAt } from '../layout'
import { createRaster, sample } from '../raster/raster'
import type { Chart, Label, Mark } from './marks'

export function labelLayer(l: Label, grid: GridConfig): Layer {
  const k = l.lattice ?? 1
  if (k === 1 && !l.smooth) return { field: textAt(grid, l.text, l.col, l.row, { align: l.align }), tone: l.tone }
  return { ...bigText(grid, l.text, l.col, l.row, { lattice: k, smooth: l.smooth, align: l.align, face: l.face }), tone: l.tone }
}

export function markLayer(m: Mark): Layer {
  const v = m.value ?? 1
  return { field: () => v, sites: m.sites, size: m.size, tone: m.tone }
}

/**
 * All of a chart's `cells` marks as one layer on the card grid: a raster of their values (a later mark wins a cell it
 * shares) whose tone is read per cell, so a filled shape of thousands of cells is one array, sampled cell by cell.
 */
export function cellsLayer(marks: readonly Mark[], grid: GridConfig): Layer {
  const { cols, rows } = grid, r = createRaster(grid, 'card'), tone = new Uint8Array(cols * rows), tones: Tone[] = [], b: CellBounds = [cols, rows, -1, -1]
  for (const m of marks) {
    let t = tones.indexOf(m.tone)
    if (t < 0) t = tones.push(m.tone) - 1
    const v = m.value ?? 1
    for (const [x, y] of m.sites) {
      // a site off the card grid (not a whole cell, or outside it) has no card dot to light
      if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < cols && y < rows)) continue
      const i = y * cols + x
      r.data[i] = v; tone[i] = t
      if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y
    }
  }
  r.bounds = b
  const at = (u: number, v: number) => tone[Math.round(v * (rows - 1)) * cols + Math.round(u * (cols - 1))]
  return { field: sample(r), tone: tones[0], toneOf: (_, u, v) => tones[at(u, v)] }
}

/** Every mark (in order, empty ones skipped; the `cells` marks as one layer where the first of them is), then every label. */
export function chartLayers(c: Pick<Chart, 'marks' | 'labels'>, grid: GridConfig): Layer[] {
  const marks = c.marks.filter(m => m.sites.length), cells = marks.filter(m => m.cells), first = marks.findIndex(m => m.cells)
  const out = marks.flatMap((m, i) => (i === first ? [cellsLayer(cells, grid)] : m.cells ? [] : [markLayer(m)]))
  return [...out, ...c.labels.filter(l => l.text).map(l => labelLayer(l, grid))]
}
