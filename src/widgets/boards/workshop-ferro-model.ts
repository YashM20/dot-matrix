/**
 * The ferrofluid card's physics (`workshop-ferro.ts`): a pool of magnetic liquid over a magnet, as a height field in
 * card cells. Plain numbers in, heights out, no state, so the Node checks read the same field the card draws.
 *
 * The normal-field (Rosensweig) instability, by hand: the magnet's field at the surface falls off with distance like a
 * pole `depth` cells under the dish. Below the critical field `crit` the surface only swells over the magnet (a dome
 * that grows with the square of the field). Above it, spikes rise on a hexagonal lattice of fixed spacing (the
 * capillary wavelength), each as tall as the square root of how far its own field is past `crit`, so the crown is
 * tallest over the pole and widens as the field grows. Each spike leans along the field line through its foot
 * (outward from the pole). When the field drops, the crown falls and a ring of slosh runs out and dies away. The pool
 * keeps its volume: whatever the crown lifts is taken evenly off the rest of the pool.
 */

/** Card cells: the dish centre, the liquid's radius, the dish's outer rim, the pool's resting depth. */
export const FERRO = {
  cx: 72, cy: 71, liquid: 51, rim: 61, depth0: 4,
  /** The magnet's pole under the dish (cells below the surface), the critical field (of a full 1), spike spacing. */
  pole: 40, crit: .42, spacing: 12,
  /** A full spike's height and its foot's radius (× spacing). Its flanks curve as (1 − ρ)^1.25: concave, a sharp tip. */
  spike: 8.5, foot: .56,
  /** The dome under a full field (cells), the lean (× the field line's slope), the most a tip leans (cells). */
  dome: 2.2, lean: .55, leanMax: 3,
  /** The liquid climbing the dish wall (cells), and its reach. */
  meniscus: 1.3, menReach: 1.6,
  /** Slosh: height per unit field let go (cells), speed (cells/s), wavelength (cells), decay (s), how long it lasts (s). */
  slosh: 1.3, sloshSpeed: 40, sloshWave: 13, sloshDecay: .75, sloshLife: 3.4,
} as const

/** The pool's state for one frame: the magnet (cells), the field (0 … 1), and the slosh after the last drop. */
export interface Pose {
  mx: number; my: number; field: number
  /** Seconds since the field dropped (−1: no slosh), how much field was let go (0 … 1), and where the crown stood. */
  since: number; drop: number; sx: number; sy: number
}

/** The field at the surface `d` cells from the point over the pole, for a magnet at full strength (1 over the pole). */
export const fieldFalloff = (d: number) => { const s = 1 / (1 + (d * d) / (FERRO.pole * FERRO.pole)); return s * Math.sqrt(s) }
/** A spike's height for a local field `b` (0 below the critical field; grows as the square root past it). */
export function spikeHeight(b: number): number {
  const x = (b - FERRO.crit) / (1 - FERRO.crit)
  return x <= 0 ? 0 : FERRO.spike * Math.sqrt(Math.min(1, x))
}
/**
 * A spike's height fraction at ρ (its distance from the axis over the foot's radius): concave flanks, (1 − ρ)^1.25,
 * rounded over the last `CAP` of the radius so the tip has a top that catches the lamp (value and slope meet there).
 */
const CAP = .15, CAP_TOP = (1 - CAP) ** 1.25, CAP_B = (1.25 * (1 - CAP) ** .25) / (2 * CAP)
export const spikeProfile = (rho: number) => {
  if (rho >= 1) return 0
  if (rho < CAP) return CAP_TOP + CAP_B * (CAP * CAP - rho * rho)
  const t = 1 - rho
  return t * Math.sqrt(Math.sqrt(t))
}
/** The lattice's spacing (cells): fixed, the capillary wavelength. */
export const spacingOf = () => FERRO.spacing

const SQ3 = Math.sqrt(3)
/** The hexagonal lattice indices (i, j) of the site nearest (x, y), anchored on the point over the pole. */
function latticeOf(x: number, y: number, mx: number, my: number, into: [number, number]): [number, number] {
  const L = FERRO.spacing, j = (y - my) / (L * SQ3 / 2), i = (x - mx) / L - j / 2, k = -i - j
  let ri = Math.round(i), rj = Math.round(j)
  const rk = Math.round(k), di = Math.abs(ri - i), dj = Math.abs(rj - j), dk = Math.abs(rk - k)
  if (di > dj && di > dk) ri = -rj - rk
  else if (dj > dk) rj = -ri - rk
  into[0] = ri; into[1] = rj
  return into
}
/** The hexagonal lattice site nearest (x, y), anchored on the point over the pole: [sx, sy] in cells. */
export function siteNear(x: number, y: number, mx: number, my: number, into: [number, number] = [0, 0]): [number, number] {
  const [i, j] = latticeOf(x, y, mx, my, into), L = FERRO.spacing
  into[0] = mx + L * (i + j / 2); into[1] = my + L * j * SQ3 / 2
  return into
}

