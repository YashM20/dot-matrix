/**
 * Checks for the FRAMES board's rain window (#457, src/widgets/boards/frames*.ts):
 * - Determinism: the same t gives the same dots in any call order.
 * - The loop: t, t + 20 s and t + 3600 s give bit-equal dots (the wrap is seamless), every frame of a loop.
 * - The one red: every red dot sits on or near the traffic light (its disc, and the flipped points in drops round
 *   it), there is some red in every frame, and the red stays under 3 % of the dots.
 * - Wipe and heal: a drag clears fog (the FOG readout drops) and the frame heals back to the loop's own frame.
 * - Knock: a tap sends drops sliding and the glass heals back too; the arrow keys on the wiper wipe, Enter knocks.
 * - Focus draws a ring; reduced motion holds still, with its red.
 * - The look fixes of #467 (`./frames-look.ts`): the city's glow and red, the rain window's tower edges.
 * - The phone form of both cards (#467, `./frames-phone.ts`): opt-in only, a crop of the same frame, input in range.
 * - Frame time (warn-only), and no engine-specific Math in the frames files.
 * The night city's checks are in `./frames-city.ts`, the railway crossing's in `./frames-crossing.ts`.
 * Called from verify.ts (`framesChecks(assert)`); also alone: `pnpm exec tsx scripts/frames.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { framesRain, framesMarks, loopTime, resetFrames } from '../src/widgets/boards/frames'
import { P, RED_LIGHT, Y0, sway } from '../src/widgets/boards/frames-city'
import { detLint } from './lib/detLint'
import { cityChecks } from './frames-city'
import { crossingChecks } from './frames-crossing'
import { lookChecks } from './frames-look'
import { phoneChecks } from './frames-phone'

type Assert = (name: string, cond: boolean, detail?: string) => void
const card = withChrome(framesRain), pitch = framesRain.grid.pitch ?? 2.25, active = dot480.dotActive
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: framesRain.grid, ...extra, data: { ...framesRain.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(card(ctxOf(t, extra)), framesRain.grid, framesRain.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const fogOf = (t: number, extra: Partial<WidgetContext> = {}) => +(card(ctxOf(t, extra)).map(l => l.field.text ?? '').find(s => s.startsWith('FOG'))?.match(/\d+/)?.[0] ?? NaN)
const isRed = (x: DotInstance) => x.color === active && x.r > 0
/** Red dots this frame, and how many lie further than `reach` cells from the traffic light. */
function reds(d: DotInstance[], lt: number, reach = 24) {
  const rx = (RED_LIGHT.x + sway(2, lt)) * pitch, ry = (RED_LIGHT.y + Y0) * pitch, red = d.filter(isRed)
  return { n: red.length, far: red.filter(x => Math.hypot(x.x - rx, x.y - ry) > reach * pitch).length, share: red.length / d.length }
}
const pointer = (x: number, y: number, down: boolean, t: number, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown: t, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })

