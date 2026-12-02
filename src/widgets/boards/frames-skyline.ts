/**
 * FRAMES · the shared skyline (#468, #467): towers, window grids, rooftop lights and bokeh discs for the scenes that
 * show a city at night (the rain window, the night city).
 *
 * - A plane holds one depth layer of towers in scene cells, with `m` cells of margin either side so a plane can pan
 *   or sway without showing its edge. `mask` is the tower's id + 1 (0 is sky), so a tap can find its tower. Towers
 *   are drawn front to back: a tower never paints over one drawn before it.
 * - A tower is a solid silhouette with setbacks (narrower tiers up top), sometimes a spire or a mast, and a regular
 *   window grid per tier: some floors dark, some windows off. Window slots keep their brightness (`win`), whether
 *   they are lit by default (`lit`) and their floor (`floor`), so a scene can switch windows on its own schedule.
 * - `skyRow` lays a row of towers left to right from a seed; heights, widths, gaps and setbacks all come from hashes.
 * - `disc` is the soft round bokeh profile; `bokehInto` adds discs to a lattice like light (screen).
 *
 * Everything here is built once from fixed seeds, so every frame drawn from it is a pure function of loop time.
 */
import type { GridConfig } from '../../engine/types'
import { hash01, smoothstep } from '../../engine/math'

/** A FRAMES scene in card cells: 192 wide, 98 tall, from card row 10 (the title row sits above it). */
export const W = 192, H = 98, Y0 = 10
/**
 * The phone form of a FRAMES card (#467): under `PHONE_BELOW` px of viewport the card is a 4:3 crop of its scene,
 * 144 of the 192 columns at full height, so a 390 px phone shows it about 270 px tall instead of 200.
 */
export const PHONE: GridConfig = { cols: 144, rows: 108, pitch: 2.25 }, PHONE_BELOW = 600
/**
 * Which part of a painted frame a card shows: `cols` card columns from scene column `x0`. The wide card shows the
 * whole frame; the phone card a crop of it. `x0` is even, so a 2-cell lattice keeps its sites.
 */
export interface Crop { x0: number; cols: number }
export const FULL: Crop = { x0: 0, cols: W }
/** Check a crop fits the frame and the lattice (a bad one would read the tables out of range). */
export function checkCrop({ x0, cols }: Crop, k: number) {
  if (x0 % k || x0 < 0 || cols < 1 || x0 + cols > W) throw new Error(`frames: crop ${x0}+${cols} is off the frame`)
}
type Pt = [number, number]
/** Sites in card cells, moved into `crop`'s cells; those outside it are dropped. The whole frame keeps the list. */
export const cropSites = ({ x0, cols }: Crop, sites: Pt[]): Pt[] =>
  (x0 === 0 && cols === W ? sites : sites.flatMap(([x, y]): Pt[] => (x - x0 >= 0 && x - x0 <= cols - 1 ? [[x - x0, y]] : [])))

/** One depth layer of towers. Index scene cell (x, y) as `y * (w + 2m) + x + m`. */
export interface Plane { w: number; h: number; m: number; mask: Uint16Array; win: Float32Array; lit: Uint8Array; floor: Uint8Array; towers: Tower[] }
/** A tower as built: its base columns, roof row (the top tier), base row, and where its roof light sits. */
export interface Tower { id: number; x0: number; w: number; top: number; base: number; tiers: [x0: number, x1: number, y0: number][]; tip: [number, number] }
export const plane = (w: number, h: number, m: number): Plane => {
  const n = (w + 2 * m) * h
  return { w, h, m, mask: new Uint16Array(n), win: new Float32Array(n), lit: new Uint8Array(n), floor: new Uint8Array(n), towers: [] }
}
/** Cell index of scene cell (x, y) in plane `p`, or -1 off the plane. */
export const cellOf = (p: Plane, x: number, y: number) => {
  const c = x + p.m, ww = p.w + 2 * p.m
  return c >= 0 && c < ww && y >= 0 && y < p.h ? y * ww + c : -1
}

/** How to draw a tower's windows: `px` across and `py` down, the share of windows lit, the dimmest lit value. */
export interface WindowStyle { px: number; py: number; lit: number; v0: number; darkFloors?: number }
/**
 * Draw one tower into `p`: tiers from the top down as `[rows, inset]` (each tier `inset` cells narrower on both sides
 * than the full width; the last tier runs to the base), an optional spire of `spire` rows, then the window grid.
 */
