/**
 * Onsets from a microphone's level (#22: a clap or a tap near the mic splashes the pond). Pure TypeScript, no
 * WebAudio, so Node checks it; `src/media/mic.ts` feeds it the RMS level of each read.
 *
 * An onset is a level that jumps `rise` dB over its own slow average (a time constant of `slow` seconds), is louder
 * than `floor`, rose since the last read, and comes at least `refractory` seconds after the last onset. A sustained
 * sound pulls the average up within about a second, so it fires once, not every read; a steady room never fires.
 */

/** Where each value sits in the mic's onset frame (`ctx.media.onset`, 4 floats: strength, level, count, 1). */
export const ONSET = { strength: 0, level: 1, count: 2 } as const

export interface OnsetOptions {
  /** Quietest level that can be an onset, dBFS. */
  floor?: number
  /** dB over the slow average that makes an onset. */
  rise?: number
  /** Seconds after an onset before the next can fire. */
  refractory?: number
  /** Time constant of the slow average, seconds. */
  slow?: number
}

export interface OnsetDetector {
  /** Feed the level (dBFS) read at `t` seconds; returns the onset's strength (0 = none, else .3..1). */
  push(db: number, t: number): number
  reset(): void
}

export function createOnset({ floor = -48, rise = 9, refractory = .15, slow = .6 }: OnsetOptions = {}): OnsetDetector {
  let base = NaN, last = -Infinity, prevDb = -Infinity, prevT = NaN
  return {
    push(db, t) {
      if (base !== base) { base = db; prevDb = db; prevT = t; return 0 }
      const dt = Math.max(0, t - prevT), over = db - base
      const fire = db > floor && over > rise && db > prevDb + 1 && t - last >= refractory
      // the average follows the level: quick to fall back, slow to rise, so a clap's tail does not mask the next clap
      const k = 1 - Math.exp(-dt / (db > base ? slow : slow / 3))
      base += (db - base) * k
      prevDb = db; prevT = t
      if (!fire) return 0
      last = t
      return Math.min(1, .3 + (over - rise) / 20)
    },
    reset() { base = NaN; last = -Infinity; prevDb = -Infinity; prevT = NaN },
  }
}

/** RMS level of a block of samples (−1..1), dBFS, floored at −100. */
export function levelDb(buf: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
  const rms = Math.sqrt(s / Math.max(1, buf.length))
  return rms > 1e-5 ? 20 * Math.log10(rms) : -100
}
