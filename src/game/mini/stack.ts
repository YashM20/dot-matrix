/**
 * STACK (#653), a one-button tower game on the LEVELS board. A row of blocks slides across the shaft, back and forth;
 * a press drops it on the row below. Whatever hangs past that row's ends is cut off and falls, so the tower narrows
 * with every miss. A drop that covers the row below exactly is PERFECT and pays more, and four in a row widen the
 * next row by a block again. A drop that misses the row below entirely ends the game. Each row slides a little faster.
 * Columns are cells of the card's 6-cell lattice, `STACK_W` across; rows count up from the base.
 */
import { nextRandom } from '../rng'
import { DT, type MiniGame, type MiniState } from './types'

export const STACK_W = 13, STACK_START = 5
/** Rows the state keeps (the card shows fewer); frames a cut piece lives while it falls. */
const KEEP = 32, FALL = 60
/** A cut piece: its columns, the row it was cut from, the frame it was cut on. */
export interface Cut { x0: number; w: number; row: number; at: number }
export interface Stack extends MiniState {
  /** Rows placed so far (the base is row 0), and the last `KEEP` of them as [first column, width]. */
  height: number
  rows: [number, number][]
  /** The sliding row: its left column (fractional; it draws at the nearest whole column), width, direction, speed (columns/s). */
  x: number
  w: number
  dir: 1 | -1
  speed: number
  cuts: Cut[]
  /** Perfect drops in a row; the frame of the last drop and whether it was perfect. */
  streak: number
  landAt: number
  perfect: boolean
  /** The autopilot's offset from a perfect drop for this row. */
  aim: number
}

const speedAt = (height: number) => Math.min(16, 6 + .5 * (height - 1))
/** The column the sliding row sits on. */
export const stackAt = (s: Stack) => Math.round(s.x)
export const topRow = (s: Stack) => s.rows[s.rows.length - 1]

/** A new sliding row over the top one: it comes in from the left on odd rows and from the right on even ones. */
function spawn(s: Stack) {
  const fromLeft = s.height % 2 === 1
  s.x = fromLeft ? 0 : STACK_W - s.w; s.dir = fromLeft ? 1 : -1; s.speed = speedAt(s.height)
  // the autopilot: mostly true, a block off now and then while the row is wide enough to lose one
  const r = nextRandom(s)
  s.aim = s.w > 3 && r < .3 ? (r < .15 ? -1 : 1) : 0
}

function drop(s: Stack) {
  const p = stackAt(s), [q, qw] = topRow(s), a = Math.max(p, q), b = Math.min(p + s.w, q + qw)
  if (b <= a) { s.cuts.push({ x0: p, w: s.w, row: s.height, at: s.frame }); s.over = true; s.landAt = s.frame; s.perfect = false; return }
  if (p < a) s.cuts.push({ x0: p, w: a - p, row: s.height, at: s.frame })
  if (p + s.w > b) s.cuts.push({ x0: b, w: p + s.w - b, row: s.height, at: s.frame })
  s.perfect = a === p && b === p + s.w
  s.streak = s.perfect ? s.streak + 1 : 0
  s.score += s.perfect ? 15 + 5 * Math.min(s.streak, 5) : 10
  let x0 = a, w = b - a
  // four perfect drops in a row win a block back, on whichever side has room
  if (s.perfect && s.streak % 4 === 0 && w < STACK_START) { if (x0 + w < STACK_W) w++; else { x0--; w++ } }
  s.rows.push([x0, w]); s.height++; s.w = w; s.landAt = s.frame
  if (s.rows.length > KEEP) s.rows.splice(0, s.rows.length - KEEP)
  spawn(s)
}

export const stack: MiniGame<Stack> = {
  id: 'stack',
  create(seed) {
    const x0 = (STACK_W - STACK_START) >> 1
    const s: Stack = { frame: 0, score: 0, over: false, rng: seed >>> 0, height: 1, rows: [[x0, STACK_START]], x: 0, w: STACK_START, dir: 1, speed: 0, cuts: [], streak: 0, landAt: -999, perfect: false, aim: 0 }
    spawn(s)
    return s
  },
  step(s, input) {
    s.frame++
    if (s.cuts.length && s.frame - s.cuts[0].at > FALL) s.cuts = s.cuts.filter(c => s.frame - c.at <= FALL)
    if (s.over) return
    if (input === 1) { drop(s); return }
    s.x += s.dir * s.speed * DT
    const end = STACK_W - s.w
    if (s.x > end) { s.x = 2 * end - s.x; s.dir = -1 }
    if (s.x < 0) { s.x = -s.x; s.dir = 1 }
  },
  bot(s) {
    if (s.over || s.frame - s.landAt < 24) return 0
    const target = Math.max(0, Math.min(STACK_W - s.w, topRow(s)[0] + s.aim))
    return stackAt(s) === target ? 1 : 0
  },
}
