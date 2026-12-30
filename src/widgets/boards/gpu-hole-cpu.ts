/**
 * The Black hole's two programs (`./gpu-hole-scene.ts`) written out in JS for the CPU: the same expressions in the same
 * order with the IR's own builtins (`irMath`, the lens table), so a dot comes out as the compiled IR gives it
 * (`scripts/verify/gpu-hole.ts` checks it). The IR evaluates every `let` for every dot; this skips what a dot does not
 * use (the texture where no disc is hit, the sky where one is), and works out the ink and the red in one pass.
 * The GPU runs the IR itself. The CPU is handed `oct` 1: the second octave is already as fine as a card dot.
 */
import { bendU, lensU } from '../../engine/astro/blackhole'
import { irMath } from '../../engine/ir/runtime'
import { fbm2 } from '../../engine/noise/gradient'
import { centres } from '../../engine/sampler/cells'
import type { Field, FieldCells } from '../../engine/types'
import { CY, DIST, FLOOR, FLOW, RED_R, RO, SPAN, SPAN_Y, SPEED } from './gpu-hole-scene'
import { ROWS, SUB_ROWS } from './gpu-window'

// the IR's own builtins (the noise pack's fbm is fbm2)
const { hash, smoothstep, mix } = irMath
const PI = Math.PI, COLS = 144, SF = SPEED * FLOW, GEO = 13

/** One clump's light at disc point (r, ph) with Kepler rate om; g < 0: none. */
function clump(g: number, kr: number, kp: number, r: number, ph: number, om: number): number {
  if (!(g >= 0)) return 0
  const a = (r - kr) * 2.2, q = (2 * r * Math.sin(.5 * (ph - kp - (om - Math.sqrt(.5 / (kr * kr * kr))) * SPEED * g))) / (.7 + 1.2 * g)
  return 1 * Math.exp(0 - a * a) * Math.exp(0 - q * q) * (1.6 + g * .25)
}

/** Half a card cell, in rs: the CPU's box filter on the far image. */
const HALF = SPAN / 143 / 2
/**
 * Both programs at (u, v): the ink and the red. `D` holds the programs' data. With `aa` (the card), the far image is
 * box-filtered across the cell near the shadow: there it is the ring of light that went round the hole, much thinner
 * than a card cell, and point samples catch it in scattered dots. Without `aa` this is the IR, value for value.
 */
export function holeAt(u: number, v: number, t: number, D: Record<string, number>, out: [number, number], aa = false): [number, number] {
  return holeIn(u, v, frameOf(t, D), out, aa)
}
/** What a frame's dots share. */
interface Frame { D: Record<string, number>; ci: number; si: number; f1: number; f2: number; mixW: number; ct: number; st: number }
export function frameOf(t: number, D: Record<string, number>): Frame {
  const tf = t / FLOW + .5, f1 = t / FLOW - Math.floor(t / FLOW)
  return { D, ci: Math.cos(D.incl), si: Math.sin(D.incl), f1, f2: tf - Math.floor(tf), mixW: Math.abs(2 * f1 - 1), ct: Math.cos(D.turn), st: Math.sin(D.turn) }
}
/** The far image is skipped where the near one passes no more than this of it (the programs' `CLEAR`). */
const CLEAR = .02
/** The fold's code for a near crossing that lights nothing in its program, with transmittance exp(-k·prof). */
const dark = (k: number, prof: number) => -2 - Math.exp(0 - k * prof)
/** A fold value after the near crossing (see `SEE` in the scene): its light, and the share of the far light it passes. */
const nearOf = (acc: number) => (acc >= 0 ? acc : 0)
const trOf = (acc: number) => (acc >= 0 ? 1 - acc : acc < -1.5 ? -2 - acc : 1)
/**
 * A cell's part that depends on the view's tilt alone, into `g` from `o`. Two crossings, near at `o` and far at `o + 6`:
 * kind 0 none, 1 gas (then r, azimuth less the turn, Kepler rate, brightness, coverage), 2 the red edge (then the ink's
 * fold code for it, -, -, brightness, its red). Kind 3 at `o`: both miss and the ray escapes (then the sky direction x,
 * z and latitude). `o + 12`: the red, all tilt-only. The turn only adds to the azimuth or turns the sky, and time only
 * moves the texture, so the CPU keeps this per cell while the tilt holds (`holeFields`).
 */
