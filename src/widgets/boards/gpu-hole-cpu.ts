/**
 * The Black hole's two programs (`./gpu-hole-scene.ts`) written out in JS for the CPU: the same expressions in the same
 * order with the IR's own builtins (`irMath`, the lens table), so a dot comes out as the compiled IR gives it
 * (`scripts/verify/gpu-hole.ts` checks it). The IR evaluates every `let` for every dot; this skips what a dot does not
 * use (the texture where no disc is hit, the sky where one is), and works out the ink and the red in one pass.
 * The GPU runs the IR itself. The CPU is handed `oct` 2: the third octave is finer than the card's own dots.
 */
import { bendU, lensU } from '../../engine/astro/blackhole'
import { irMath } from '../../engine/ir/runtime'
import type { Field } from '../../engine/types'
import { CY, DIST, FLOOR, FLOW, RED_R, RO, SPAN, SPAN_Y, SPEED } from './gpu-hole-scene'
import { ROWS, SUB_ROWS } from './gpu-window'

const { fbm, hash, smoothstep, mix } = irMath as Required<typeof irMath>
const PI = Math.PI, COLS = 144, SF = SPEED * FLOW

/** One clump's light at disc point (r, ph) with Kepler rate om; g < 0: none. */
function clump(g: number, kr: number, kp: number, r: number, ph: number, om: number): number {
  const a = (r - kr) * 2.2, q = (2 * r * Math.sin(.5 * (ph - kp - (om - Math.sqrt(.5 / (kr * kr * kr))) * SPEED * g))) / (.7 + 1.2 * g)
  return (g >= 0 ? 1 : 0) * Math.exp(0 - a * a) * Math.exp(0 - q * q) * (1.6 + g * .25)
}

/** Half a card cell, in rs: the CPU's box filter on the far image. */
const HALF = SPAN / 143 / 2
/**
 * Both programs at (u, v): the ink and the red. `D` holds the programs' data. With `aa` (the card), the far image is
 * box-filtered across the cell near the shadow: there it is the ring of light that went round the hole, much thinner
 * than a card cell, and point samples catch it in scattered dots. Without `aa` this is the IR, value for value.
 */
export function holeAt(u: number, v: number, t: number, D: Record<string, number>, out: [number, number], aa = false): [number, number] {
  const x = (u - .5) * SPAN, y = (CY - v) * SPAN_Y
  const l = Math.sqrt(x * x + y * y), b = l < .0001 ? .0001 : l, ca = x / b, sa = y / b
  const ci = Math.cos(D.incl), si = Math.sin(D.incl), p0 = Math.atan2(ci, 0 - sa * si)
  const f1 = t / FLOW - Math.floor(t / FLOW), tf = t / FLOW + .5, f2 = tf - Math.floor(tf)
  let disc = -1, edge = 0
  // the near image, then the far one only where the near one misses
  for (let k = 0; k < 2 && disc < 0; k++) {
    const p = p0 + k * PI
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
    const sp = Math.sin(p), ph = Math.atan2(ci * sp * sa - si * Math.cos(p), sp * ca) + D.turn
    const om = Math.sqrt(.5 * w * w * w), m = 1 - 1.5 * w
    const g = Math.sqrt(m < 0 ? 0 : m) / (1 + om * x * si), q = (r - 3) / 6.5
    const prof = Math.pow(Math.abs(3 / r), 1.5) * Math.exp(0 - q * q) * smoothstep(3, 3.2, r) * g * g * g
    if (r >= RED_R) {
      const s = 10 * Math.sqrt(r), a1 = ph - om * SF * f1, a2 = ph - om * SF * f2
      const t1 = fbm(s + 2.6 * Math.cos(a1), 2.6 * Math.sin(a1), D.oct, 7), t2 = fbm(s + 2.6 * Math.cos(a2) + 9.3, 2.6 * Math.sin(a2), D.oct, 7)
      const tex = mix(t1, t2, Math.abs(2 * f1 - 1))
      const gas = prof * (.22 + 1.5 * smoothstep(-.5, .6, tex)) + prof * (clump(D.k1g, D.k1r, D.k1p, r, ph, om) + clump(D.k2g, D.k2r, D.k2p, r, ph, om))
      disc = (1 - Math.exp(0 - 3.2 * gas)) * cover; edge = 0
    } else { disc = 0; edge = (1 - Math.exp(0 - 3 * prof)) * cover }
  }
  let ink = disc
  if (disc < 0) {
    ink = 0
    const dfl = bendU(b)
    if (dfl > 0) {
      const beta = b / DIST - dfl, sb = Math.sin(beta), sx = sb * ca, sy0 = sb * sa, sz0 = 0 - Math.cos(beta)
      const sy = sy0 * si - sz0 * ci, sz = sy0 * ci + sz0 * si, ct = Math.cos(D.turn), st = Math.sin(D.turn)
      const lon = Math.atan2(sx * ct - sz * st, 0 - sx * st - sz * ct) * 14, lat = sy * 14
      const cx = Math.floor(lon), cy = Math.floor(lat)
      if (hash(cx, cy) > .66) {
        const dx = lon - cx - .2 - .6 * hash(cy, cx + 17), dy = lat - cy - .2 - .6 * hash(cx - 5, cy)
        ink = Math.exp(0 - (dx * dx + dy * dy) / .0045) * (.25 + .5 * hash(cx + 3, cy + 9))
      }
    }
  }
  out[0] = ink > FLOOR ? ink : 0; out[1] = edge > FLOOR ? edge : 0
  return out
}

const inWindow = (v: number) => v * (SUB_ROWS - 1) <= ROWS - .5
/**
 * The ink and red fields for one frame's (t, data). The ink works out both and keeps the red for its cell, so the red
 * layer, sampled after it on the same lattice, reads it back; anywhere else it works it out.
 */
export function holeFields(t: number, D: Record<string, number>): { ink: Field; edge: Field } {
  const n = COLS * SUB_ROWS, keep = new Float64Array(n), at = new Float64Array(n * 2).fill(NaN), pair: [number, number] = [0, 0]
  const cell = (u: number, v: number) => Math.round(v * (SUB_ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
  const ink: Field = (u, v) => {
    if (!inWindow(v)) return 0
    holeAt(u, v, t, D, pair, true)
    const i = cell(u, v)
    if (i >= 0 && i < n) { keep[i] = pair[1]; at[2 * i] = u; at[2 * i + 1] = v }
    return pair[0]
  }
  const edge: Field = (u, v) => {
    if (!inWindow(v)) return 0
    const i = cell(u, v)
    if (i >= 0 && i < n && at[2 * i] === u && at[2 * i + 1] === v) return keep[i]
    return holeAt(u, v, t, D, pair, true)[1]
  }
  return { ink, edge }
}
