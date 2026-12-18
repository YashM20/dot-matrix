/**
 * The visitor's ink in the suminagashi scene (src/engine/life/marble.ts): the state layout of the small physics world
 * (drops, the finger's stroke ring, the press tracker) and its step. Its pristine state is all zeros.
 */
import type { StepInput } from '../physics/world'
import { pressAt, pressStep, PRESS_TAP } from './loop'

/** Visitor drops: [x, y, r, core, R, age]; R > 0 = in use. */
export const M_DROPS = 6, DROP_F = 6
/** The finger's stroke: [x, y, age, w] ring buffer. */
export const M_STROKE = 32, STROKE_F = 4
export const D0 = 0, S0 = D0 + M_DROPS * DROP_F, H0 = S0 + M_STROKE * STROKE_F, P0 = H0 + 4
export const MARBLE_SIZE = P0 + 4
/** Seconds a stroke point lasts. */
export const STROKE_LIFE = 8
/** A visitor drop's ink radius; its water core opens to CORE × that. */
const DROP_R = 6.5, CORE = .62
export const MARBLE_DT = 1 / 30

/** One step of the visitor's ink: a tap (or a kick) lays a drop that blooms over ~.4 s; a drag lays a stroke. */
export function marbleStep(s: Float32Array, input: StepInput): void {
  const dt = MARBLE_DT
  for (let d = 0; d < M_DROPS; d++) {
    const o = D0 + d * DROP_F
    if (s[o + 4] <= 0) continue
    s[o + 5] += dt
    s[o + 2] += (s[o + 4] - s[o + 2]) * .2
    if (s[o + 5] > .25) s[o + 3] += (s[o + 4] * CORE - s[o + 3]) * .2
  }
  for (let q = 0; q < M_STROKE; q++) {
    const o = S0 + q * STROKE_F
    if (s[o + 3] <= 0) continue
    s[o + 2] += dt
    if (s[o + 2] > STROKE_LIFE) s[o + 3] = 0
  }
  const p = input.pointers[0]
  const ev = pressStep(s, P0, p, dt)
  const put = (x: number, y: number, w: number) => {
    const o = S0 + s[H0] * STROKE_F
    s[o] = x; s[o + 1] = y; s[o + 2] = 0; s[o + 3] = w
    s[H0] = (s[H0] + 1) % M_STROKE; s[H0 + 2] = x; s[H0 + 3] = y
  }
  // a press drops an anchor (weight ~0: no stroke from the last one); each 1.5 cells of drag adds a stroke point
  if (p?.pressed) { s[H0 + 1] = 0; put(p.x, p.y, .001) }
  else if (p?.down) {
    const dx = p.x - s[H0 + 2], dy = p.y - s[H0 + 3], l = Math.sqrt(dx * dx + dy * dy)
    if (l >= 1.5) { s[H0 + 1] += l; put(p.x, p.y, 1) }
  }
  if ((ev === PRESS_TAP && s[H0 + 1] < 4) || input.kick) {
    const [x, y] = input.kick && ev !== PRESS_TAP ? [72, 77] : pressAt(s, P0)
    // the oldest slot (or a free one)
    let best = 0, age = -1
    for (let d = 0; d < M_DROPS; d++) { const o = D0 + d * DROP_F, a = s[o + 4] > 0 ? s[o + 5] : 1e9; if (a > age) { age = a; best = d } }
    const o = D0 + best * DROP_F
    s[o] = x; s[o + 1] = y; s[o + 2] = .5; s[o + 3] = 0; s[o + 4] = DROP_R; s[o + 5] = 0
  }
}

/** Visitor drops in use in state `s`: [x, y, r, core, age][] (tests and the probe). */
export function marbleDrops(s: Float32Array): [number, number, number, number, number][] {
  const out: [number, number, number, number, number][] = []
  for (let d = 0; d < M_DROPS; d++) { const o = D0 + d * DROP_F; if (s[o + 4] > 0 && s[o + 2] > .05) out.push([s[o], s[o + 1], s[o + 2], s[o + 3], s[o + 5]]) }
  return out
}
/** Live stroke points (weight > 0). */
export const marbleStrokes = (s: Float32Array) => { let n = 0; for (let q = 0; q < M_STROKE; q++) if (s[S0 + q * STROKE_F + 3] > 0) n++; return n }
