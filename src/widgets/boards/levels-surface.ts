/**
 * LEVELS · 04 SURFACE: a side-scroller; the moon, the far range, the pines and the ground each step at their own pitch.
 * The playable game (`src/game/`) draws the same sky and runner from here, through `./levels.ts`.
 */
import { HENRY_LEVEL } from '../creditSources'
import { clamp, hash01, smoothstep } from '../../engine/math'
import type { Field } from '../../engine/types'
import { layer, type LatticeField, type WidgetPreset } from '../types'
import { lift, scene, score, title, valued } from './levels-kit'
import { N, cells, onLattice, type V3 } from './levels-shared'

export const SKY_STARS: V3[] = Array.from({ length: 30 }, (_, n): V3 => [Math.round(hash01(n, 41) * 140) + 2, 16 + Math.round(hash01(n, 42) * 50), .25 + .4 * hash01(n, 43)])
  .filter(([x, y]) => Math.hypot(x - 110, y - 34) > 16)
export const ridge = (x: number) => 27 + 10 * Math.sin(x * .043) + 6 * Math.sin(x * .11 + 1) + 2.5 * Math.sin(x * .29 + 2)
export const MOON = { x: 110, y: 34, r: 12 }
/** What a column of the surface sky needs, from its x alone: the pine, the ground band, the far ridge. */
interface SkyColumn { xm: number; c: number; top: number; band: number; h: number; ry: number; lit: number }
const skyColumn = (x: number, far: number, mid: number, out: SkyColumn): SkyColumn => {
  const xm = x + mid, n = Math.floor(xm / 19), xf = x + far, h = ridge(xf)
  out.xm = xm; out.c = n * 19 + 5 + Math.floor(hash01(n, 7) * 9); out.top = 116 - (12 + Math.floor(hash01(n, 8) * 14)) - 4
  out.band = 108 + Math.round(2 * Math.sin(xm * .05)); out.h = h; out.ry = 104 - Math.round(h); out.lit = ridge(xf + 1) < ridge(xf - 1) ? 0 : 1
  return out
}
/** The surface sky at whole card cell (x, y) of column `k` (`skyColumn(x)`). */
function skyCell(k: SkyColumn, x: number, y: number): number {
  if (y >= 116) return 0
  // pines (mid layer, 6 cells/s): lit on the moon side
  const { xm, c, top, band, h, ry } = k
  if (y > top && y < 112 && Math.abs(xm - c) <= (y - top) * .42) return xm >= c ? .5 : .28
  if (y >= 112 && Math.abs(xm - c) <= 1) return .2
  if (y >= band) return y === band ? .2 : .12
  // far range (2 cells/s): snow on the high peaks, lit flank facing the moon
  if (y >= ry) {
    if (y - ry < 3 && h > 36) return .5
    return (.11 + .07 * k.lit) * (1 - .45 * (y - ry) / (104 - ry + 6))
  }
  // the moon: a lit sphere with soft limb and two craters
  const mx = (x - MOON.x) / MOON.r, my = (y - MOON.y) / MOON.r, rr = mx * mx + my * my
  if (rr < 1.1) {
    const nz = Math.sqrt(Math.max(0, 1 - rr)), lam = Math.max(0, -.55 * mx - .45 * my + .7 * nz)
    const crater = Math.hypot(mx + .3, my - .25) < .22 || Math.hypot(mx - .35, my + .35) < .15 ? .7 : 1
    return clamp((.04 + .9 * lam) * crater) * smoothstep(0, 1, (1 - Math.sqrt(rr)) * MOON.r + .5)
  }
  return 0
}
const oneColumn: SkyColumn = { xm: 0, c: 0, top: 0, band: 0, h: 0, ry: 0, lit: 0 }
/** The surface sky at card cell (x, y) with the far range shifted `far` cells and the pines `mid` cells (shared with the game). */
export const surfaceSky = (x: number, y: number, far: number, mid: number) => {
  x = Math.round(x); y = Math.round(y)
  return skyCell(skyColumn(x, far, mid, oneColumn), x, y)
}
/**
 * The card's lifted sky, one value per card cell, for the last two (far, mid) shifts. The column terms are worked out
 * once per column instead of once per cell (nine sines a cell before): the same values, cell for cell.
 */
