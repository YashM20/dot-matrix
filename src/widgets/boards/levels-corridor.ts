/**
 * LEVELS · 01 CORRIDOR: a torchlit stone hall, walking forward; two red eyes wait past the light. The ray-plane hall
 * caster is the engine's scene3d (`src/engine/scene`); the card fills a whole frame of the hall at once from cached hits.
 */
import { HENRY_LEVEL } from '../creditSources'
import { hash01 } from '../../engine/math'
import { HALL_CEIL, HALL_FLOOR, castHall, fog, hallCells, lamp, project, seam, type Hall, type HallCells } from '../../engine/scene'
import type { Field } from '../../engine/types'
import { TILE, layer, type WidgetPreset } from '../types'
import { warmChain } from '../warm'
import { scene, score, title, valued } from './levels-kit'
import { N, T, type V3 } from './levels-shared'

// ── ray-plane hall: the engine's scene3d (`src/engine/scene`) ─────────────────────────────────
const FLOOR = HALL_FLOOR, CEIL = HALL_CEIL
const cast = castHall

// ── 01 corridor: torchlit stone hall, walking forward; two red eyes wait past the light ─────────
const HALL1: Hall = { vx: 72, vy: 66, f: 62, floor: 1, ceil: 1.15, wall: 1.1, far: 13 }
const TORCH_GAP = 3.2
const torches = (s: number, t: number) => {
  const out: { p: V3; i: number }[] = []
  for (let k = Math.floor(s / TORCH_GAP); out.length < 5; k++) {
    const z = k * TORCH_GAP + 1.4 - s
    if (z < -.8) continue
    out.push({ p: [k % 2 ? .8 : -.8, -.2, z], i: 2.1 * (.88 + .08 * Math.sin(t * 11 + k * 1.7) + .04 * Math.sin(t * 23 + k * 3.1)) })
  }
  return out
}
/** HALL1's hits and fog per card cell: lazy so importing `/levels/` stays free, warmed in `prepare()`. */
let hall1At: HallCells | undefined
const getHall1At = (): HallCells => (hall1At ??= hallCells(HALL1, TILE.cols, TILE.rows, 1.2))
interface Hall1Grid {
  s: Int8Array; x: Float64Array; y: Float64Array; z: Float64Array; fog: Float64Array
  thr1: Float64Array; thr2: Float64Array; course: Int32Array
}
let hall1Grid: Hall1Grid | undefined
function getHall1Grid(): Hall1Grid {
  if (hall1Grid) return hall1Grid
  const ha = getHall1At()
  const cols = TILE.cols, rows = TILE.rows, total = cols * rows
  const s = new Int8Array(total), x = new Float64Array(total), y = new Float64Array(total), z = new Float64Array(total)
  const fg = new Float64Array(total), thr1 = new Float64Array(total), thr2 = new Float64Array(total), course = new Int32Array(total)
  for (let r = 0; r < rows; r++) {
    const py = (r / N) * N
    for (let c = 0; c < cols; c++) {
      const px = (c / N) * N, i = r * cols + c
      const at = ha.at(px, py), h = at < 0 ? cast(HALL1, px, py) : ha.hit[at]
      if (!h) { s[i] = -1; continue }
      x[i] = h.x; y[i] = h.y; z[i] = h.z; fg[i] = at < 0 ? fog(h.z, HALL1.far, 1.2) : ha.fog[at]
      if (h.s === FLOOR) {
        s[i] = FLOOR; thr1[i] = Math.max(.05, h.fz * .8); thr2[i] = Math.max(.08, (h.fp / .55) * .8)
      } else if (h.s === CEIL) {
        s[i] = CEIL; thr1[i] = Math.max(.3, h.fz * .8)
      } else {
        const yOff = h.y + 1.15
        if (seam(yOff, .43, .05, h.fp)) { s[i] = -2; continue }
        s[i] = h.s; course[i] = Math.floor(yOff / .43); thr1[i] = Math.max(.06, (h.fz / .9) * .8)
      }
    }
  }
  return (hall1Grid = { s, x, y, z, fog: fg, thr1, thr2, course })
}
const HALL1_BUF = new Float64Array(TILE.cols * TILE.rows)
const HALL1_CELLS = { cols: TILE.cols, rows: TILE.rows, data: HALL1_BUF }
let hall1BufT = NaN
function fillHall1(t: number): void {
  const g = getHall1Grid(), s = t * .8, lights = torches(s, t), nl = lights.length
  // the torches' x, z and intensity (their y is the same -.2 for all, folded into each surface's ay²)
  const L = new Float64Array(nl * 3)
  for (let k = 0; k < nl; k++) { L[k * 3] = lights[k].p[0]; L[k * 3 + 1] = lights[k].p[2]; L[k * 3 + 2] = lights[k].i }
  // `lamp` on a hall hit: Lambert term over d (a constant on the floor and ceiling, ±dx on a wall), soft falloff over 1.7
  const lit = (hx: number, hz: number, ay2: number, dot: number, wall: number) => {
    let light = .06
    for (let k = 0; k < nl * 3; k += 3) {
      const dx = L[k] - hx, dz = L[k + 1] - hz, d = Math.sqrt(dx * dx + ay2 + dz * dz), q = d / 1.7
      light += (L[k + 2] * ((wall ? wall * dx : dot) / d)) / (1 + q * q)
    }
    return light
  }
  const cols = TILE.cols, rows = TILE.rows
  const gs = g.s, gx = g.x, gy = g.y, gz = g.z, gf = g.fog, gt1 = g.thr1, gt2 = g.thr2, gc = g.course
  // neighbouring cells on one brick share its albedo hash
  let lastBc = 0x7fffffff, lastBr = 0x7fffffff, lastBs = -1, lastAlb = 0
  for (let r = 0; r < rows; r++) {
    const hud = r < 13 ? .35 : 1, base = r * cols
    for (let c = 0; c < cols; c++) {
      const i = base + c, surf = gs[i]
      if (surf < 0) { HALL1_BUF[i] = surf === -2 ? .03 : 0; continue }
      const hx = gx[i], hz = gz[i], zw = hz + s
      let v: number
      if (surf === FLOOR) {
        const zf = zw / .7
        if ((zf - Math.floor(zf)) * .7 < gt1[i]) { HALL1_BUF[i] = .03; continue }
        const row = Math.floor(zf), col = hx / .55 + (row % 2) * .5
        if (col - Math.floor(col) < gt2[i]) { HALL1_BUF[i] = .03; continue }
        const bc = Math.floor(col)
        if (bc !== lastBc || row !== lastBr || lastBs !== FLOOR) { lastBc = bc; lastBr = row; lastBs = FLOOR; lastAlb = .5 + .25 * hash01(bc * 7 + 3, row) }
        // floor normal (0, -1, 0): ay = -.2 - 1
        v = lastAlb * lit(hx, hz, 1.44, 1.2, 0) * gf[i]
      } else if (surf === CEIL) {
        const zf = zw / 1.6
        if ((zf - Math.floor(zf)) * 1.6 >= gt1[i]) { HALL1_BUF[i] = .025; continue }
        // ceiling normal (0, 1, 0): ay = -.2 + 1.15
        v = .7 * lit(hx, hz, .9025, .95, 0) * gf[i]
      } else {
        const crs = gc[i], along = zw / .9 + (crs % 2) * .5
        if (along - Math.floor(along) < gt1[i]) { HALL1_BUF[i] = .03; continue }
        const ba = Math.floor(along)
        if (ba !== lastBc || crs !== lastBr || lastBs !== surf) { lastBc = ba; lastBr = crs; lastBs = surf; lastAlb = .55 + .35 * hash01(crs * 31 + ba, surf) }
        // wall normal: WALL_L (+1, 0, 0) at x = -1.1, WALL_R (-1, 0, 0) at x = +1.1
        const ay = -.2 - gy[i]
        v = lastAlb * lit(hx, hz, ay * ay, 0, surf === 2 ? 1 : -1) * gf[i]
      }
      HALL1_BUF[i] = (v < .95 ? v : .95) * hud
    }
  }
  hall1BufT = t
}
const hall1 = (t: number): Field => {
  const s = t * .8
  let lights: { p: V3; i: number }[] | undefined
  const f: Field = (u, v) => {
    const px = u * N, py = v * N
    const c = Math.round(px), r = Math.round(py)
    if (c >= 0 && r >= 0 && c < TILE.cols && r < TILE.rows && Math.abs(px - c) < 1e-9 && Math.abs(py - r) < 1e-9) {
      if (hall1BufT !== t) fillHall1(t)
      return HALL1_BUF[r * TILE.cols + c]
    }
    const ha = getHall1At(), at = ha.at(px, py), h = at < 0 ? cast(HALL1, px, py) : ha.hit[at]
    if (!h) return 0
    const zw = h.z + s
    let alb: number
    if (h.s === FLOOR) {
      const row = Math.floor(zw / .7), col = h.x / .55 + (row % 2) * .5
      if (seam(zw, .7, .05, h.fz) || seam(col, 1, .08, h.fp / .55)) return .03
      alb = .5 + .25 * hash01(Math.floor(col) * 7 + 3, row)
    } else if (h.s === CEIL) {
      if (!seam(zw, 1.6, .3, h.fz)) return .025
      alb = .7
    } else {
      const course = Math.floor((h.y + 1.15) / .43), along = zw / .9 + (course % 2) * .5
      if (seam(h.y + 1.15, .43, .05, h.fp) || seam(along, 1, .06, h.fz / .9)) return .03
      alb = .55 + .35 * hash01(course * 31 + Math.floor(along), h.s)
    }
    lights ??= torches(s, t)
    let light = .06
    for (let k = 0; k < lights.length; k++) light += lamp(h, lights[k].p, 1.7, lights[k].i)
    return Math.min(.95, alb * light * (at < 0 ? fog(h.z, HALL1.far, 1.2) : ha.fog[at])) * (py < 13 ? .35 : 1)
  }
  Object.defineProperty(f, 'cells', { get: () => { if (hall1BufT !== t) fillHall1(t); return HALL1_CELLS } })
  return f
}
const flames = (t: number) => torches(t * .8, t).flatMap(({ p }): V3[] => {
  // the flame sits on the wall; its light (above) hangs a little in front of it
  if (p[2] < .35 || p[2] > 7) return []
  const [x, y] = project(HALL1, [Math.sign(p[0]) * 1.06, p[1], p[2]]), f = fog(p[2], 9, .6)
  return x < 1 || x > 142 || y < 14 ? [] : [[Math.round(x), Math.round(y), f], [Math.round(x), Math.round(y + 2.5 / p[2] + 1.5), .5 * f]]
})
export const lvCorridor: WidgetPreset = {
  id: 'lv-corridor', name: 'Level 01', ...scene, animated: true,
  credit: HENRY_LEVEL,
  prepare: () => {
    const steps: (() => boolean)[] = []
    if (!hall1At) steps.push(() => (getHall1At(), false))
    if (!hall1Grid) steps.push(() => (getHall1Grid(), false))
    return warmChain(steps)
  },
  layers: ({ t }) => {
    const blink = t % 5 > 3.1 && t % 5 < 3.3
    return [
      layer(hall1(t), 'value'),
      layer(valued(flames(t), 2.2), 'value'),
      ...(blink ? [] : [layer(T.dots([[69, 67], [75, 67]], 2.4), 'active')]),
      title('LEVEL 01'), score('01250'),
    ]
  },
}
