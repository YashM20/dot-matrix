/**
 * CHARTS · GALTON (#531): a run of balls and what it looks like at one moment. Pure: a run is its list of drops (when,
 * which path, which slot), so the attract loop is a fixed run per seed and the live game is a run it appends to.
 */
import { BINS, CAP, DRIP, G, HOLD, RUN, TIP, ballAt, binOf, flightOf, pathOf, pathPegs, slotAt, type Pt } from './charts-galton-model'

export interface Drop { t0: number; bits: number; bin: number; slot: number; red: boolean }
/** `taken`: slots handed out per bin (balls in flight included). `tipAt`: when the bins tip out (Infinity: not yet). */
export interface Run { drops: Drop[]; taken: number[]; tipAt: number }
export const emptyRun = (): Run => ({ drops: [], taken: Array(BINS).fill(0), tipAt: Infinity })
/** Is the run done dropping: every ball dropped, or a bin full. */
export const runFull = (r: Run, total = RUN) => r.drops.length >= total || r.taken.some(n => n >= CAP)
/** Drop a ball on path `bits` at `t0`; null when its bin is full. */
export function addDrop(r: Run, t0: number, bits: number, red: boolean): Drop | null {
  const bin = binOf(bits)
  if (r.taken[bin] >= CAP) return null
  const d: Drop = { t0, bits, bin, slot: r.taken[bin]++, red }
  r.drops.push(d)
  return d
}
export const landsAt = (d: Drop) => d.t0 + flightOf(d.slot)
/** When the last ball in the run lands. */
export const settledAt = (r: Run) => r.drops.reduce((m, d) => Math.max(m, landsAt(d)), -Infinity)

/** The attract loop (s): a full run, the hold, the tip and a beat of empty board. Every 40th ball is the red one. */
const LAST = (RUN - 1) * DRIP + flightOf(0)
export const TIP_AT = LAST + HOLD, PERIOD = TIP_AT + TIP + .4
/** The attract loop's run for `seed` at odds `p` (cached: a frame only reads it). */
const runs = new Map<string, Run>()
export function attractRun(seed: number, p: number): Run {
  const key = `${seed}:${p}`
  let r = runs.get(key)
  if (!r) {
    if (runs.size > 24) runs.clear()
    r = emptyRun()
    // at a steep tilt the fullest bin can run out of room: that ball takes another path, so every run drops all 260 on
    // the schedule the hold and the tip are timed for
    for (let i = 0; i < RUN; i++) for (let k = 0; k < 64 && !addDrop(r, i * DRIP, pathOf(p, seed + 1000 * k, i), i % 40 === 6); k++);
    r.tipAt = TIP_AT
    runs.set(key, r)
  }
  return r
}

export interface Scene {
  flying: Pt[]; stacked: Pt[]
  /** The red ball in flight and the pegs it has touched. */
  red: { at: Pt; pegs: Pt[] } | null
  /** Balls landed per bin, in all, and still in the hopper. */
  counts: number[]; landed: number; waiting: number
  /** The red ball's bin, its count as it landed and how far through the flash (0 → 1). */
  flash: { bin: number; n: number; u: number } | null
}
/** How long a landed red ball's count shows (s). */
export const FLASH = .8
/** The run `r` at time `now` (the run's clock). */
export function sceneAt(r: Run, now: number, total = RUN): Scene {
  const flying: Pt[] = [], stacked: Pt[] = [], counts: number[] = Array(BINS).fill(0)
  let red: Drop | null = null, redAt: Pt | null = null, redRow = 0, flash: Scene['flash'] = null, flashT0 = -Infinity, landed = 0, dropped = 0
  const tip = now - r.tipAt
  for (const d of r.drops) {
    const s = now - d.t0
    if (s < 0) continue
    dropped++
    const b = s < flightOf(d.slot) ? ballAt(d.bits, d.slot, s) : null
    if (b) {
      if (d.red && (!red || d.t0 >= red.t0)) { if (redAt) flying.push(redAt); red = d; redAt = b.at; redRow = b.row } else flying.push(b.at)
      continue
    }
    counts[d.bin]++; landed++
    const [x, y] = slotAt(d.bin, d.slot)
    if (d.red) { const u = (now - landsAt(d)) / FLASH; if (u < 1 && (!flash || u <= flash.u)) { flash = { bin: d.bin, n: d.slot + 1, u }; flashT0 = d.t0 } }
    if (tip < 0) { stacked.push([x, y]); continue }
    // the bins tip out: each bin's floor opens a beat after the one to its left, and its balls fall clear
    const f = Math.max(0, tip - d.bin * .035), fy = y + .5 * G * .35 * f * f
    if (fy < 150) stacked.push([x, fy])
  }
  // one red at a time: a newer red ball in flight takes over from an older one's count
  if (red && flashT0 < red.t0) flash = null
  return {
    flying, stacked, counts, landed, waiting: Math.max(0, total - dropped), flash,
    red: red && redAt ? { at: redAt, pegs: pathPegs(red.bits, redRow) } : null,
  }
}
