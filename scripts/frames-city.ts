/**
 * Checks for the FRAMES board's night city (#468, src/widgets/boards/frames-night*.ts), run by `./frames.ts`:
 * - Determinism: the same t gives the same dots in any call order.
 * - The loop: t, t + 24 s and t + 3600 s give bit-equal dots, every frame of a loop.
 * - The red: there is red in every frame, generous but capped (8 to 18 % of the lit dots on average, never over
 *   20 %, so white and grey still carry the picture), the lighter-red look shows about half as much,
 *   and the tallest tower's warning light is on at the still frame and off between its flashes.
 * - Pan: a drag moves the city like the keys' pan does (same frame), and nearer planes move further than far ones.
 * - Tap: a tap on a tower switches its windows off floor by floor (the LIT readout drops), a second tap lights it
 *   back up to the loop's own frame; Enter on the city switches the picked tower.
 * - Focus draws a ring; reduced motion holds still; frame time (warn-only).
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { STILL, citySwitches, cityLoop, framesCity, resetCity } from '../src/widgets/boards/frames-night-card'
import { LANDMARK, LOOK, P, pickable } from '../src/widgets/boards/frames-night'
import { Y0 } from '../src/widgets/boards/frames-skyline'

type Assert = (name: string, cond: boolean, detail?: string) => void
const card = withChrome(framesCity), pitch = framesCity.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: framesCity.grid, ...extra, data: { ...framesCity.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(card(ctxOf(t, extra)), framesCity.grid, framesCity.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const litOf = (t: number, extra: Partial<WidgetContext> = {}) => +(card(ctxOf(t, extra)).map(l => l.field.text ?? '').find(s => s.startsWith('LIT'))?.match(/\d+/)?.[0] ?? NaN)
const isRed = (x: DotInstance) => x.r > 0 && (x.color === dot480.dotActive || x.color === dot480.dotActiveDim)
/** Red dots within 3 cells of the tallest tower's spire tip, at pan offset `dx` (card px). */
const tipReds = (d: DotInstance[], dx = 0) => d.filter(x => isRed(x) && Math.abs(x.x - (LANDMARK.tip[0] + .5) * pitch - dx) < 3 * pitch && Math.abs(x.y - (LANDMARK.tip[1] + Y0 + .5) * pitch) < 3 * pitch)
const meanX = (d: DotInstance[]) => d.reduce((a, x) => a + x.x, 0) / Math.max(1, d.length)
const pointer = (x: number, y: number, down: boolean, t: number, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown: t, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })
function tap(x: number, y: number, t: number) {
  frame(t, { pointers: [pointer(x, y, true, t)] })
  frame(t + .1, { pointers: [{ ...pointer(x, y, false, t), up: true }] })
}

