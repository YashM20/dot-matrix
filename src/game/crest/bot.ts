/**
 * The attract-mode driver: holds the gas, eases off when the nose climbs too far above the slope or the rover is
 * fast, and in the air tips the hull to match the ground it will land on. Deterministic: buttons from state only.
 */
import { ground } from './terrain'
import { BRAKE, GAS, type Run } from './sim'

const at: [number, number] = [0, 0]
export function driver(s: Run): number {
  if (s.over) return 0
  const down = s.wheels[0].down || s.wheels[1].down
  const ahead = s.x + Math.max(1, s.vx * (down ? .2 : .45))
  const slope = Math.atan(ground(s.T, ahead, at)[1]), lean = s.a - slope
  if (!down) return lean > .22 ? BRAKE : lean < -.22 ? GAS : 0
  if (lean > .42 || s.w > 1.6) return 0
  return s.vx > 10.5 ? 0 : GAS
}