/** One spike's foot, height and tip offset (cells), for the checks and the card. */
export function spikeAt(sx: number, sy: number, p: Pose): { h: number; lx: number; ly: number } {
  const dx = sx - p.mx, dy = sy - p.my, d = Math.hypot(dx, dy), h = spikeHeight(p.field * fieldFalloff(d))
  if (h <= 0 || d < 1e-6) return { h, lx: 0, ly: 0 }
  const lean = Math.min(FERRO.leanMax, h * FERRO.lean * d / FERRO.pole)
  return { h, lx: lean * dx / d, ly: lean * dy / d }
}

/** The dish's box (card cells, inclusive) and whether a cell is liquid. */
export const BOX = [FERRO.cx - FERRO.rim - 1, FERRO.cy - FERRO.rim - 1, FERRO.cx + FERRO.rim + 1, FERRO.cy + FERRO.rim + 1] as const
export const BOX_W = BOX[2] - BOX[0] + 1, BOX_H = BOX[3] - BOX[1] + 1
export const isLiquid = (x: number, y: number) => Math.hypot(x - FERRO.cx, y - FERRO.cy) <= FERRO.liquid

/** A pose's slosh at distance r from where the crown stood (cells): a ring running out and a rebound at the centre. */
function sloshAt(r: number, p: Pose): number {
  const tau = p.since
  if (tau < 0 || tau >= FERRO.sloshLife || p.drop <= 0) return 0
  const F = FERRO, env = p.drop * F.slosh * Math.exp(-tau / F.sloshDecay) * (1 - smooth((tau - F.sloshLife + 1.2) / 1.2))
  const front = r - F.sloshSpeed * tau, ring = Math.cos((2 * Math.PI * front) / F.sloshWave) * Math.exp(-(front * front) / 90)
  const rebound = -.8 * Math.cos((2 * Math.PI * tau) / .62) * Math.exp(-tau / .45) * Math.exp(-(r * r) / 140)
  return env * (ring + rebound)
}
const smooth = (u: number) => { const x = u < 0 ? 0 : u > 1 ? 1 : u; return x * x * (3 - 2 * x) }

/** The liquid's cells (offsets into the dish box, and x, y) and each one's meniscus lift: fixed, made on first use. */
let cellsMade: { o: Int32Array; x: Int16Array; y: Int16Array; men: Float32Array } | null = null
/** Whether the liquid's cells are made (the card's warm-up makes them before the first draw). */
export const liquidCellsMade = () => cellsMade !== null
/** Drop the liquid's cells (the checks start a warm-up cold). */
export const forgetLiquidCells = () => { cellsMade = null }
export function liquidCells() {
  if (cellsMade) return cellsMade
  const o: number[] = [], xs: number[] = [], ys: number[] = [], men: number[] = []
  for (let y = BOX[1], k = 0; y <= BOX[3]; y++) for (let x = BOX[0]; x <= BOX[2]; x++, k++) {
    const r = Math.hypot(x - FERRO.cx, y - FERRO.cy)
    if (r > FERRO.liquid) continue
    o.push(k); xs.push(x); ys.push(y); men.push(FERRO.meniscus * Math.exp(-(FERRO.liquid - r) / FERRO.menReach))
  }
  return (cellsMade = { o: Int32Array.from(o), x: Int16Array.from(xs), y: Int16Array.from(ys), men: Float32Array.from(men) })
}
/** The lattice indices a spike table covers either way (the dish is under 6 spacings across from any pole). */
const R = 7, RW = 2 * R + 1
/** Per frame: each lattice site's height, tip offset and foot (cells), by (i + R, j + R). */
const siteTable = { h: new Float32Array(RW * RW), lx: new Float32Array(RW * RW), ly: new Float32Array(RW * RW), sx: new Float32Array(RW * RW), sy: new Float32Array(RW * RW) }

/**
 * The surface height over the dish box (row-major, `BOX_W × BOX_H`, cells; 0 outside the liquid) for a pose, and the
 * level the pool dropped by to pay for the crown. Writes into `into` when given (the card's scratch: only the liquid's
 * cells are written, so pass one this function made).
 */
