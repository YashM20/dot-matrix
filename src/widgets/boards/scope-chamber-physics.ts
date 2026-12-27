/**
 * SCOPE · CLOUD CHAMBER (#915): the physics of a track. Plain numbers, no drawing (the scene is `./scope-chamber-scene.ts`).
 *
 * The card shows a 100 mm square of chamber, 144 cells across, in air at room pressure, with a magnetic field B (tesla)
 * along the line of sight (B > 0 points at the viewer). A charged particle moves on a circle of radius
 * r = p / (0.3 |q| B) (r in metres, p in GeV/c, q in units of e): in card units the curvature is
 * κ = 0.3 q B · CELL_MM / p per cell (p in MeV/c), positive turning clockwise on screen. As it ionizes the air it loses
 * energy at a Bethe-like rate S / β² (MeV per cell, S per kind, scaled by q²), so p falls and κ grows: a slow electron
 * curls tighter and tighter. Flip B (or the charge) and κ changes sign: the curl turns the other way.
 *
 * The stopping constants are read off air: an alpha's range follows Geiger's rule (R = 0.318 T^1.5 cm, 3.6 cm at
 * 5 MeV), an electron's loss matches air's collision stopping power near 50 keV (about 7 keV/cm), a muon's is the
 * minimum-ionizing 2.2 keV/cm. Electrons also scatter off the air's nuclei (Highland's formula, damped to a quarter so a
 * curl stays readable); the checks trace with no scatter. Droplets condense where the ions are, so their count along a
 * track follows the loss: an alpha's stub is dense, a fast electron's beads are sparse and close up as it slows.
 */
import { hash01 } from '../../engine/math'

/** Millimetres of chamber per card cell. */
export const CELL_MM = 100 / 144
export type Kind = 'alpha' | 'electron' | 'muon'
/** Rest mass (MeV/c²). */
export const MASS: Record<Kind, number> = { alpha: 3727.38, electron: .511, muon: 105.66 }
/** Charge (units of e) the card's particles carry. */
export const CHARGE: Record<Kind, number> = { alpha: 2, electron: -1, muon: -1 }
/** Stopping constant S (MeV per cell at β = 1 for q = 1): loss = S q² / β². Calibrated to air (see the header). */
export const STOP: Record<Kind, number> = { alpha: 3.27e-5, electron: 8.5e-5, muon: 1.5e-4 }
/** Air's radiation length (cells): multiple scattering. */
const X0 = 304e3 / CELL_MM
/** Where a track ends: below this kinetic energy (MeV) the droplets of its last ions are a blob, not a path. */
const T_END: Record<Kind, number> = { alpha: .1, electron: .004, muon: 1 }

/** Momentum (MeV/c) of a particle of mass m with kinetic energy T (MeV). */
export const momentum = (T: number, m: number) => Math.sqrt(T * T + 2 * T * m)
/** β² of a particle of mass m with kinetic energy T. */
export const beta2 = (T: number, m: number) => { const p2 = T * T + 2 * T * m, e = T + m; return p2 / (e * e) }
/** Signed curvature (radians per cell, + = clockwise on screen) of charge q, momentum p (MeV/c), in field B (T). */
export const curvature = (q: number, p: number, B: number) => (.3 * q * B * CELL_MM) / p
/** Radius (cells) of that circle: Infinity with no field. */
export const radius = (q: number, p: number, B: number) => (q === 0 || B === 0 ? Infinity : Math.abs(1 / curvature(q, p, B)))
/** Energy loss (MeV per cell) of a particle of this kind at kinetic energy T. */
export const loss = (kind: Kind, T: number) => (STOP[kind] * CHARGE[kind] ** 2) / beta2(T, MASS[kind])

/** One point of a traced track: where it is, its heading, momentum and loss there. */
export interface Step { x: number; y: number; th: number; p: number; loss: number; s: number }
export interface TraceOpts {
  /** Multiple scattering as a share of Highland's angle (default: a quarter for electrons, none for the others). */
  scatter?: number
  /** Seed of the scattering's random angles. */
  seed?: number
  /** The charge (default the kind's): a positron is an electron with q = +1. */
  q?: number
  /** Box the track may cross (cells: x0, y0, x1, y1); it ends on leaving it. */
  box?: [number, number, number, number]
  /** Longest path (cells). */
  maxLen?: number
  /** Spacing of the recorded points (cells). */
  every?: number
}
/** A standard normal from two hashes (Box-Muller). */
const gauss = (a: number, b: number) => Math.sqrt(-2 * Math.log(Math.max(1e-9, a))) * Math.cos(2 * Math.PI * b)

/**
 * Trace one particle from (x, y) on heading th (radians, screen: 0 = right, + = clockwise) with kinetic energy T (MeV)
 * in field B. Steps shorten as the particle slows, so the spiral's tight end is traced as finely as its wide start.
 */
