/**
 * SCOPE · CLOUD CHAMBER (#915): the attract loop's tracks and the particles a source gives off.
 *
 * The loop is `LOOP` s of a fixed schedule: alphas from the needle source at the lower left every 2 s or so, slow
 * electrons (Compton and beta electrons, 40 to 120 keV) that curl in the field, and three cosmic-ray muons that cross the
 * whole window. A track's droplets depend only on its place in the schedule and the field it formed in, so the loop is a
 * pure function of t and repeats exactly; tracks from the loop's end still show at its start.
 */
import { LIFE, droplets, trace, type Kind } from './scope-chamber-physics'
import { LOOP, WIN, type TrackDraw } from './scope-chamber-scene'

const DEG = Math.PI / 180
/** The loop's field (tesla, + = toward the viewer) and the field's range under the visitor's hand. */
export const B_LOOP = .06, B_MAX = .15
/** The needle source's bead (cells): its pin runs down to the lower left. */
export const NEEDLE: [number, number] = [17, 119]
/** One particle: when it crosses (loop s), its kind, kinetic energy (MeV), start (cells) and heading (degrees). */
export interface Spec { t0: number; kind: Kind; T: number; x: number; y: number; th: number }
const alpha = (t0: number, th: number, T: number): Spec => ({ t0, kind: 'alpha', T, x: NEEDLE[0] + 3.2 * Math.cos(th * DEG), y: NEEDLE[1] + 3.2 * Math.sin(th * DEG), th })
const e = (t0: number, x: number, y: number, th: number, T: number): Spec => ({ t0, kind: 'electron', T, x, y, th })
const mu = (t0: number, x: number, y: number, th: number): Spec => ({ t0, kind: 'muon', T: 2000, x, y, th })
/** The schedule, in time order. The alpha at 23.5 s is red in the golden frame at 0, and white beside the 22.8 s one at 1.3. */
export const SCHEDULE: readonly Spec[] = [
  mu(1.9, -6, 34, 17), alpha(2.3, -66, 4.6), e(3.5, 70, 84, 25, .095), alpha(4.9, -18, 5.4), alpha(6.2, -52, 4.3),
  e(7.4, 112, 104, -140, .075), alpha(8.4, -4, 4.9), mu(9.7, 104, 2, 116), alpha(11, -30, 5.3), e(12.4, 50, 80, -40, .11), alpha(13.4, -74, 4.8),
  alpha(14.6, -12, 5), e(15.6, 100, 34, 150, .065), alpha(16.7, -46, 5.2), mu(17.6, 150, 96, 192), alpha(19, -60, 4.5), e(20.3, 100, 88, -72, .085),
  alpha(21.3, -24, 5.3), alpha(22.8, -42, 4.7), alpha(23.5, -6, 5.1),
]
/** The reduced-motion still: an electron's curl just formed (red), an alpha stub and a muon fading across. */
export const STILL_T = 4.2

/** The window the tracks may cross, a little past its edge. */
const BOX: [number, number, number, number] = [WIN.x0 - 10, WIN.y0 - 10, WIN.x1 + 10, WIN.y1 + 10]
/** The droplets of particle `spec` in field B, seeded by `seed`. Muons start outside the box: they are traced from it. */
export function traceSpec(spec: Spec, B: number, seed: number): Float32Array {
  const steps = trace(spec.kind, spec.T, spec.x, spec.y, spec.th * DEG, B, { seed, box: spec.kind === 'muon' ? [-12, -12, 156, 156] : BOX })
  return droplets(spec.kind, steps, seed)
}

/** Loop tracks by schedule place and field; a field the visitor set adds its own entries, oldest dropped first. */
const cache = new Map<string, Float32Array>()
export function loopDrops(i: number, B: number): Float32Array {
  const key = `${i}:${B}`
  let d = cache.get(key)
  if (!d) {
    d = traceSpec(SCHEDULE[i], B, 100 + i)
    cache.set(key, d)
    if (cache.size > 72) for (const k of cache.keys()) { if (!k.endsWith(`:${B_LOOP}`)) { cache.delete(k); break } }
  }
  return d
}
/** The warm-up: the loop's tracks in its own field, one a call (true while some remain). */
let warmed = 0
export function loopStep(): boolean { if (warmed >= SCHEDULE.length) return false; loopDrops(warmed++, B_LOOP); return warmed < SCHEDULE.length }
export const loopBuilt = () => warmed >= SCHEDULE.length

/** Each schedule place's age at board time t (s since its latest crossing), with the place. */
export function loopAges(t: number): { i: number; age: number }[] {
  const lt = ((t % LOOP) + LOOP) % LOOP, out: { i: number; age: number }[] = []
  for (let i = 0; i < SCHEDULE.length; i++) { const age = (((lt - SCHEDULE[i].t0) % LOOP) + LOOP) % LOOP; if (age <= LIFE) out.push({ i, age }) }
  return out
}
/** The loop's tracks at board time t, in field B. */
export const loopTracks = (t: number, B = B_LOOP): (TrackDraw & { i: number })[] => loopAges(t).map(({ i, age }) => ({ i, age, kind: SCHEDULE[i].kind, drops: loopDrops(i, B) }))

/** A source's particles: alphas every 0.8 s or so in any direction, and a beta electron every 2.6 s. */
export function emission(x: number, y: number, n: number, seed: number): Spec {
  const h = (k: number) => ((Math.sin((n + 1) * 12.9898 + seed * 78.233 + k * 37.719) * 43758.5453) % 1 + 1) % 1
  const th = h(1) * 360
  if (n % 3 === 2) return { t0: 0, kind: 'electron', T: .04 + .08 * h(2), x: x + 3 * Math.cos(th * DEG), y: y + 3 * Math.sin(th * DEG), th }
  return { t0: 0, kind: 'alpha', T: 4.2 + 1.3 * h(2), x: x + 3.2 * Math.cos(th * DEG), y: y + 3.2 * Math.sin(th * DEG), th }
}
/** Seconds between a source's particles. */
export const EMIT = .85