const skyTables: { far: number; mid: number; v: Float64Array }[] = []
function skyTable(far: number, mid: number): Float64Array {
  const kept = skyTables.find(s => s.far === far && s.mid === mid)
  if (kept) return kept.v
  const W = N + 1, v = new Float64Array(W * W), k: SkyColumn = { ...oneColumn }
  // a column runs through a few flat values (void, pines, ground band): `lift` is taken again only when the value changes
  let lastIn = NaN, lastOut = 0
  for (let x = 0; x < W; x++) {
    skyColumn(x, far, mid, k)
    for (let y = 0; y < W; y++) { const s = skyCell(k, x, y); if (s !== lastIn) { lastIn = s; lastOut = lift(s) } v[y * W + x] = lastOut }
  }
  skyTables.unshift({ far, mid, v })
  if (skyTables.length > 2) skyTables.pop()
  return v
}
const backdrop = (t: number): Field => {
  const far = Math.floor(t * 2), mid = Math.floor(t * 6)
  let sky: Float64Array | undefined
  return cells((x, y) => {
    const c = Math.round(x), r = Math.round(y)
    if (!(c >= 0 && r >= 0 && c <= N && r <= N)) return lift(surfaceSky(x, y, far, mid))
    return (sky ??= skyTable(far, mid))[r * (N + 1) + c]
  })
}
export const RUN_A = ['..##..', '..##..', '.####.', '#.##.#', '..##..', '.#..#.', '#....#']
export const RUN_B = ['..##..', '..##..', '.####.', '.###.#', '..##..', '..##..', '..#.#.']
const SPEED = 6 // ground lattice cells per second (12 card cells/s)
const PLAYER_C = 16, GROUND_R = 58, CRATE_GAP = 24
/** Runner height above the ground (lattice cells): a jump over each crate, from the continuous scroll. */
const jumpAt = (s: number) => { const d = (((PLAYER_C + 3 + s - 7.5 + 12) % CRATE_GAP) + CRATE_GAP) % CRATE_GAP - 12; return Math.abs(d) < 5 ? Math.round(7 * (1 - (d / 5) ** 2)) : 0 }
const ground = (t: number): LatticeField => {
  const S = Math.floor(t * SPEED)
  return onLattice(2, 0, 0, (c, r) => {
    const w = c + S
    if (r === GROUND_R) return .95
    if (r > GROUND_R) {
      const rr = r - GROUND_R - 1, course = Math.floor(rr / 4)
      if (rr % 4 === 3 || (w + (course % 2) * 3) % 6 === 5) return 0
      return lift(clamp(.62 - .045 * rr))
    }
    const ox = ((w - 6) % CRATE_GAP + CRATE_GAP) % CRATE_GAP
    if (r >= GROUND_R - 3 && ox < 3) return ox === 1 && r === GROUND_R - 2 ? .3 : .75
    return 0
  })
}
const runner = (t: number): LatticeField => {
  const s = t * SPEED, h = jumpAt(s), art = h ? RUN_A : Math.floor(s / 1.5) % 2 ? RUN_A : RUN_B
  return onLattice(2, 0, 0, (c, r) => { const rr = r - (GROUND_R - 7 - h), cc = c - PLAYER_C; return rr >= 0 && rr < 7 && cc >= 0 && cc < 6 && art[rr][cc] === '#' ? 1 : 0 })
}
export const lvSurface: WidgetPreset = {
  id: 'lv-surface', name: 'Level 04', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => [
    layer(valued(SKY_STARS, .9), 'value'),
    layer(backdrop(t), 'value'),
    layer(ground(t), 'value'), layer(runner(t), 'active'),
    title('LEVEL 04'), score('03920'),
  ],
}