export function trace(kind: Kind, T: number, x: number, y: number, th: number, B: number, o: TraceOpts = {}): Step[] {
  const m = MASS[kind], q = o.q ?? CHARGE[kind], box = o.box ?? [-8, -8, 152, 152], maxLen = o.maxLen ?? 600, every = o.every ?? .5
  const scatter = o.scatter ?? (kind === 'electron' ? .25 : 0), seed = o.seed ?? 1
  const out: Step[] = []
  let s = 0, next = 0, n = 0
  while (T > T_END[kind] && s < maxLen && n < 20000) {
    const p = momentum(T, m), L = loss(kind, T)
    if (s >= next) { out.push({ x, y, th, p, loss: L, s }); next += every }
    // a step short enough that p changes by under 2 % and the heading by under 0.1 rad
    const ds = Math.min(.25, (.02 * T) / L, .1 / Math.max(1e-9, Math.abs(curvature(q, p, B))))
    let dth = curvature(q, p, B) * ds
    if (scatter > 0) {
      const b2 = beta2(T, m), th0 = (13.6 / (Math.sqrt(b2) * p)) * Math.sqrt(ds / X0) * scatter
      dth += th0 * gauss(hash01(n, seed, 0x5ca7) || 1e-9, hash01(n, seed, 0x7e11))
    }
    // the midpoint heading keeps the circle true at any step
    const mid = th + dth / 2
    x += Math.cos(mid) * ds; y += Math.sin(mid) * ds; th += dth
    T -= L * ds; s += ds; n++
    if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) break
  }
  if (T > 0 && out.length) out.push({ x, y, th, p: momentum(Math.max(T, 0), m), loss: loss(kind, Math.max(T, T_END[kind])), s })
  return out
}

// ── droplets ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Floats per droplet: base x, y; diffusion direction gx, gy; condense time c0 (s); break-up time (s); hash; value. */
export const STRIDE = 8
/** Loss per droplet (MeV): how many droplets an ion trail of a kind gives. Smaller = denser. */
const PER_DROP: Record<Kind, number> = { alpha: .016, electron: .00045, muon: .00008 }
/** Spread across the track at birth (cells): an alpha's delta rays widen its stub. */
const WIDTH: Record<Kind, number> = { alpha: .95, electron: .32, muon: .28 }
/** Peak value of a fresh droplet. */
const BRIGHT: Record<Kind, number> = { alpha: 1, electron: .88, muon: .82 }
/** Smooth 1D noise over a track's length (0..1): its pieces break up together. */
function seg(s: number, seed: number) {
  const i = Math.floor(s), f = s - i, u = f * f * (3 - 2 * f)
  return hash01(i, seed, 0x5e6) * (1 - u) + hash01(i + 1, seed, 0x5e6) * u
}
/**
 * The droplets of a traced track. Their count per cell follows the loss; an electron's come in small clusters (the
 * beads: a collision frees a few ions at once), an alpha's and a muon's one at a time. Each droplet condenses at its
 * own moment in the first 0.3 s and breaks up between 2 and 4.3 s, in pieces a few cells long.
 */
export function droplets(kind: Kind, steps: Step[], seed: number): Float32Array {
  const out: number[] = [], w = WIDTH[kind], per = PER_DROP[kind], beads = kind === 'electron'
  let acc = hash01(seed, 1, 0xd0), k = 0
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1], b = steps[i], ds = b.s - a.s
    acc += ((a.loss + b.loss) / 2) * ds / per / (beads ? 2.2 : 1)
    while (acc >= 1) {
      acc -= .6 + .8 * hash01(k, seed, 0xac)
      const f = hash01(k, seed, 0xf1), x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, nx = -Math.sin(a.th), ny = Math.cos(a.th)
      const n = beads ? 1 + Math.floor(hash01(k, seed, 0xbe) * 3.2) : 1, s = a.s + ds * f
      for (let j = 0; j < n; j++, k++) {
        const off = gauss(hash01(k, seed, 1) || 1e-9, hash01(k, seed, 2)) * w, along = beads ? (hash01(k, seed, 3) - .5) * .9 : 0
        const g = Math.sqrt(-2 * Math.log(Math.max(1e-9, hash01(k, seed, 4)))), ga = 2 * Math.PI * hash01(k, seed, 5)
        const h = hash01(k, seed, 6)
        out.push(x + nx * off + Math.cos(a.th) * along, y + ny * off + Math.sin(a.th) * along, g * Math.cos(ga), g * Math.sin(ga),
          .04 + .24 * hash01(k, seed, 7), 2 + 1.7 * seg(s / 9, seed) + .55 * h, h, BRIGHT[kind] * (.86 + .14 * hash01(k, seed, 8)))
      }
    }
  }
  return Float32Array.from(out)
}
/** How long a track shows (s): its last droplet has broken up by then. */
export const LIFE = 4.4
