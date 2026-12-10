/**
 * LANDER (#653), a one-button descent on the LEVELS board. The lander falls toward a pad under the hive moon's
 * gravity; each press fires the engine for a short burn and costs a unit of fuel. Touch down slower than `SAFE` and it
 * lands: points for the landing, for how soft it was and for the fuel left. Then the next drop starts higher and
 * falls faster, with what fuel is left plus a little. Touch down faster and it crashes, which ends the game.
 * Heights and speeds are in card cells (down is positive speed); the sim steps at 60 Hz.
 */
import { nextRandom } from '../rng'
import { DT, type MiniGame, type MiniState } from './types'

/** Gravity and the burn's push (cells/s²), a burn's length (steps), the softest crash (cells/s). */
export const GRAVITY = 16, THRUST = 46, BURN = 14, SAFE = 14
/** Fuel at the start and the most it holds; steps a landing holds before the next drop. */
export const FUEL = 14, FUEL_MAX = 16
const REST = 96
/** The top of the sky (the card's HUD sits above it). */
export const TOP = 90
export interface Lander extends MiniState {
  /** Height above the pad and speed (down is positive). */
  y: number
  vy: number
  /** Steps left in the burn under way; fuel units left. */
  burn: number
  fuel: number
  /** Drops landed; the step of the last touchdown (or the crash); the touchdown speed; what the landing paid. */
  round: number
  downAt: number
  hit: number
  paid: number
  /** Resting on the pad between drops. */
  landed: boolean
}

/** A drop: higher each round and a little faster, from a seeded height. */
function begin(s: Lander) {
  s.y = 70 + Math.min(14, s.round * 3) + Math.floor(nextRandom(s) * 6)
  s.vy = 6 + Math.min(10, s.round * 2) + Math.floor(nextRandom(s) * 4)
  s.burn = 0; s.landed = false
}

export const lander: MiniGame<Lander> = {
  id: 'lander',
  create(seed) {
    const s: Lander = { frame: 0, score: 0, over: false, rng: seed >>> 0, y: 0, vy: 0, burn: 0, fuel: FUEL, round: 0, downAt: -999, hit: 0, paid: 0, landed: false }
    begin(s)
    return s
  },
  step(s, input) {
    s.frame++
    if (s.over) return
    if (s.landed) {
      if (s.frame - s.downAt >= REST) { s.round++; s.fuel = Math.min(FUEL_MAX, s.fuel + 5); begin(s) }
      return
    }
    if (input === 1 && s.burn === 0 && s.fuel > 0) { s.burn = BURN; s.fuel-- }
    const a = GRAVITY - (s.burn > 0 ? THRUST : 0)
    if (s.burn > 0) s.burn--
    s.vy += a * DT
    s.y -= s.vy * DT
    // the burn can push the lander back up, never off the top of the sky
    if (s.y > TOP) { s.y = TOP; s.vy = Math.max(0, s.vy) }
    if (s.y > 0) return
    s.y = 0; s.hit = s.vy; s.downAt = s.frame; s.burn = 0
    if (s.vy >= SAFE) { s.over = true; return }
    s.paid = 50 + Math.round((SAFE - s.vy) * 6) + s.fuel * 5
    s.score += s.paid; s.vy = 0; s.landed = true
  },
  bot(s) {
    if (s.over || s.landed || s.burn > 0 || s.fuel <= 0) return 0
    // burn when the speed is more than a soft stop from here allows: v² = 2 a h with the burn's net push, kept gentle
    const allowed = Math.sqrt(2 * (THRUST - GRAVITY) * .75 * Math.max(0, s.y)) + 6
    return s.vy > allowed ? 1 : 0
  },
}