export function heightField(p: Pose, into?: Float32Array): { h: Float32Array; lowered: number } {
  const F = FERRO, h = into ?? new Float32Array(BOX_W * BOX_H), C = liquidCells(), n = C.o.length, ij: [number, number] = [0, 0]
  const foot = F.foot * F.spacing, crown = p.field > F.crit, P2 = 1 / (F.pole * F.pole), L = F.spacing, S = siteTable
  if (crown) for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const k = (j + R) * RW + i + R, sx = p.mx + L * (i + j / 2), sy = p.my + L * j * SQ3 / 2, s = spikeAt(sx, sy, p)
    S.h[k] = s.h; S.lx[k] = s.lx; S.ly[k] = s.ly; S.sx[k] = sx; S.sy[k] = sy
  }
  const slosh = p.since >= 0 && p.since < F.sloshLife && p.drop > 0
  let sum = 0
  for (let c = 0; c < n; c++) {
    const x = C.x[c], y = C.y[c], dx = x - p.mx, dy = y - p.my
    // the dome: the field's pull (∝ its square), narrowed by one more falloff so the swell sits over the pole
    const q = 1 / (1 + (dx * dx + dy * dy) * P2), f = q * Math.sqrt(q), b = p.field * f
    let z = F.dome * b * b * f + C.men[c]
    if (crown) {
      latticeOf(x, y, p.mx, p.my, ij)
      const k = (ij[1] + R) * RW + ij[0] + R, sh = ij[0] >= -R && ij[0] <= R && ij[1] >= -R && ij[1] <= R ? S.h[k] : 0
      if (sh > 0) {
        // a leaning cone: the cross-section at height fraction u sits u of the way to the tip (two passes find u)
        const ox = x - S.sx[k], oy = y - S.sy[k], lx = S.lx[k], ly = S.ly[k]
        let u = spikeProfile(Math.sqrt(ox * ox + oy * oy) / foot)
        const ax = ox - lx * u, ay = oy - ly * u
        u = spikeProfile(Math.sqrt(ax * ax + ay * ay) / foot)
        z += sh * u
      }
    }
    if (slosh) z += sloshAt(Math.hypot(x - p.sx, y - p.sy), p)
    h[C.o[c]] = z; sum += z
  }
  // the pool keeps its volume: what the crown, the dome, the meniscus and the slosh lift comes off the whole pool
  const lowered = sum / n, lift = F.depth0 - lowered
  for (let c = 0; c < n; c++) h[C.o[c]] += lift
  return { h, lowered }
}

// ── the attract loop: a pure function of t ───────────────────────────────────────────────────────────────────────────
/**
 * The loop's beats (s): flat, the field rising through the swell into a crown, the crown held (breathing), the field
 * falling, and the slosh settling. `offset`: t = 0 is two seconds into the hold (the goldens and the still catch the crown).
 */
export const LOOP = { flat: .6, rise: 2.8, hold: 5, fall: .8, settle: 3.6, offset: 5.4 }
export const LOOP_S = LOOP.flat + LOOP.rise + LOOP.hold + LOOP.fall + LOOP.settle
const mod = (a: number, n: number) => ((a % n) + n) % n
/** Where the magnet drifts under the dish at loop phase p (a slow figure of eight, closed over the loop). */
export function loopMagnet(p: number): [number, number] {
  const a = (2 * Math.PI * p) / LOOP_S
  return [FERRO.cx + 12 * Math.sin(a), FERRO.cy + 8 * Math.sin(2 * a + .6)]
}
/** The loop's pose at board time t, and whether its magnet is on (the meter's red). */
export function loopPose(t: number): { pose: Pose; on: boolean } {
  const L = LOOP, p = mod(t + L.offset, LOOP_S), [mx, my] = loopMagnet(p)
  const t1 = L.flat, t2 = t1 + L.rise, t3 = t2 + L.hold, t4 = t3 + L.fall
  let field = 0, since = -1, sx = mx, sy = my
  if (p < t1) field = 0
  else if (p < t2) field = smooth((p - t1) / L.rise)
  else if (p < t3) field = .93 + .07 * Math.cos((2 * Math.PI * (p - t2)) / 2.5)
  else {
    // the field lets go (an accelerating exit) and the slosh starts from where the crown stood
    const u = Math.min(1, (p - t3) / L.fall)
    field = p < t4 ? 1 - u * u : 0
    since = p - t3;
    [sx, sy] = loopMagnet(t3)
  }
  return { pose: { mx, my, field, since, drop: since >= 0 ? 1 : 0, sx, sy }, on: p >= t1 && p < t3 }
}
/** The reduced-motion still: a full crown over the middle of the dish. */
export const STILL: Pose = { mx: FERRO.cx, my: FERRO.cy, field: .95, since: -1, drop: 0, sx: FERRO.cx, sy: FERRO.cy }
