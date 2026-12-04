/**
 * DESK · how the printer prints a receipt (#464): the head and the paper over one receipt's time.
 *
 * For each print band with ink the head travels to the near end of the band's ink, then sweeps across it, firing its
 * pins column by column; it prints both ways (the sweep turns each band). After each band the paper steps up one
 * band; a band with no ink is only a step. After the last band one more step puts the next form's first band under
 * the head, so a receipt ends where the next one starts. Then the head parks. All of it is a pure function of the
 * receipt and the time since it started.
 */
import { BAND, BANDS, FIRST, FORM, type Receipt } from './desk-receipt'

/** Head speeds (cells a second): printing, and moving between bands; seconds a one-band paper step takes. */
export const SPEED = 130, TRAVEL = 420, STEP = .14
/** The head's park column (the left end of the print area). */
export const HOME = 34

interface Seg { t0: number; t1: number; band: number; kind: 'move' | 'print' | 'step'; x0: number; x1: number }
export interface Plan { segs: Seg[]; end: number }

const plans = new WeakMap<Receipt, Plan>()
/** The receipt's timeline: head moves, sweeps and paper steps, back to back. */
export function planOf(r: Receipt): Plan {
  let p = plans.get(r)
  if (p) return p
  const segs: Seg[] = []
  let t = 0, x = HOME, dir = 1
  const add = (kind: Seg['kind'], band: number, x0: number, x1: number, dt: number) => { segs.push({ t0: t, t1: t + dt, band, kind, x0, x1 }); t += dt }
  for (let b = 0; b < BANDS; b++) {
    const [a, z] = r.bands[b]
    if (a <= z) {
      const from = dir > 0 ? a : z, to = dir > 0 ? z : a
      if (from !== x) add('move', b, x, from, Math.abs(from - x) / TRAVEL)
      add('print', b, from, to, (Math.abs(to - from) + 1) / SPEED)
      x = to; dir = -dir
    }
    add('step', b, x, x, STEP)
  }
  add('step', BANDS, x, x, STEP)
  add('move', BANDS, x, HOME, Math.abs(HOME - x) / TRAVEL)
  p = { segs, end: t }
  plans.set(r, p)
  return p
}

/** Where printing is at `u` seconds into a receipt. */
export interface PrintState {
  /** The paper: the form row under the head's top pin (FIRST at the start, FORM + FIRST at the end; whole rows). */
  feed: number
  /** The head's column, and whether it is firing (sweeping a band). */
  head: number; firing: boolean
  /** Bands below `band` are printed; in band `band` the columns from `from` towards `dir` up to the head are. */
  band: number; from: number; dir: number
}

const ease = (p: number) => p * p * (3 - 2 * p)
export function printAt(r: Receipt, u: number): PrintState {
  const { segs, end } = planOf(r)
  if (u >= end) return { feed: FORM + FIRST, head: HOME, firing: false, band: BANDS + 1, from: 0, dir: 1 }
  const w = Math.max(0, u)
  let s = segs[0]
  for (const g of segs) { s = g; if (w < g.t1) break }
  const p = Math.min(1, Math.max(0, (w - s.t0) / Math.max(1e-6, s.t1 - s.t0)))
  const base = FIRST + s.band * BAND
  if (s.kind === 'step') return { feed: base + Math.round(BAND * ease(p)), head: s.x0, firing: false, band: s.band + 1, from: 0, dir: 1 }
  if (s.kind === 'move') return { feed: base, head: Math.round(s.x0 + (s.x1 - s.x0) * ease(p)), firing: false, band: s.band, from: s.x0, dir: 0 }
  const head = Math.round(s.x0 + (s.x1 - s.x0) * p)
  return { feed: base, head, firing: true, band: s.band, from: s.x0, dir: s.x1 >= s.x0 ? 1 : -1 }
}

/** Whether form row `y`, column `x` of the receipt is printed in state `st`. */
export function printed(st: PrintState, y: number, x: number): boolean {
  if (y < FIRST) return true
  const b = ((y - FIRST) / BAND) | 0
  if (b !== st.band) return b < st.band
  if (st.dir === 0) return false
  return st.dir > 0 ? x <= st.head : x >= st.head
}
