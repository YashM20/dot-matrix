/**
 * FRAMES · the summer railway crossing (#458): the train, drawn into a frame by `./frames-crossing-paint.ts`.
 *
 * Three cars passing fast, right to left. At that speed the body is a set of speed lines: each row keeps its tone,
 * with short gaps that jump from frame to frame. The windows strobe, the sky showing through each one or not, frame
 * by frame. A few streaks trail behind the tail. The head light is a big dot on the nose.
 */
import { hash01 } from '../../engine/math'
import { W, Y0 } from './frames-skyline'
import { FLOOR, ROOF, TRAIN, WIN } from './frames-crossing'

const FAINT = 1, GREY = 2, IDLE = 3, VALUE = 4
/** Car length and the gap between cars (cells). */
const CAR = 78, GAP = 2

/**
 * Draw the train with its front at scene column `front` on frame `fi` of its pass, at time of day s, through `put`
 * (scene cell, value, tone); the head light goes on `heads` (card cells).
 */
export function train(front: number, fi: number, s: number, put: (x: number, y: number, v: number, t: number) => void, heads: [number, number][]) {
  const x0 = Math.max(0, Math.floor(front)), x1 = Math.min(W - 1, Math.ceil(front + TRAIN + 40))
  for (let x = x0; x <= x1; x++) {
    const u = x - front
    if (u >= TRAIN) {
      // the wake: a few streaks fading behind the tail
      const f = 1 - (u - TRAIN) / 40
      for (const y of [ROOF + 1, 57, 63, FLOOR]) if (hash01(x, fi, 4572 + y) < .7 * f) put(x, y, .5 + .4 * f, f > .5 ? GREY : FAINT)
      continue
    }
    const car = Math.floor(u / CAR), uc = u - car * CAR
    if (uc > CAR - GAP) { put(x, 64, .7, GREY); continue }
    // the nose slopes back at the front, the tail at the back
    const fromEnd = car === 0 ? uc : TRAIN - u
    for (let y = ROOF; y <= FLOOR + 2; y++) {
      if (fromEnd < 8 && y - ROOF < (8 - fromEnd) * .9) continue
      let v = .85, t = s > .6 ? GREY : IDLE
      if (y === ROOF) { v = .9; t = s > .6 ? IDLE : VALUE }
      else if (y >= WIN[0] && y <= WIN[1]) {
        const k = uc % 8, w = Math.floor(uc / 8)
        if (k >= 2 && k <= 6 && fromEnd >= 8) { const on = hash01(car * 16 + w, fi, 4573) < .55; v = on ? .95 : .7; t = on ? VALUE : FAINT }
        else { v = .85; t = GREY }
      } else if (y === 63 || y === 64) { v = .9; t = VALUE }
      else if (y >= FLOOR - 1 && y <= FLOOR) { v = .8; t = FAINT }
      else if (y > FLOOR) {
        // bogies under each car, their wheels a blur
        if (!((uc > 9 && uc < 22) || (uc > 55 && uc < 68)) || (x + fi) % 2) continue
        v = .8; t = GREY
      } else if ((x + fi * 7 + y * 13) % 17 > 13) { v = .6; t = FAINT }
      put(x, y, v, t)
    }
  }
  const hx = Math.round(front + 2)
  if (hx >= 0 && hx < W) { heads.push([hx, 67 + Y0]); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(hx + dx, 67 + dy, 0, 0) }
}
