/**
 * CREST terrain: endless hills as a pure function of x (metres) and a seed. Four sine octaves with seeded
 * phases, a flat run-up at the start, and hills that grow with distance. `ground` returns the height and the
 * slope together (analytic derivative), so contacts never difference the curve.
 */
import { rngFrom } from '../rng'

/** Wavelength (m) and amplitude (m) of each octave at full difficulty. */
const OCTAVES: readonly [number, number][] = [[74, 5.2], [33, 2.3], [14, .8], [6.5, .2]]
/** The flat start (m), the run (m) over which hills ease in after it, and the distance (m) to full size. */
export const FLAT = 12
const EASE = 20
const RAMP = 900
const MIN = .5

export interface Terrain {
  seed: number
  /** Per octave: angular frequency (rad/m), amplitude (m), phase. */
  waves: [number, number, number][]
}
export function terrain(seed: number): Terrain {
  const r = rngFrom(seed)
  return { seed, waves: OCTAVES.map(([len, amp]) => [(2 * Math.PI) / (len * (.85 + .3 * r())), amp, r() * 2 * Math.PI]) }
}

/** How big the hills are at x: 0 on the flat start, easing in over EASE, then MIN → 1 over RAMP metres. */
function size(x: number): [number, number] {
  if (x <= FLAT) return [0, 0]
  const e = x < FLAT + EASE ? (x - FLAT) / EASE : 1, de = x < FLAT + EASE ? 1 / EASE : 0
  const s = e * e * (3 - 2 * e), ds = 6 * e * (1 - e) * de
  const g = MIN + (1 - MIN) * Math.min(1, x / RAMP), dg = x < RAMP ? (1 - MIN) / RAMP : 0
  return [s * g, ds * g + s * dg]
}

/** Height (m, y up) and slope dy/dx at x. Each octave is offset so it starts at 0 (no step at the flat start). */
export function ground(T: Terrain, x: number, out: [number, number] = [0, 0]): [number, number] {
  let y = 0, dy = 0
  for (const [k, a, p] of T.waves) { y += a * (Math.sin(k * x + p) - Math.sin(p)); dy += a * k * Math.cos(k * x + p) }
  const [s, ds] = size(x)
  out[0] = y * s; out[1] = dy * s + y * ds
  return out
}
export const heightAt = (T: Terrain, x: number) => ground(T, x)[0]
