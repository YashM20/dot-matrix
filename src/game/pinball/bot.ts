/**
 * The pinball autopilot (#463): the attract loop and the checks play with it. A pure function of the state: it pulls
 * the plunger to this ball's `pull` and lets go, and flips a flipper while the ball comes down onto it. A raised
 * flipper with the ball resting on it drops, so the ball rolls to the tip and the next flip shoots it up the table.
 */
import { BALL_R, FLIP, PIVOTS, tipOf } from './table'
import { LEFT, PLUNGE, RIGHT, onPlunger, type Pin } from './sim'

/** Ball distance from flipper `side`'s centre line, and whether the ball is above it. */
function reach(s: Pin, side: number): [number, boolean] {
  const [px, py] = PIVOTS[side], [tx, ty] = tipOf(side, FLIP.rest)
  const dx = tx - px, dy = ty - py, l = dx * dx + dy * dy
  const f = Math.max(0, Math.min(1, ((s.x - px) * dx + (s.y - py) * dy) / l))
  const cx = px + dx * f, cy = py + dy * f
  return [Math.hypot(s.x - cx, s.y - cy), s.y < cy && f > .05]
}

export function pinBot(s: Pin): number {
  if (s.drain >= 0 || s.over) return 0
  if (onPlunger(s)) return s.charge < s.pull ? PLUNGE : 0
  let b = 0
  for (let side = 0; side < 2; side++) {
    const [d, above] = reach(s, side), raised = s.fa[side] < FLIP.rest - .05
    // swing as the ball drops in; how early varies with the ball's speed, which spreads the shots round the table
    const early = 4 + Math.min(6, Math.abs(s.vy) / 40)
    const coming = above && s.vy > -10 && d < BALL_R + FLIP.r0 + early
    const resting = raised && Math.hypot(s.vx, s.vy) < 25
    if ((coming || (raised && above && d < 14)) && !resting) b |= side ? RIGHT : LEFT
  }
  return b
}