function geoOf(u: number, v: number, ci: number, si: number, aa: boolean, g: Float64Array, o: number): void {
  const x = (u - .5) * SPAN, y = (CY - v) * SPAN_Y
  const l = Math.sqrt(x * x + y * y), b = l < .0001 ? .0001 : l, ca = x / b, sa = y / b
  const p0 = Math.atan2(ci, 0 - sa * si)
  g[o] = 0; g[o + 6] = 0
  for (let k = 0; k < 2; k++) {
    const q = o + 6 * k, p = p0 + k * PI
    let w = lensU(b, p), r = 1 / (w < .0001 ? .0001 : w), cover = 1
    if (aa && k === 1 && b < 4.5) {
      // the radii the cell's width spans along b; where that runs past the disc's width, light the share it covers
      const ra = 1 / Math.max(lensU(b - HALF, p), .0001), rb = 1 / Math.max(lensU(b + HALF, p), .0001)
      const lo = Math.min(r, ra, rb), hi = Math.max(r, ra, rb)
      if (hi - lo > 1) {
        const a = Math.max(lo, 3.001), c = Math.min(hi, RO - .001)
        if (c <= a) continue
        cover = Math.min(1, 2.5 * (c - a) / (hi - lo)); r = (a + c) / 2; w = 1 / r
      }
    }
    if (!(r > 3 && r < RO)) continue
    const sp = Math.sin(p), ph0 = Math.atan2(ci * sp * sa - si * Math.cos(p), sp * ca)
    const om = Math.sqrt(.5 * w * w * w), m = 1 - 1.5 * w
    const gg = Math.sqrt(m < 0 ? 0 : m) / (1 + om * x * si), qq = (r - 3) / 6.5
    const prof = Math.pow(Math.abs(3 / r), 1.5) * Math.exp(0 - qq * qq) * smoothstep(3, 3.2, r) * gg * gg * gg
    if (r >= RED_R) { g[q] = 1; g[q + 1] = r; g[q + 2] = ph0; g[q + 3] = om; g[q + 4] = prof; g[q + 5] = cover }
    else { g[q] = 2; g[q + 1] = dark(3, prof); g[q + 4] = prof; g[q + 5] = (1 - Math.exp(0 - 3 * prof)) * cover }
  }
  // the red: the near crossing's, or the far one's through thin near gas (the edge program's fold)
  const kN = g[o], kF = g[o + 6], mine = kF === 2 ? g[o + 11] : 0
  let e: number
  if (kN === 0) e = kF === 0 ? -1 : mine
  else {
    const red = kN === 2 ? g[o + 5] : 0, acc = red > 0 ? red : dark(5.504, g[o + 4]), tr = trOf(acc)
    e = nearOf(acc) + (tr > CLEAR ? tr * mine : 0)
  }
  g[o + 12] = e > FLOOR ? e : 0
  if (kN || kF) return
  const dfl = bendU(b)
  if (!(dfl > 0)) return
  const beta = b / DIST - dfl, sb = Math.sin(beta), sx = sb * ca, sy0 = sb * sa, sz0 = 0 - Math.cos(beta)
  g[o] = 3; g[o + 1] = sx; g[o + 2] = sy0 * ci + sz0 * si; g[o + 3] = (sy0 * si - sz0 * ci) * 14
}
/** A gas crossing's light at `q` for a frame: its texture and clumps, as the ink program's `mine`. */
function gasOf(g: Float64Array, q: number, F: Frame): number {
  const { D, f1, f2 } = F
  const r = g[q + 1], ph = g[q + 2] + D.turn, om = g[q + 3], prof = g[q + 4]
  const s = 10 * Math.sqrt(r), a1 = ph - om * SF * f1, a2 = ph - om * SF * f2
  const t1 = fbm2(s + 2.6 * Math.cos(a1), 2.6 * Math.sin(a1), D.oct, 7), t2 = fbm2(s + 2.6 * Math.cos(a2) + 9.3, 2.6 * Math.sin(a2), D.oct, 7)
  const tex = mix(t1, t2, F.mixW)
  const gas = prof * (.22 + 1.5 * smoothstep(-.5, .6, tex)) + prof * (clump(D.k1g, D.k1r, D.k1p, r, ph, om) + clump(D.k2g, D.k2r, D.k2p, r, ph, om))
  return (1 - Math.exp(0 - 3.2 * gas)) * g[q + 5]
}
/** A cell's ink and red for a frame, from its tilt-only part: the near light, plus the far light it lets through. */
function shade(g: Float64Array, o: number, F: Frame, out: [number, number]): [number, number] {
  const kN = g[o], kF = g[o + 6]
  let ink = 0
  if (kN === 3) {
    const sx = g[o + 1], sz = g[o + 2], lat = g[o + 3], ct = F.ct, st = F.st
    const lon = Math.atan2(sx * ct - sz * st, 0 - sx * st - sz * ct) * 14
    const cx = Math.floor(lon), cy = Math.floor(lat)
    if (hash(cx, cy) > .66) {
      const dx = lon - cx - .2 - .6 * hash(cy, cx + 17), dy = lat - cy - .2 - .6 * hash(cx - 5, cy)
      ink = Math.exp(0 - (dx * dx + dy * dy) / .0045) * (.25 + .5 * hash(cx + 3, cy + 9))
    }
  } else if (kN === 0) ink = kF === 1 ? gasOf(g, o + 6, F) : 0
  else {
    const m = kN === 1 ? gasOf(g, o, F) : 0, acc = m > 0 ? m : kN === 1 ? dark(3, g[o + 4]) : g[o + 1], tr = trOf(acc)
    ink = nearOf(acc) + (kF === 1 && tr > CLEAR ? tr * gasOf(g, o + 6, F) : 0)
  }
  out[0] = ink > FLOOR ? ink : 0; out[1] = g[o + 12]
  return out
}
const one = new Float64Array(GEO)
function holeIn(u: number, v: number, F: Frame, out: [number, number], aa: boolean): [number, number] {
  geoOf(u, v, F.ci, F.si, aa, one, 0)
  return shade(one, 0, F, out)
}