export async function framesChecks(assert: Assert): Promise<void> {
  resetFrames()
  // determinism, the loop, the red
  const times = Array.from({ length: P * 6 }, (_, f) => f / 6), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, red = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d), r = reds(d, loopTime(t))
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 1 === 0 && hash(frame(t + 180 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    if (!r.n || r.far || r.share > .03) { red++; if (bad.length < 3) bad.push(`t=${t} red ${r.n} far ${r.far} ${(r.share * 100).toFixed(1)}%`) }
  }
  assert('frames: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('frames: t, t + 20 s and t + 3600 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('frames: one red, the traffic light and the drops near it, in every frame, under 3 % of the dots', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('frames: the loop moves (runs, landings, sway)', new Set(first.values()).size > P * 5)

  // wipe: a drag across the middle clears fog, then heals back to the loop's frame
  resetFrames()
  const t0 = 4 * P + 3, before = fogOf(t0)
  for (let k = 0; k <= 20; k++) frame(t0 + k / 20, { pointers: [pointer(20 + k * 7, 60, true, t0)] })
  frame(t0 + 1.05)
  const wiped = fogOf(t0 + 1.5)
  assert('frames: a drag wipes the fog (the FOG readout drops)', wiped < before - 3, `${before}% → ${wiped}%`)
  const healed = t0 + 1 + 13
  assert('frames: the wipe heals back to the loop frame by 13 s', hash(frame(healed)) === first.get(Math.round(loopTime(healed) * 6) / 6), `t=${healed}`)

  // knock: a tap sends drops sliding, the glass heals back
  resetFrames()
  const t1 = 6 * P + 2, plain = hash(frame(t1 + .6))
  frame(t1, { pointers: [pointer(96, 50, true, t1)] })
  frame(t1 + .1, { pointers: [{ ...pointer(96, 50, false, t1), up: true }] })
  const knocked = framesMarks.knocks.length, after = frame(t1 + .6)
  assert('frames: a tap knocks drops loose', knocked >= 1 && hash(after) !== plain, `${knocked} runs`)
  assert('frames: one red near the light with a knock running', reds(after, loopTime(t1 + .6)).far === 0)
  const back = t1 + 22
  assert('frames: the glass heals back after a knock', hash(frame(back)) === first.get(Math.round(loopTime(back) * 6) / 6) && framesMarks.knocks.length === 0)

  // keys: the wiper wipes as it moves; Enter on the glass knocks
  resetFrames()
  const t2 = 8 * P + 1, k0 = fogOf(t2, { focus: 'wx' })
  for (let k = 0; k <= 30; k++) frame(t2 + k / 30, { focus: 'wx', data: { wx: .2 + k * .02, wy: .5 } })
  assert('frames: the arrow keys move the wiper and it wipes', fogOf(t2 + 1.2, { focus: 'wx', data: { wx: .8, wy: .5 } }) < k0 - 2)
  frame(t2 + 2, { focus: 'knock', data: { knock: 1 } }); frame(t2 + 2.1, { focus: 'knock' })
  assert('frames: Enter on the glass knocks drops loose', framesMarks.knocks.length >= 1)
  resetFrames()
  /** The focus ring's dots: idle sites a touch bigger than a card dot (1.3 × the dot). */
  const ring = (d: DotInstance[]) => d.filter(x => x.color === dot480.dotIdle && Math.abs(x.r - 1.3 * framesRain.style.sizeMax) < .01).length
  assert('frames: focus draws a ring (wiper and glass)', ring(frame(30, { focus: 'wx' })) > ring(frame(30)) + 8 && ring(frame(30, { focus: 'knock' })) > ring(frame(30)) + 40)

  // reduced motion: a settled frame
  resetFrames()
  const still = (t: number) => frame(t, { reducedMotion: true })
  assert('frames: reduced motion holds still, with its red', hash(still(3)) === hash(still(17)) && reds(still(9), 7.25).n > 0)

  // frame time (warn-only)
  resetFrames()
  const ms: number[] = []
  for (let f = 0; f < 60; f++) { const a = performance.now(); frame(200 + f / 20); ms.push(performance.now() - a) }
  ms.sort((a, b) => a - b)
  // a timing check: it warns over budget and fails only with DOT_TIMING=strict (scripts/lib/check.ts)
  assert('frames: median frame ≤ 14 ms (budget)', ms[30] <= 14, `${ms[30].toFixed(1)} ms`)

  await cityChecks(assert)
  crossingChecks(assert)
  lookChecks(assert)
  await phoneChecks(assert)

  const det = detLint(['src/widgets/boards/frames'])
  assert('det: no engine-specific Math in the frames board', !det.violations.length && det.scanned.length >= 12, det.violations.map(x => `${x.file}:${x.line} ${x.rule}`).join('; ') + ` (${det.scanned.length} scanned)`)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('frames')
  await framesChecks(assert)
  done()
}
