/**
 * CHARTS · GALTON (#531): the board's geometry and how a ball moves through it. Pure, no state.
 *
 * Twelve rows of pegs on a coarse lattice (10 cells across, 5 down, each row offset half a pitch) over thirteen bins.
 * A ball's path is its 12 bits (bit i set: right at row i), so its bin is the number of set bits. It moves as a
 * ballistic hop from resting on one peg to resting on the next (a small bounce up, then gravity), so it touches a peg
 * only at the top and the arc between clears every other peg (scripts/charts-galton.ts sweeps it). After the last
 * row it falls into its bin and lands on its slot: bins fill three balls across, centre column first.
 */
import { hash01 } from '../../engine/math'
import { dexp } from '../../engine/noise/dmath'

export type Pt = [number, number]
/** The board's centre column, the peg pitch across (a bin's width too) and down, the top peg's row, the peg rows, the bins. */
export const CX = 72, D = 10, DY = 5, Y0 = 22, ROWS = 12, BINS = ROWS + 1
/** Site sizes of a peg and a ball, the stack's pitch, balls across a bin, the bottom ball's row and the stack's rows. */
export const PEG = 2.3, BALL = 2.7, PITCH = 2.8, COLS = 3, FLOOR = 139, LEVELS = 21
/** Balls a bin holds. */
export const CAP = COLS * LEVELS
/** A ball touching a peg sits this far above the peg's centre. */
export const TOUCH = 2.6
/** The funnel's throat: the next ball waits here. */
export const THROAT: Pt = [CX, 15]
/** One hop (s) and its upward kick (cells of initial rise per hop); gravity follows from them (cells/s²). */
export const HOP = .12, KICK = 4
export const G = (2 * (DY + KICK)) / (HOP * HOP)
/** Falling from the throat onto the top peg (s), and the speed a ball leaves its last hop with (cells/s, down). */
const DROP = Math.sqrt((2 * (Y0 - TOUCH - THROAT[1])) / G), EXIT_V = (DY + KICK) / HOP
/** Where a ball leaves the last row: over its bin's centre. */
export const EXIT_Y = Y0 + ROWS * DY - TOUCH

export const pegAt = (row: number, j: number): Pt => [CX + (j - row / 2) * D, Y0 + row * DY]
/** Every peg, row by row. */
export const PEGS: Pt[] = Array.from({ length: ROWS }, (_, r) => Array.from({ length: r + 1 }, (_, j) => pegAt(r, j))).flat()
export const binX = (k: number) => CX + (k - (BINS - 1) / 2) * D
/** The bin a path ends in, and the peg it rests on in row `row` (rights taken before it). */
export function binOf(bits: number, rows = ROWS): number { let n = 0; for (let i = 0; i < rows; i++) n += (bits >> i) & 1; return n }
/** Slot `n` of bin `k`: rows from the floor up, centre column first. */
const ORDER = [0, -1, 1]
export const slotAt = (k: number, n: number): Pt => [binX(k) + ORDER[n % COLS] * PITCH, FLOOR - Math.floor(n / COLS) * PITCH]

/** Seconds from leaving the last row to landing on slot `n` (a free fall from EXIT_Y at EXIT_V). */
const fallTime = (n: number) => { const h = slotAt(0, n)[1] - EXIT_Y; return (-EXIT_V + Math.sqrt(EXIT_V * EXIT_V + 2 * G * h)) / G }
const FALL = Array.from({ length: CAP + COLS * 2 }, (_, n) => fallTime(n))
/** Seconds from the drop to landing on slot `n`. */
export const flightOf = (n: number) => DROP + ROWS * HOP + (FALL[Math.min(n, FALL.length - 1)] ?? 0)

export interface BallAt { at: Pt; /** Peg rows passed (the red ball lights the pegs it touched). */ row: number }
/** Where a ball with path `bits`, bound for slot `n`, is `s` seconds after its drop (null once landed). */
export function ballAt(bits: number, n: number, s: number): BallAt | null {
  if (s < 0) return null
  if (s < DROP) return { at: [THROAT[0], THROAT[1] + .5 * G * s * s], row: 0 }
  let u = (s - DROP) / HOP
  const h = Math.floor(u)
  if (h < ROWS) {
    u -= h
    const [px, py] = pegAt(h, binOf(bits, h)), dir = (bits >> h) & 1 ? 1 : -1
    return { at: [px + dir * (D / 2) * u, py - TOUCH - KICK * u + (DY + KICK) * u * u], row: h + 1 }
  }
  const f = s - DROP - ROWS * HOP, k = binOf(bits), [sx, sy] = slotAt(k, n), y = EXIT_Y + EXIT_V * f + .5 * G * f * f
  if (y >= sy) return null
  // it drifts from the bin's centre to its column on the way down
  const w = Math.min(1, (y - EXIT_Y) / Math.max(1, sy - EXIT_Y)), x = binX(k) + (sx - binX(k)) * w * (2 - w)
  return { at: [x, y], row: ROWS }
}
/** The pegs a path rests on, top row first. */
export const pathPegs = (bits: number, rows = ROWS): Pt[] => Array.from({ length: rows }, (_, r) => pegAt(r, binOf(bits, r)))

/** A path drawn with odds `p` of a right turn at each peg, from three numbers (a seeded run, or a live counter). */
export function pathOf(p: number, a: number, b: number): number {
  let bits = 0
  for (let r = 0; r < ROWS; r++) if (hash01(a, b, r + 1) < p) bits |= 1 << r
  return bits
}

/** The chance of a right turn for a tilt in [-1, 1]. */
export const oddsOf = (tilt: number) => .5 + .2 * Math.max(-1, Math.min(1, tilt))
/** Balls a run drops, how often (s), and how long a full board holds before the bins tip out and empty (s). */
export const RUN = 260, DRIP = .15, HOLD = 2.6, TIP = 1.1
/** Balls the bell should hold in bin position `k` (any real k) after `n` balls at odds `p`: the normal curve of the binomial. */
export function expected(k: number, p: number, n = RUN): number {
  const mu = ROWS * p, sd = Math.sqrt(ROWS * p * (1 - p))
  return (n / (sd * Math.sqrt(2 * Math.PI))) * dexp(-((k - mu) * (k - mu)) / (2 * sd * sd))
}
/** The exact binomial share of bin `k`. */
export function share(k: number, p: number): number {
  let c = 1
  for (let i = 0; i < k; i++) c = (c * (ROWS - i)) / (i + 1)
  for (let i = 0; i < ROWS; i++) c *= i < k ? p : 1 - p
  return c
}
