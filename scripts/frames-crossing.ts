/**
 * Checks for the FRAMES board's summer railway crossing (#458, src/widgets/boards/frames-crossing*.ts), run by
 * `./frames.ts`:
 * - Determinism: the same t gives the same dots in any call order.
 * - The loop: t, t + 24 s and t + 3600 s give bit-equal dots, every frame of a loop; the loop moves.
 * - The one red: never more than one red dot, on a lamp; one in every frame the lamps flash, none when quiet.
 * - The cloud: tops brighter than the bellies at noon; at dusk the rims glow over a dark body; it towers (its top in the
 *   frame near the top, the middle of the sky filled).
 * - The still: the ground off the road is calm (no stray dot alone, under 2000 marks; it had about 3200 with 20
 *   strays); the road below the track has a surface (an even dither, not a dark hole in the fields), at noon and at
 *   dusk; the raised barrier leans off its pivot like an arm instead of standing up like a second post. The loop has
 *   no cloud shadow: the quiet part of the loop is one still frame.
 * - Call: a tap on a quiet crossing calls a train (lamps, barrier, the train), a tap during a crossing does nothing,
 *   and the card comes back to the loop's own frame once the call and the loop's held-back train are over. Space on
 *   the crossing calls one too.
 * - Light: a sideways drag moves toward dusk like the keys do (same frame, the readout says 15:30 halfway), and
 *   turning back after a drag past the end moves the light at once.
 * - Reduced motion: a still with no red; a tap there runs the host's clock for one train (`playing`), then a still.
 * - Phone: a tap on the phone form calls the train; the drag moves the light by the phone's width; a form switch
 *   keeps the light and a clock restart resets it.
 * - Focus draws a ring; frame time (warn-only).
 * Also alone: `pnpm exec tsx scripts/frames-crossing.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { atWidth, withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { BASE, CR, LAMPS, LIFT, P, PIVOT, RAIL_N, ROAD_X, SEQ, cloud, crossingAt, loopSeq, roadHalf } from '../src/widgets/boards/frames-crossing'
import { crossLoop, crossingCall, crossingPlaying, framesCrossing, resetCrossing } from '../src/widgets/boards/frames-crossing-card'
import { W, Y0 } from '../src/widgets/boards/frames-skyline'

type Assert = (name: string, cond: boolean, detail?: string) => void
const pitch = framesCrossing.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (p: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
const frameOf = (p: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(withChrome(p)(ctxOf(p, t, extra)), p.grid, p.style, dot480)
const frame = (t: number, extra: Partial<WidgetContext> = {}) => frameOf(framesCrossing, t, extra)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const clockOf = (t: number, extra: Partial<WidgetContext> = {}) => withChrome(framesCrossing)(ctxOf(framesCrossing, t, extra)).map(l => l.field.text ?? '').find(s => /^\d+:\d\d$/.test(s))
const reds = (d: DotInstance[]) => d.filter(x => x.r > 0 && (x.color === dot480.dotActive || x.color === dot480.dotActiveDim))
/** Is the red dot on one of the lamps (within a cell)? */
const onLamp = (x: DotInstance) => LAMPS.some(([lx, ly]) => Math.abs(x.x / pitch - lx) < 1.2 && Math.abs(x.y / pitch - ly - Y0) < 1.2)
/** The train's head light: a big white dot on the nose (the only big `value` site). */
const head = (d: DotInstance[]) => d.some(x => x.color === dot480.value && x.r > 1.4 * framesCrossing.style.sizeMax)
const pointer = (x: number, y: number, down: boolean, t: number, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown: t, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })
function tap(p: WidgetPreset, x: number, y: number, t: number, extra: Partial<WidgetContext> = {}) {
  frameOf(p, t, { ...extra, pointers: [pointer(x, y, true, t)] })
  frameOf(p, t + .1, { ...extra, pointers: [{ ...pointer(x, y, false, t), up: true }] })
}