const inWindow = (v: number) => v * (SUB_ROWS - 1) <= ROWS - .5
const CELLS = COLS * SUB_ROWS
/** The tilt-only part of every lattice cell, for the tilt `geoIncl` (NaN: none yet); `geoAt` holds each cell's u, v. */
const geo = new Float64Array(CELLS * GEO), geoAt = new Float64Array(CELLS * 2).fill(NaN)
let geoIncl = NaN, built = 0
/** Cells whose tilt-only part has been worked out so far (the checks count them). */
export const geoCount = () => built
/** The red edge on the lattice for the tilt `edgeIncl` (it moves with the tilt alone); a new array per tilt. */
let edgeCells: Float64Array | null = null, edgeIncl = NaN
/**
 * The ink and red fields for one frame's (t, data). A lattice cell's tilt-only part is kept while the tilt holds (the
 * drift only turns the view), so a frame shades only the texture and the sky; the red edge is all tilt-only. Both
 * fields hand the sampler their lattice as `cells` (the values the field gives there), filled on first read: no call
 * per cell, and nothing at all on the GPU path. A point off the lattice is worked out whole.
 */
export function holeFields(t: number, D: Record<string, number>): { ink: Field; edge: Field } {
  const F = frameOf(t, D), pair: [number, number] = [0, 0]
  if (D.incl !== geoIncl) { geoIncl = D.incl; geoAt.fill(NaN) }
  /** The cell's offset into `geo`, its tilt-only part worked out if it wasn't; -1 off the lattice. */
  const at = (u: number, v: number) => {
    const i = Math.round(v * (SUB_ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
    if (!(i >= 0 && i < CELLS)) return -1
    if (geoAt[2 * i] !== u || geoAt[2 * i + 1] !== v) {
      if (geoAt[2 * i] === geoAt[2 * i]) return -1 // a point off the lattice, in a cell the lattice point holds
      geoOf(u, v, F.ci, F.si, true, geo, i * GEO); geoAt[2 * i] = u; geoAt[2 * i + 1] = v; built++
    }
    return i * GEO
  }
  const edgeOf = (o: number) => geo[o + 12]
  const ink: Field = (u, v) => {
    if (!inWindow(v)) return 0
    const o = at(u, v)
    return o < 0 ? holeIn(u, v, F, pair, true)[0] : shade(geo, o, F, pair)[0]
  }
  const edge: Field = (u, v) => {
    if (!inWindow(v)) return 0
    const o = at(u, v)
    return o < 0 ? holeIn(u, v, F, pair, true)[1] : edgeOf(o)
  }
  // the lattice (`centres`, the sampler's own cell centres) in one pass; rows below the window stay 0
  let inkCells: Float64Array | null = null
  const fill = () => {
    const us = centres(COLS), vs = centres(SUB_ROWS), red = D.incl === edgeIncl && edgeCells ? null : new Float64Array(CELLS)
    inkCells = new Float64Array(CELLS)
    for (let r = 0; r < SUB_ROWS && inWindow(vs[r]); r++) for (let c = 0; c < COLS; c++) {
      const o = at(us[c], vs[r]), k = r * COLS + c
      if (o < 0) { holeIn(us[c], vs[r], F, pair, true); inkCells[k] = pair[0]; if (red) red[k] = pair[1]; continue }
      inkCells[k] = shade(geo, o, F, pair)[0]
      if (red) red[k] = edgeOf(o)
    }
    if (red) { edgeCells = red; edgeIncl = D.incl }
  }
  const cellsOf = (data: () => Float64Array): FieldCells => ({ cols: COLS, rows: SUB_ROWS, data: data() })
  Object.defineProperty(ink, 'cells', { get: () => { if (!inkCells) fill(); return cellsOf(() => inkCells!) } })
  Object.defineProperty(edge, 'cells', { get: () => { if (D.incl !== edgeIncl || !edgeCells) fill(); return cellsOf(() => edgeCells!) } })
  return { ink, edge }
}
