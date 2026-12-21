/**
 * The input script of the card state check (#565, #570, scripts/verify/card-state.ts): one card's live frames as the
 * host would send them, with the breaks marked. It depends only on the card's declaration, never on what the card
 * draws, so both runs of the check get the same frames.
 *
 * - Frames 0 to 23: a tap at the centre (frames 1 to 3) and a press held over the first break (frames 8 to 13), on
 *   whatever control the page's `pick()` finds under them.
 * - Then one episode of 6 frames per held key and per control: a tap on the control's centre (frames 0 and 1), then a
 *   press held over a break (down on 2, the break after 4, up on 5). Drag controls (slider, knob, crank, xy and touch
 *   surfaces) move a few cells while held. A key is 1 from frame 2 to 4 and 0 after, as `useHeldKeys` sends it, with
 *   the break after 4. Each break comes on the last held frame, so the next live frame lets go: a press still held
 *   after the break would write over any state a pure frame moved, and hide it (#857).
 * Control values change by the engine's own rules (`beginDrag`, `dragValue`, `releaseValue`), as the host applies them.
 */
import type { Control, Pointer } from '../../src/engine/context'
import { beginDrag, dragValue, pick, releaseValue, type DragStart } from '../../src/engine/interaction/controls'
import type { WidgetPreset } from '../../src/widgets/types'

export interface Step {
  t: number
  pointers: Pointer[]
  data: Record<string, number>
  pressed?: string
  hover?: string
  /** A break after this frame: `full` (the first) or `light` (each episode's). */
  brk?: 'full' | 'light'
}

export const DT = 1 / 12
const T0 = 20, BASE = 24, BREAK = 10
const drags = (c: Control) => c.kind === 'slider' || c.kind === 'knob' || c.kind === 'crank' || c.kind === 'xy' || c.gesture === 'surface'

export function inputScript(p: WidgetPreset): Step[] {
  const steps: Step[] = [], { cols, rows } = p.grid
  const tAt = (k: number) => T0 + k * DT
  const ptr = (id: number, x: number, y: number, tDown: number, k: number, state: 'down' | 'up', v = [0, 0]): Pointer =>
    ({ id, x, y, inside: state === 'down', down: state === 'down', up: state === 'up', tDown, tUp: state === 'up' ? tAt(k) : 0, vx: v[0], vy: v[1], pressure: state === 'down' ? .5 : 0 })

  let data: Record<string, number> = { ...p.defaults }, id = 3

  // frames 0 to 23: two fixed presses, a tap (down on 1, up on 3) and one held over the first break (down on 8, up on
  // 13), each kept a frame as `up`. As on the page, a press takes the control `pick()` finds under it (its hit pad,
  // round knobs), which is pressed while down and changes value by the same rules as the episodes below
  const presses = [
    { id: 1, x: Math.floor(cols / 2), y: Math.floor(rows / 2), down: 1, up: 3 },
    { id: 2, x: Math.floor(cols / 3), y: Math.floor(rows * 2 / 3), down: 8, up: 13 },
  ].map(q => {
    const key = pick(p.controls, q.x, q.y)
    return { ...q, c: p.controls?.find(c => c.key === key), start: undefined as DragStart | undefined }
  })
  for (let k = 0; k < BASE; k++) {
    const pointers: Pointer[] = []
    let pressed: string | undefined
    for (const q of presses) {
      if (k < q.down || k > q.up + 1) continue
      const down = k < q.up
      pointers.push(ptr(q.id, q.x, q.y, tAt(q.down), k, down ? 'down' : 'up'))
      if (!q.c) continue
      if (k === q.down) q.start = beginDrag(q.c, q.x, q.y, data)
      if (down) { data = { ...data, ...dragValue(q.c, q.start!, q) }; pressed = q.c.key }
      else if (k === q.up) data = { ...data, ...releaseValue(q.c) }
    }
    steps.push({ t: tAt(k), pointers, data: { ...data }, ...(pressed && { pressed, hover: pressed }), ...(k === BREAK && { brk: 'full' as const }) })
  }
  const push = (s: Omit<Step, 't'>) => steps.push({ t: tAt(steps.length), ...s, data: { ...s.data } })

  // held keys: one episode per data key (codes that share one, like W and ArrowUp, send the same frames)
  const keyed = [...new Set(Object.values(p.keys ?? {}))]
  if (keyed.length) for (const k of keyed) data[k] = 0
  for (const key of keyed) for (let j = 0; j < 6; j++) {
    data[key] = j >= 2 && j <= 4 ? 1 : 0
    push({ pointers: [], data, ...(j === 4 && { brk: 'light' as const }) })
  }

  // controls: a tap on the centre, then a press held over a break; drag controls move while held
  for (const c of p.controls ?? []) {
    const cx = c.box[0] + c.box[2] / 2, cy = c.box[1] + c.box[3] / 2, move = drags(c) ? 1.5 : 0
    const tap = id++, hold = id++
    let start = beginDrag(c, cx, cy, data)
    data = { ...data, ...dragValue(c, start, { x: cx, y: cy }) }
    push({ pointers: [ptr(tap, cx, cy, tAt(steps.length), steps.length, 'down')], data, pressed: c.key, hover: c.key })
    data = { ...data, ...releaseValue(c) }
    const tTap = tAt(steps.length - 1)
    push({ pointers: [ptr(tap, cx, cy, tTap, steps.length, 'up')], data })
    const tHold = tAt(steps.length)
    start = beginDrag(c, cx, cy, data)
    for (let j = 0; j < 3; j++) {
      const x = cx + j * move, y = cy - j * move * .7, v = j ? [move / DT, -move * .7 / DT] : [0, 0]
      data = { ...data, ...dragValue(c, start, { x, y }) }
      push({ pointers: [ptr(hold, x, y, tHold, steps.length, 'down', v)], data, pressed: c.key, hover: c.key, ...(j === 2 && { brk: 'light' as const }) })
    }
    data = { ...data, ...releaseValue(c) }
    push({ pointers: [ptr(hold, cx + 2 * move, cy - 1.4 * move, tHold, steps.length, 'up')], data })
  }
  return steps
}