export function crossingChecks(assert: Assert): void {
  resetCrossing()
  // determinism, the loop, the red
  const times = Array.from({ length: P * 4 }, (_, f) => f / 4), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, red = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d), r = reds(d), flashing = loopSeq(crossLoop(t)) < 12.5
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 2 === 0 && hash(frame(t + 150 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    if (r.length !== (flashing ? 1 : 0) || !r.every(onLamp) || r.some(x => x.color !== dot480.dotActive)) { red++; if (bad.length < 3) bad.push(`t=${t} ${r.length} red`) }
  }
  assert('crossing: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('crossing: t, t + 24 s and t + 3600 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('crossing: one red dot on a lamp while the lamps flash, none when quiet, never more', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('crossing: the lamps take turns', reds(frame(1.3))[0]?.x !== reds(frame(1.9))[0]?.x)
  assert('crossing: the loop moves (lamps, barrier, train) and holds still when quiet', new Set(first.values()).size > SEQ * 4 * .5 && new Set(first.values()).size < SEQ * 4 + 4, `${new Set(first.values()).size} distinct`)
  assert('crossing: the loop\'s train passes (its head light) and the timeline ends quiet', head(frame(5.5)) && !head(frame(18)) && crossingAt(SEQ).s < 0)

  // the cloud: tops bright and bellies mid at noon; at dusk the rims glow over a dark body
  let top = 0, nt = 0, low = 0, nl = 0, rim = 0, nr = 0, body = 0, nb = 0
  for (let y = 1; y < CR - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x
    if (cloud.cover[i] < 1) continue
    // the sun sits low on the left behind the cloud: its rim is the edge facing up or left; the body lies 4 cells in
    const rimCell = !cloud.cover[i - 1] || !cloud.cover[i - W]
    let deep = true
    for (let k = -4; k <= 4 && deep; k++) if (!cloud.cover[i + k] || !cloud.cover[Math.max(0, Math.min(W * CR - 1, i + k * W))]) deep = false
    if (y < 20) { top += cloud.noon[i]; nt++ } else if (y > CR - 8) { low += cloud.noon[i]; nl++ }
    if (rimCell) { rim += cloud.dusk[i]; nr++ } else if (deep) { body += cloud.dusk[i]; nb++ }
  }
  top /= nt; low /= nl; rim /= nr; body /= nb
  assert('crossing: at noon the cloud\'s tops are brighter than its belly', top > low + .2, `tops ${top.toFixed(2)}, belly ${low.toFixed(2)}`)
  assert('crossing: at dusk the cloud is rim-lit (its edge glows over a dark body)', rim > 1.6 * body && body < .45, `rim ${rim.toFixed(2)}, body ${body.toFixed(2)}`)
  // a tower, not a low band: its top within the frame's first rows (not cut by the edge), the middle third of the sky over the base mostly cloud
  let topRow = -1, middle = 0
  for (let y = 0; y < BASE && topRow < 0; y++) for (let x = 0; x < W; x++) if (cloud.cover[y * W + x] === 1) { topRow = y; break }
  for (let y = 0; y < BASE; y++) for (let x = 64; x < 128; x++) if (cloud.cover[y * W + x]) middle++
  assert('crossing: the cloud towers (its top in the frame near the top, the middle of the sky filled)', topRow >= 1 && topRow <= 6 && middle > .55 * 64 * BASE, `top row ${topRow}, ${(100 * middle / (64 * BASE)).toFixed(0)} % of the middle`)

  // the still: a calm ground (below the trees), and the raised barrier leaning like an arm (a row below the horizon, clear of the trees)
  resetCrossing()
  const quiet = frame(0, { reducedMotion: true }).filter(d => d.r > 0).map(d => [Math.floor(d.x / pitch), Math.floor(d.y / pitch) - Y0])
  const cells = new Set(quiet.map(([x, y]) => y * W + x)), ground = quiet.filter(([x, y]) => y >= 65 && Math.abs(x + .5 - ROAD_X) >= roadHalf(y))
  const alone = ground.filter(([x, y]) => { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if ((i || j) && cells.has((y + j) * W + x + i)) return false; return true }).length
  const row = PIVOT[1] - 15, armX = Math.round(PIVOT[0] + 15 / Math.tan(LIFT)), onRow = quiet.filter(([, y]) => y === row).map(([x]) => x)
  for (const dusk of [0, 1]) {
    resetCrossing()
    const lit = new Set(frame(0, { reducedMotion: true, data: { dusk } }).filter(d => d.r > 0).map(d => (Math.floor(d.y / pitch) - Y0) * W + Math.floor(d.x / pitch)))
    let n = 0, on = 0
    for (let y = RAIL_N + 3; y < 98; y++) for (let x = 0; x < W; x++) if (Math.abs(x + .5 - ROAD_X) < roadHalf(y) - 3) { n++; if (lit.has(y * W + x)) on++ }
    assert(`crossing: the road has a surface at ${dusk ? 'dusk' : 'noon'} (not a dark hole in the fields)`, on > .4 * n, `${on} of ${n} road cells lit`)
  }
  assert('crossing: the ground is calm (no stray dot alone, a few deliberate marks)', alone === 0 && ground.length < 2000, `${alone} alone, ${ground.length} marks`)
  assert('crossing: the raised barrier leans off its pivot like an arm (not a post over it)', onRow.some(x => Math.abs(x - armX) <= 1) && !onRow.some(x => Math.abs(x - PIVOT[0]) <= 1), `row ${row}: ${onRow.filter(x => Math.abs(x - PIVOT[0]) < 14).join(' ')}`)

  // call: a tap on a quiet crossing calls a train; the loop's own train waits; then the loop's frame comes back
  resetCrossing()
  const t0 = 5 * P + 17
  frame(t0 - .25)
  tap(framesCrossing, 96, 60, t0)
  const called = crossingCall().call
  const mid = frame(t0 + 7.1)
  assert('crossing: a tap on a quiet crossing calls a train', called !== null && Math.abs(called - t0 - .1) < 1e-9 && head(mid) && reds(mid).length === 1, `call ${called}`)
  assert('crossing: the barrier is down while the called train passes', hash(mid) !== first.get(crossLoop(t0 + 7.1)))
  // the loop's own train would start at loop time 23 (6 s in): it waits for the next loop
  assert('crossing: the loop\'s own train waits while a called one runs', !head(frame(t0 + 6 + 7.5)) || hash(frame(t0 + 6 + 7.5)) !== first.get(crossLoop(t0 + 13.5)))
  const back = t0 + 21
  assert('crossing: after a call the card is back on the loop\'s own frame', hash(frame(back)) === first.get(crossLoop(back)), `t=${back}`)
  resetCrossing()
  tap(framesCrossing, 96, 60, 3 * P + 2)
  assert('crossing: a tap during a crossing calls nothing', crossingCall().call === null)
  resetCrossing()
  frame(t0, { focus: 'call', data: { call: 1 } }); frame(t0 + .1, { focus: 'call' })
  assert('crossing: Space on the crossing calls a train', crossingCall().call === t0)
  resetCrossing()

  // light: a drag of half the card is the keys' dusk of .5; the readout shows the hour
  const t1 = 7 * P + 15
  for (let k = 0; k <= 24; k++) frame(t1 - 1 + k / 30, { pointers: [pointer(40 + k * 4, 60, true, t1 - 1)] })
  const dragged = hash(frame(t1, { pointers: [pointer(136, 60, true, t1 - 1)] }))
  resetCrossing()
  assert('crossing: a sideways drag moves the light like the keys do', dragged === hash(frame(t1, { data: { dusk: .5 } })) && clockOf(t1, { data: { dusk: .5 } }) === '15:30', `${clockOf(t1, { data: { dusk: .5 } })}`)
  assert('crossing: the readout runs from 12:00 at noon to 19:00 at dusk', clockOf(t1) === '12:00' && clockOf(t1, { data: { dusk: 1 } }) === '19:00')
  resetCrossing()
  for (let k = 0; k <= 60; k++) frame(t1 + k / 30, { pointers: [pointer(10 + k * 4, 60, true, t1)] })
  const atEnd = hash(frame(t1 + 2.05, { pointers: [pointer(250, 60, true, t1)] }))
  assert('crossing: turning back after a drag past dusk moves the light at once', hash(frame(t1 + 2.05, { pointers: [pointer(244, 60, true, t1)] })) !== atEnd)
  resetCrossing()

  // reduced motion: a still; a tap runs the host's clock for one train, then the card is a still again
  const still = (extra: Partial<WidgetContext> = {}) => frame(0, { reducedMotion: true, ...extra })
  const rest = hash(still())
  assert('crossing: reduced motion holds a quiet still (no red, no train)', rest === hash(frame(0, { reducedMotion: true })) && !reds(still()).length && !head(still()) && !crossingPlaying())
  tap(framesCrossing, 96, 60, 0, { reducedMotion: true })
  const waiting = crossingPlaying()
  const clocked = (t: number) => frame(t, { reducedMotion: true, playing: true })
  clocked(500)
  const run = clocked(507.1)
  assert('crossing: a tap in the still calls a train on the host\'s clock (`playing`)', waiting && crossingCall().call === 500 && head(run) && reds(run).length === 1)
  clocked(514.5)
  assert('crossing: after the train the card is a still again', !crossingPlaying() && hash(still()) === rest)
  resetCrossing()
  // a still is sampled only on a change: the press may show as a touch that is then gone, or as the button's value
  still({ pointers: [pointer(96, 60, true, 0)] }); still()
  const vanished = crossingPlaying()
  resetCrossing()
  still({ data: { call: 1 } }); still()
  assert('crossing: in a still, a touch gone without its lift or the button\'s value calls a train', vanished && crossingPlaying())
  resetCrossing()

  // phone: the same input on the crop
  const phone = atWidth(framesCrossing, 390)
  tap(phone, 60, 60, t0, {})
  assert('crossing: a tap on the phone form calls a train', crossingCall().call !== null)
  resetCrossing()
  for (let k = 0; k <= 18; k++) frameOf(phone, t1 - 1 + k / 30, { pointers: [pointer(30 + k * 4, 60, true, t1 - 1)] })
  assert('crossing: on the phone a drag of half the card is half the way to dusk', Math.abs(crossingCall().drag - 72 / 144) < .01, `${crossingCall().drag}`)
  // switching forms reprobes the new form's first frame at t = 0: the light survives it, and a real restart clears it
  framesCrossing.layers(ctxOf(framesCrossing, 0, { frame: 0 }))
  frameOf(phone, t1 + 1)
  const kept = crossingCall().drag
  frameOf(phone, .1); frameOf(phone, .2)
  assert('crossing: a form switch keeps the light; a clock restart resets it', kept > .4 && crossingCall().drag === 0, `${kept} kept, ${crossingCall().drag} after restart`)
  resetCrossing()

  // focus rings
  const ring = (d: DotInstance[]) => d.filter(x => x.color === dot480.dotIdle && Math.abs(x.r - 1.3 * framesCrossing.style.sizeMax) < .01).length
  assert('crossing: focus draws a ring (the light, the crossing)', ring(frame(30, { focus: 'dusk' })) > ring(frame(30)) + 40 && ring(frame(30, { focus: 'call' })) > ring(frame(30)) + 12)
  resetCrossing()

  // frame time (warn-only): the card's own work for a frame with the train (the still part cached), and the whole frame
  const ms: number[] = []
  frame(200)
  const whole: number[] = []
  for (let f = 0; f < 60; f++) {
    const t = 2 * P + 6 + f / 15, a = performance.now()
    withChrome(framesCrossing)(ctxOf(framesCrossing, t)); ms.push(performance.now() - a)
    const b = performance.now(); frame(t); whole.push(performance.now() - b)
  }
  whole.sort((a, b) => a - b)
  ms.sort((a, b) => a - b)
  // a timing check: it warns over budget and fails only with DOT_TIMING=strict (scripts/lib/check.ts)
  assert('crossing: median card frame ≤ 4 ms (budget)', ms[30] <= 4, `${ms[30].toFixed(1)} ms; with the sampler ${whole[30].toFixed(1)} ms`)
  resetCrossing()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('frames-crossing')
  crossingChecks(assert)
  done()
}
