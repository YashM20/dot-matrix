/**
 * The input script of the card state check (#565, #570, scripts/verify/card-state.ts): one card's live frames as the
 * host would send them, with the breaks marked. It depends only on the card's declaration, never on what the card
 * draws, so both runs of the check get the same frames.
 *
 * - Frames 0 to 23: a tap at the centre (frames 1 to 3) and a press held over the first break (frames 8 to 13).
 * - Then one episode of 6 frames per held key and per control: a tap on the control's centre (frames 0 and 1), then a
 *   press held over a break (down on 2, the break after 3, up on 5). Drag controls (slider, knob, crank, xy and touch
 *   surfaces) move a few cells while held. A key is 1 from frame 2 to 4 and 0 after, as `useHeldKeys` sends it.
 * Control values change by the engine's own rules (`beginDrag`, `dragValue`, `releaseValue`), as the host applies them.
 */
import type { Control, Pointer } from '../../src/engine/context'
import { beginDrag, dragValue, releaseValue } from '../../src/engine/interaction/controls'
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

  // frames 0 to 23: the first check's two presses; the host marks the control under a held one pressed (a button reads 1)
  const base = { ...p.defaults }
  const press = (id: number, x: number, y: number, down: number, up: number, k: number) =>
    k < down || k > up + 1 ? [] : [ptr(id, x, y, tAt(down), k, k < up ? 'down' : 'up')]
  const controlAt = (x: number, y: number) => [...(p.controls ?? [])].reverse().find(({ box: [bx, by, bw, bh] }) => x >= bx && x < bx + bw && y >= by && y < by + bh)
  for (let k = 0; k < BASE; k++) {
    const pointers = [...press(1, Math.floor(cols / 2), Math.floor(rows / 2), 1, 3, k), ...press(2, Math.floor(cols / 3), Math.floor(rows * 2 / 3), 8, 13, k)]
    const held = pointers.find(q => q.down), c = held && controlAt(held.x, held.y)
    steps.push({ t: tAt(k), pointers, data: c?.kind === 'button' ? { ...base, [c.key]: 1 } : base, ...(c && { pressed: c.key, hover: c.key }), ...(k === BREAK && { brk: 'full' as const }) })
  }

  let data: Record<string, number> = { ...p.defaults }, id = 3
  const push = (s: Omit<Step, 't'>) => steps.push({ t: tAt(steps.length), ...s, data: { ...s.data } })

  // held keys: one episode per data key (codes that share one, like W and ArrowUp, send the same frames)
  const keyed = [...new Set(Object.values(p.keys ?? {}))]
  if (keyed.length) for (const k of keyed) data[k] = 0
  for (const key of keyed) for (let j = 0; j < 6; j++) {
    data[key] = j >= 2 && j <= 4 ? 1 : 0
    push({ pointers: [], data, ...(j === 3 && { brk: 'light' as const }) })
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
      push({ pointers: [ptr(hold, x, y, tHold, steps.length, 'down', v)], data, pressed: c.key, hover: c.key, ...(j === 1 && { brk: 'light' as const }) })
    }
    data = { ...data, ...releaseValue(c) }
    push({ pointers: [ptr(hold, cx + 2 * move, cy - 1.4 * move, tHold, steps.length, 'up')], data })
  }
  return steps
}
