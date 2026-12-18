/**
 * The koi paths of the suminagashi scene (src/engine/life/marble.ts): closed curves with integer harmonics, swum in
 * bursts and glides, so a fish's head is a pure function of t with the loop's period.
 */
import { dcos, dsin, TAU } from '../noise/dmath'
import type { Marble } from './marble'

/** Harmonics of a koi's closed path: x = cx + Σ ax_h cos(hθ + φx_h), y = cy + Σ ay_h sin(hθ + φy_h), θ = dir·2π·τ/P. */
export interface KoiPath { ax: number[]; ay: number[]; px: number[]; py: number[]; dir: number; surge: number; nb: number }
/** Surges per loop (burst and glide: the clock τ runs 1 ± SURGE_W fast). */
const SURGES = 6
export const SURGE_W = .45
/** Mean swim speed, cells per second of τ (set by the harmonics; kept for the beat count). */
export const U_MEAN = 11

/** Head position and swim speed factor of koi k at t (out: [x, y, speed factor]). Pure in t, period P. */
export function koiPathAt(m: Marble, k: number, t: number, out: Float64Array): void {
  const P = m.spec.period, path = m.paths[k], w = TAU * SURGES / P
  const tau = t + (SURGE_W / w) * dsin(w * t + path.surge)
  const th = path.dir * TAU * tau / P
  let x = 72, y = 77
  for (let h = 0; h < 3; h++) { x += path.ax[h] * dcos((h + 1) * th + path.px[h]); y += path.ay[h] * dsin((h + 1) * th + path.py[h]) }
  out[0] = x; out[1] = y; out[2] = 1 + SURGE_W * dcos(w * t + path.surge)
}
/** τ (the koi's own clock) at t: the swim phase runs on it. */
export const tauOf = (m: Marble, k: number, t: number) => { const w = TAU * SURGES / m.spec.period; return t + (SURGE_W / w) * dsin(w * t + m.paths[k].surge) }