export async function cityChecks(assert: Assert): Promise<void> {
  resetCity()
  // determinism, the loop, the red
  const times = Array.from({ length: P * 4 }, (_, f) => f / 4), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, red = 0, share = 0, mean = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d), lit = d.filter(x => x.r > 0), reds = lit.filter(isRed).length
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 2 === 0 && hash(frame(t + 150 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    if (!reds) { red++; if (bad.length < 3) bad.push(`t=${t} no red`) }
    share = Math.max(share, reds / lit.length); mean += reds / lit.length / times.length
  }
  assert('city: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('city: t, t + 24 s and t + 3600 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('city: the loop moves (windows, traffic, the train, beacons)', new Set(first.values()).size > P * 3.5)
  assert('city: red in every frame, 8 to 18 % of the lit dots on average and never over 20 %', red === 0 && mean > .08 && mean < .18 && share < .2, `${red} frames without; mean ${(mean * 100).toFixed(1)} %, at most ${(share * 100).toFixed(1)} %`)
  // the lighter-red look: about half the red
  LOOK.red = .5
  let half = 0
  for (const t of times.filter((_, i) => i % 4 === 0)) { const lit = frame(t).filter(x => x.r > 0); half += lit.filter(isRed).length / lit.length / (times.length / 4) }
  LOOK.red = 1
  assert('city: the lighter-red look shows about half the red', half / mean > .35 && half / mean < .7, `${(half * 100).toFixed(1)} % vs ${(mean * 100).toFixed(1)} %`)
  assert('city: the tallest tower\'s red light is on at the still frame and off between flashes', tipReds(frame(STILL)).length >= 3 && tipReds(frame(.5)).length === 0)

  // pan: a drag of 14 cells equals the keys' pan of 0.5 (14 cells), and the planes move by depth
  resetCity()
  const t0 = 3 * P + 5.25
  for (let k = 0; k <= 14; k++) frame(t0 - 1 + k / 20, { pointers: [pointer(60 + k, 60, true, t0 - 1)] })
  const dragged = hash(frame(t0, { pointers: [pointer(74, 60, true, t0 - 1)] }))
  resetCity()
  assert('city: a drag pans the city like the keys do', dragged === hash(frame(t0, { data: { pan: .5 } })))
  resetCity()
  const still = (extra: Partial<WidgetContext> = {}) => frame(30, { reducedMotion: true, ...extra })
  /** The near towers' big window dots, and the share of them found again `cells` to the right after the pan. */
  const big = (d: DotInstance[]) => d.filter(x => x.r > 1.2 && x.color === dot480.value), key = (x: number, y: number) => `${Math.round(x / pitch)},${Math.round(y / pitch)}`
  const a = still(), b = still({ data: { pan: .5 } }), moved = new Set(big(b).map(x => key(x.x, x.y)))
  const found = (cells: number) => { const s = big(a).filter(x => x.x + cells * pitch < 190 * pitch); return s.filter(x => moved.has(key(x.x + cells * pitch, x.y))).length / Math.max(1, s.length) }
  const tipShift = (meanX(tipReds(b, 8 * pitch)) - meanX(tipReds(a))) / pitch
  assert('city: nearer planes pan further (near towers 14 cells, the tallest tower 8)', found(14) > .9 && Math.abs(tipShift - 8) < 1, `near ${(found(14) * 100).toFixed(0)} % found, tower ${tipShift.toFixed(1)}`)

  // a drag past the end of the pan, then back one cell: the city moves at once (no hidden overshoot)
  resetCity()
  const t3 = 7 * P + 1
  for (let k = 0; k <= 60; k++) frame(t3 + k / 30, { pointers: [pointer(20 + k, 60, true, t3)] })
  const atEnd = hash(frame(t3 + 2.05, { pointers: [pointer(80, 60, true, t3)] }))
  assert('city: turning back after a drag past the end moves the city at once', hash(frame(t3 + 2.05, { pointers: [pointer(77, 60, true, t3)] })) !== atEnd)
  // the ring of a tower panned off the edge stays on the grid
  resetCity()
  const edge = frame(30, { focus: 'pick', data: { pick: pickable.length - 1, pan: 1 } }).filter(x => x.color === dot480.dotIdle && Math.abs(x.r - 1.3 * framesCity.style.sizeMax) < .01)
  assert('city: the ring of the picked tower stays on the grid when the tower is panned off it', edge.length > 8 && edge.every(x => x.x > 0 && x.x < framesCity.grid.cols * pitch))
  // a tap lands on the tower where it is painted, drift included: at t = 6 the near planes sit 2 cells right
  resetCity()
  tap(21, 60 + Y0, 6 * P + 6)
  assert('city: a tap hits the tower where it is painted (with the drift)', !!citySwitches.get(`2:${pickable[0][1]}`)?.dark && pickable[0][0] === 2)

  // tap: a tower goes dark floor by floor, a second tap lights it again
  resetCity()
  const t1 = 5 * P + 2, x = LANDMARK.x0 + LANDMARK.w / 2, y = 50 + Y0, plain = litOf(t1 + 2)
  tap(x, y, t1)
  const dark = litOf(t1 + 2), sw = citySwitches.get(`1:${LANDMARK.id}`)
  assert('city: a tap on a tower switches its windows off (LIT drops)', !!sw?.dark && dark < plain - 1, `${plain}% → ${dark}%`)
  tap(x, y, t1 + 3)
  const back = t1 + 6
  assert('city: a second tap lights it again, back to the loop frame', hash(frame(back)) === first.get(Math.round(cityLoop(back) * 4) / 4))

  // keys: Enter on the city switches the picked tower; focus rings
  resetCity()
  const pick = pickable.findIndex(([d, id]) => d === 1 && id === LANDMARK.id)
  frame(t1, { focus: 'light', data: { pick, light: 1 } }); frame(t1 + .1, { focus: 'light', data: { pick } })
  assert('city: Enter on the city switches the picked tower', !!citySwitches.get(`1:${LANDMARK.id}`)?.dark)
  resetCity()
  const ring = (d: DotInstance[]) => d.filter(x => x.color === dot480.dotIdle && Math.abs(x.r - 1.3 * framesCity.style.sizeMax) < .01).length
  assert('city: focus draws a ring (the skyline, the picked tower)', ring(frame(30, { focus: 'pan' })) > ring(frame(30)) + 40 && ring(frame(30, { focus: 'pick', data: { pick } })) > ring(frame(30)) + 8)

  // reduced motion: a still frame, with its red
  resetCity()
  assert('city: reduced motion holds still, with the red light on', hash(still()) === hash(frame(47, { reducedMotion: true })) && tipReds(still()).length >= 3)

  // frame time (warn-only)
  resetCity()
  const ms: number[] = []
  for (let f = 0; f < 60; f++) { const t = performance.now(); frame(200 + f / 15); ms.push(performance.now() - t) }
  ms.sort((p, q) => p - q)
  // a timing check: it warns over budget and fails only with DOT_TIMING=strict (scripts/lib/check.ts)
  assert('city: median frame ≤ 14 ms (budget)', ms[30] <= 14, `${ms[30].toFixed(1)} ms`)
  resetCity()
}