export function tower(p: Plane, x0: number, w: number, top: number, base: number, tiers: [number, number][], spire: number, s: WindowStyle, seed: number): Tower {
  const id = p.towers.length, built: Tower['tiers'] = []
  let y = top
  for (const [rows, inset] of [...tiers, [base - top, 0] as [number, number]]) {
    if (y >= base) break
    built.push([x0 + inset, x0 + w - inset, y])
    y += rows
  }
  // the silhouette, tier by tier
  for (const [i, [a, b, y0]] of built.entries()) {
    const y1 = i + 1 < built.length ? built[i + 1][2] : base
    for (let yy = Math.max(0, y0); yy < y1; yy++) for (let x = a; x < b; x++) { const c = cellOf(p, x, yy); if (c >= 0 && !p.mask[c]) p.mask[c] = id + 1 }
  }
  const mid = x0 + (w >> 1)
  for (let yy = top - spire; yy < top; yy++) { const c = cellOf(p, mid, yy); if (c >= 0 && !p.mask[c]) p.mask[c] = id + 1 }
  // the windows: a regular grid per tier, a margin of a cell at the sides and two rows under each roof
  let f = 0
  for (const [i, [a, b, y0]] of built.entries()) {
    const y1 = Math.min(base - 2, i + 1 < built.length ? built[i + 1][2] - 1 : base - 2), span = b - a - 2
    const off = a + 1 + ((span - 1) % s.px >> 1)
    for (let yy = y0 + 2; yy < y1; yy += s.py, f++) {
      const dark = hash01(seed, f, 468) < (s.darkFloors ?? .16)
      for (let x = off; x < b - 1; x += s.px) {
        const c = cellOf(p, x, yy)
        if (c < 0 || p.mask[c] !== id + 1) continue
        p.win[c] = s.v0 + (1 - s.v0) * hash01(x, yy, seed + 460)
        p.lit[c] = !dark && hash01(x, yy, seed + 459) < s.lit ? 1 : 0
        p.floor[c] = f & 255
      }
    }
  }
  const t: Tower = { id, x0, w, top, base, tiers: built, tip: [mid, top - spire - 1] }
  p.towers.push(t)
  return t
}

/** A row of towers across a plane: widths, heights and gaps as ranges, `tall` picks the ones that break the line. */
export interface RowSpec {
  seed: number; base: number; x0?: number
  width: [number, number]; top: [number, number]; gap: [number, number]
  /** Tower indices that stand tall, with their roof row. */
  tall?: Record<number, number>
  /** Share of ordinary towers with a setback. */
  setback?: number
  windows: WindowStyle
}
/** Lay `spec` across plane `p`, left to right over its margins too. Returns the towers it built. */
export function skyRow(p: Plane, spec: RowSpec): Tower[] {
  const out: Tower[] = [], h = (k: number, i: number) => hash01(k, i, spec.seed)
  let x = spec.x0 ?? -p.m, k = 0
  while (x < p.w + p.m) {
    const w = spec.width[0] + Math.floor(h(k, 1) * (spec.width[1] - spec.width[0] + 1))
    const tall = spec.tall?.[k], top = tall ?? spec.top[0] + Math.floor(h(k, 2) * (spec.top[1] - spec.top[0] + 1))
    // setbacks: a tall tower steps in twice, an ordinary one sometimes once; a narrow one never
    const tiers: [number, number][] = []
    if (w >= 7 && (tall !== undefined || h(k, 3) < (spec.setback ?? .35))) {
      const step = Math.max(1, Math.floor(w / 6))
      if (tall !== undefined && w >= 9) tiers.push([4 + Math.floor(h(k, 4) * 5), 2 * step])
      tiers.push([5 + Math.floor(h(k, 5) * 8), step])
    }
    const spire = tall !== undefined ? 3 + Math.floor(h(k, 6) * 5) : h(k, 7) < .2 ? 2 : 0
    out.push(tower(p, x, w, top, spec.base, tiers, spire, spec.windows, spec.seed * 31 + k))
    x += w + spec.gap[0] + Math.floor(h(k, 8) * (spec.gap[1] - spec.gap[0] + 1)); k++
  }
  return out
}

/** The tower id at scene cell (x, y) of plane `p` shifted right by `off` cells, or -1 for sky. */
export const towerAt = (p: Plane, x: number, y: number, off = 0) => { const c = cellOf(p, x - off, y); return c < 0 ? -1 : p.mask[c] - 1 }

// ── bokeh ─────────────────────────────────────────────────────────────────────
/** A bokeh disc's value at distance q (in radii) from its centre: a bright core falling smoothly to nothing at the rim. */
export const disc = (q: number, r: number) => (q >= 1 + .8 / r ? 0 : 1 - smoothstep(.1, 1 + .8 / r, q))
/**
 * Add a soft disc at scene point (x, y), radius r, brightness v, to a lattice of `lc` × `lr` sites `k` cells apart:
 * overlapping discs add like light, `1 − (1 − a)(1 − b)`.
 */
export function bokehInto(into: Float32Array, lc: number, lr: number, k: number, x: number, y: number, r: number, v: number) {
  const reach = r + 1.5
  const i0 = Math.max(0, Math.floor((x - reach) / k)), i1 = Math.min(lc - 1, Math.ceil((x + reach) / k))
  const j0 = Math.max(0, Math.floor((y - reach) / k)), j1 = Math.min(lr - 1, Math.ceil((y + reach) / k))
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = i * k + .5 - x, dy = j * k + .5 - y, d = disc(Math.sqrt(dx * dx + dy * dy) / r, r) * v
    if (d > 0) { const o = j * lc + i; into[o] = 1 - (1 - into[o]) * (1 - d) }
  }
}
