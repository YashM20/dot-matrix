/**
 * Materials checks, ferro group (scripts/materials.ts `--only ferro`): the ferrofluid on `/workshop/` (#916,
 * src/widgets/boards/workshop-ferro*.ts).
 * - The physics: below the critical field the surface only swells (one hump, no spikes); past it spikes stand on a
 *   hexagonal lattice at the fixed spacing (six neighbours each, tips that far apart), taller and more of them as the
 *   field grows; each leans outward along its field line; the pool keeps its volume in every pose (crown, slosh) and
 *   never runs dry.
 * - The loop: a pure function of t that closes on itself, the red only while its magnet is on, the slosh gone by the
 *   loop's end.
 * - Input: a hold switches the magnet on under the finger and the crown grows there; a drag moves it; letting go drops
 *   the field and the slosh runs; the visitor's card glides back to the loop. A tap over before a frame saw it down
 *   still counts, and so does the first tap on a frame drawn here when only the worker drew before. Space held on the
 *   magnet switches it on, the arrows move it by the pad's change. Reduced motion: a still of a full crown, input in
 *   steps. A pure draw changes nothing.
 * - The worker: its copy (with `WorkerGlobalScope`, reading no input) draws the loop the main thread draws.
 * - Frame time: layers + sample ≤ 4 ms (median, warm, × load), and a held, dragged magnet too.
 * Also alone: `node_modules/.bin/tsx scripts/materials.ts --only ferro`.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { Pointer } from '../../src/engine/context'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
import { matFerro as card, ferroHooks as H } from '../../src/widgets/boards/workshop-ferro'
import { BOX, BOX_W, FERRO, LOOP, LOOP_S, STILL, heightField, isLiquid, loopPose, siteNear, spikeAt, type Pose } from '../../src/widgets/boards/workshop-ferro-model'
import { fmtLoaded, medianLoaded } from '../lib/load'
import { type Assert, type MaterialsOptions, atClock } from './util'

const draw = withChrome(card)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const dots = (t: number, extra: Partial<WidgetContext> = {}) => atClock(() => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480))
const key = (t: number, extra: Partial<WidgetContext> = {}) => dots(t, extra).map(d => `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.r.toFixed(3)},${d.opacity.toFixed(3)},${d.color}`).join(';')
const reds = (t: number, extra: Partial<WidgetContext> = {}) => dots(t, extra).filter(d => d.color === dot480.dotActive && d.r > 0 && d.opacity > 0).length
const finger = (x: number, y: number, down: boolean, extra: Partial<Pointer> = {}): Pointer => ({ id: 7, x, y, inside: true, down, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: down ? .5 : 0, ...extra })
const pose = (field: number, extra: Partial<Pose> = {}): Pose => ({ mx: FERRO.cx, my: FERRO.cy, field, since: -1, drop: 0, sx: FERRO.cx, sy: FERRO.cy, ...extra })

/** Strict local maxima of the height field (3 × 3), at least `rise` over their ring, away from the dish wall: the spike tips. */
function tips(p: Pose, rise = .4): [number, number][] {
  const { h } = heightField(p), out: [number, number][] = []
  for (let y = BOX[1] + 2; y <= BOX[3] - 2; y++) for (let x = BOX[0] + 2; x <= BOX[2] - 2; x++) {
    if (Math.hypot(x - FERRO.cx, y - FERRO.cy) > FERRO.liquid - 8) continue
    const o = (y - BOX[1]) * BOX_W + (x - BOX[0]), v = h[o]
    let top = true, ring = Infinity
    for (let dy = -2; dy <= 2 && top; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!dx && !dy) continue
      const w = h[o + dy * BOX_W + dx]
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && w >= v) { top = false; break }
      if (Math.abs(dx) === 2 || Math.abs(dy) === 2) ring = Math.min(ring, w)
    }
    if (top && v - ring >= rise) out.push([x, y])
  }
  return out
}

function physicsChecks(assert: Assert) {
  const F = FERRO
  // the threshold: under it one hump (the swell), over it a crown
  const under = tips(pose(F.crit - .03), .05), over = tips(pose(F.crit + .12)), full = tips(pose(1))
  assert('ferro: below the critical field the surface only swells (one hump, no spikes); past it spikes stand up, more as the field grows',
    under.length <= 1 && over.length >= 1 && full.length >= 19 && full.length > over.length, `tips ${under.length} / ${over.length} / ${full.length}`)
  const heights = [.5, .6, .7, .8, .9, 1].map(b => spikeAt(F.cx, F.cy, pose(b)).h)
  assert('ferro: the spike over the pole grows with the field (0 at the critical field)', spikeAt(F.cx, F.cy, pose(F.crit)).h === 0 && heights.every((h, i) => i === 0 || h > heights[i - 1]), heights.map(h => h.toFixed(2)).join(' '))
  // the spacing: lattice sites have six neighbours at the spacing; the crown's tips near the pole sit that far apart
  const L = F.spacing, s0 = siteNear(F.cx + 3, F.cy - 2, F.cx, F.cy)
  const ring = Array.from({ length: 6 }, (_, k) => siteNear(s0[0] + L * Math.cos(k * Math.PI / 3), s0[1] + L * Math.sin(k * Math.PI / 3), F.cx, F.cy))
  const hex = ring.every(([x, y]) => Math.abs(Math.hypot(x - s0[0], y - s0[1]) - L) < 1e-9) && new Set(ring.map(p => p.join())).size === 6
  const near = full.filter(([x, y]) => Math.hypot(x - F.cx, y - F.cy) < 1.6 * L)
  const gaps = near.map(([x, y]) => Math.min(...full.filter(q => q[0] !== x || q[1] !== y).map(([u, v]) => Math.hypot(u - x, v - y))))
  const six = near.filter(([x, y]) => full.filter(([u, v]) => { const d = Math.hypot(u - x, v - y); return d > 0 && d < 1.25 * L }).length === 6).length
  assert('ferro: spikes stand on a hexagonal lattice at the fixed spacing (sites six to a ring; the crown\'s middle tips one spacing apart, six round each)',
    hex && near.length >= 5 && gaps.every(g => Math.abs(g - L) <= 1.5) && six >= near.length - 2, `${near.length} middle tips, gaps ${gaps.map(g => g.toFixed(1)).join(' ')}, ${six} with six`)
  // the lean: outward along the field line, more the farther out
  const leanOk = [[1, 0], [0, 1], [-1, -1]].every(([ux, uy]) => {
    const a = siteNear(F.cx + ux * L, F.cy + uy * L, F.cx, F.cy), b = siteNear(F.cx + ux * 2 * L, F.cy + uy * 2 * L, F.cx, F.cy)
    const la = spikeAt(a[0], a[1], pose(1)), lb = spikeAt(b[0], b[1], pose(1))
    return la.lx * (a[0] - F.cx) + la.ly * (a[1] - F.cy) > 0 && Math.hypot(lb.lx, lb.ly) > Math.hypot(la.lx, la.ly) * .9
  })
  assert('ferro: each spike leans outward along its field line, the outer ones more', leanOk && spikeAt(F.cx, F.cy, pose(1)).lx === 0)
  // the volume: the same in every pose, and the pool never runs dry
  let worst = 0, dry = Infinity, n = 0
  for (const p of [pose(0), pose(F.crit - .05), pose(.7), pose(1, { mx: F.cx + 20, my: F.cy - 9 }), pose(.2, { since: .4, drop: 1 }), pose(0, { since: 1.3, drop: .8, sx: 60, sy: 80 }), STILL]) {
    const { h } = heightField(p)
    let sum = 0
    n = 0
    for (let y = BOX[1], o = 0; y <= BOX[3]; y++) for (let x = BOX[0]; x <= BOX[2]; x++, o++) if (isLiquid(x, y)) { sum += h[o] - F.depth0; n++; dry = Math.min(dry, h[o]) }
    worst = Math.max(worst, Math.abs(sum) / n)
  }
  assert('ferro: the pool keeps its volume in every pose (crown, moved magnet, slosh) and never runs dry', worst < 1e-4 && dry > .5, `mean level change ${worst.toExponential(1)} cells over ${n} cells, lowest ${dry.toFixed(2)}`)
}

function loopChecks(assert: Assert) {
  H.resetFerro()
  const ts = [0, 1.7, 4.4, 8.2, 11.9]
  const a = ts.map(t => key(t)), b = [...ts].reverse().map(t => key(t)).reverse(), c = ts.map(t => key(t + LOOP_S))
  assert('ferro: the loop is a pure function of t and closes on itself (t and t + one loop draw the same dots)', a.every((k, i) => k === b[i] && k === c[i]))
  let wrong = 0, seenOn = 0, seenOff = 0
  for (let k = 0; k < 56; k++) {
    const t = k * LOOP_S / 56, { on } = loopPose(t), r = reds(t)
    if (on) seenOn++; else seenOff++
    if (on !== r > 0) wrong++
  }
  const end = loopPose(LOOP_S - LOOP.offset - .01).pose, start = loopPose(-LOOP.offset).pose
  assert('ferro: the loop\'s red is the field meter, only while its magnet is on; the slosh is gone by the loop\'s end',
    !wrong && seenOn > 10 && seenOff > 10 && end.field === 0 && start.field === 0 && heightField(end).h.every((v, i) => Math.abs(v - heightField(start).h[i]) < 2e-3), `${wrong} frames wrong of ${seenOn} on / ${seenOff} off`)
}

function inputChecks(assert: Assert) {
  const wrong: string[] = []
  // a hold: on under the finger, the crown grows there; a drag moves it; letting go drops the field and sloshes
  H.resetFerro()
  key(3); key(3.04)
  if (card.localState?.() !== false) wrong.push('the loop goes to the worker')
  const held = (t: number, x: number, y: number) => key(t, { pointers: [finger(x, y, true, { tDown: 4 })], pressed: 'on', data: { on: 1 } })
  held(4, 50, 60)
  const s1 = H.ferroState()
  if (!s1.own || !s1.on || Math.hypot(s1.pos[0] - 50, s1.pos[1] - 60) > 1e-6) wrong.push(`a hold puts the magnet under the finger (${s1.pos.map(v => v.toFixed(1))})`)
  for (let k = 1; k <= 30; k++) held(4 + k / 24, 50, 60)
  const crown = H.ferroDrawn().pose, top = tips(crown)
  if (crown.field < .9 || !top.length || Math.min(...top.map(([x, y]) => Math.hypot(x - 50, y - 60))) > 2) wrong.push(`the crown grows under the finger (field ${crown.field.toFixed(2)})`)
  if (reds(5.3, { pointers: [finger(50, 60, true, { tDown: 4 })], pressed: 'on', data: { on: 1 } }) === 0) wrong.push('the meter is red while the magnet is on')
  for (let k = 1; k <= 12; k++) held(5.3 + k / 24, 50 + 2 * k, 60)
  if (Math.abs(H.ferroState().pos[0] - 74) > 1e-6) wrong.push('a drag moves the magnet')
  const up = (t: number) => key(t, { pointers: [finger(74, 60, false, { tDown: 4, tUp: 5.8, up: true })] })
  up(5.85)
  for (let k = 1; k <= 10; k++) up(5.85 + k / 24)
  const fell = H.ferroDrawn().pose
  if (fell.field > .15 || fell.since < 0 || H.ferroState().on || reds(6.3) > 0) wrong.push(`letting go drops the field, sloshes, and the red goes (field ${fell.field.toFixed(2)})`)
  if (H.stateWord(fell, false) !== 'SETTLE') wrong.push(`the word after a let-go is SETTLE (${H.stateWord(fell, false)})`)
  for (let t = 6.5; t < 5.85 + H.FEEL.idle + H.FEEL.back + .5; t += 1 / 12) key(t)
  if (card.localState?.() !== false) wrong.push('the card glides back into the loop after the idle')
  // a pure draw changes nothing
  H.resetFerro(); held(4, 40, 70)
  const before = JSON.stringify(H.ferroState())
  key(9, { pure: true, pointers: [finger(90, 90, true)], data: { on: 1, mx: .9 } })
  if (JSON.stringify(H.ferroState()) !== before) wrong.push('a pure draw changes the magnet')
  assert('ferro: a hold switches the magnet on under the finger and the crown grows there, a drag moves it, a let-go drops the field with a slosh, and the card glides back into the loop; a pure draw changes nothing',
    !wrong.length, wrong.join('; '))

  // a tap over before a frame saw it, and a first tap when only the worker drew before (#910's bug)
  const lost: string[] = []
  H.resetFerro(); key(2)
  key(2.05, { pointers: [finger(60, 50, false, { tDown: 2.01, tUp: 2.03, up: true })] })
  if (!H.ferroState().on || !H.ferroState().own) lost.push('a quick tap is lost')
  for (let k = 1; k <= 6; k++) key(2.05 + k / 24)
  if (!(H.ferroDrawn().pose.field > .1)) lost.push('a quick tap pulses no field')
  for (const press of [{ pointers: [finger(80, 80, true, { tDown: 7 })], pressed: 'on', data: { on: 1 } }, { pointers: [finger(80, 80, false, { tDown: 7, tUp: 7.02, up: true })] }]) {
    H.resetFerro()
    key(7.03, press)
    if (!H.ferroState().own || !H.ferroState().on) lost.push(`a ${'pressed' in press ? 'held' : 'quick'} tap on this thread's first frame is lost`)
  }
  H.resetFerro(); key(7.03)
  if (card.localState?.() !== false) lost.push('this thread\'s first frame takes the magnet with nobody there')
  // a short hold a frame saw down is no tap after it lifts: the field falls at once, with no pulse
  H.resetFerro(); key(8)
  key(8.04, { pointers: [finger(70, 70, true, { tDown: 8.01 })], pressed: 'on', data: { on: 1 } })
  key(8.25, { pointers: [finger(70, 70, false, { tDown: 8.01, tUp: 8.2, up: true })] })
  key(8.3, { pointers: [finger(70, 70, false, { tDown: 8.01, tUp: 8.2, up: true })] })
  if (H.ferroState().on) lost.push('a short hold pulses again after it lifts')
  assert('ferro: a tap over before any frame saw it counts, and so does the first tap on a frame drawn here after the worker drew alone', !lost.length, lost.join('; '))

  // keys: Space held on the magnet switches it on; the arrows move it by the pad's change
  const keys: string[] = []
  H.resetFerro(); key(3)
  key(3.05, { data: { on: 1 }, focus: 'on', pressed: 'on' })
  if (!H.ferroState().on) keys.push('Space does not switch it on')
  H.resetFerro(); key(3)
  key(3.05, { data: { on: 1 } })
  if (H.ferroState().own) keys.push('a caller with on = 1 and no press or focus counts as a press')
  H.resetFerro(); key(3)
  const at = H.ferroDrawn().pose
  key(3.05, { data: { mx: .54 }, focus: 'mx' })
  for (let k = 1; k <= 24; k++) key(3.05 + k / 24, { data: { mx: .54 }, focus: 'mx' })
  const moved = H.ferroState().pos[0] - at.mx
  if (Math.abs(moved - .04 * 2 * (FERRO.liquid - 6)) > .2) keys.push(`two arrow steps move the magnet ${moved.toFixed(2)} cells`)
  assert('ferro: Space held on the magnet switches it on, the arrow keys move it by the pad\'s change, a caller\'s data alone is no press', !keys.length, keys.join('; '))

  // reduced motion: a still of a full crown; input in steps
  const rm: string[] = []
  H.resetFerro()
  const still = (t: number, extra: Partial<WidgetContext> = {}) => key(t, { reducedMotion: true, ...extra })
  if (still(0) !== still(6.3) || reds(2, { reducedMotion: true }) === 0 || tips(H.ferroDrawn().pose).length < 19) rm.push('the still is not a held full crown with its red')
  still(2, { pointers: [finger(55, 85, true, { tDown: 2 })], pressed: 'on', data: { on: 1 } })
  const p1 = H.ferroDrawn().pose
  if (p1.field !== STILL.field || p1.mx !== 55 || p1.my !== 85) rm.push('a hold does not put the full crown under the finger in one step')
  still(2.5, { pointers: [finger(55, 85, false, { tDown: 2, tUp: 2.4, up: true })] })
  if (H.ferroDrawn().pose.field !== 0 || H.ferroDrawn().pose.since >= 0) rm.push('a let-go does not go flat in one step')
  assert('ferro: reduced motion is a still of a full crown, and input changes it in steps (on under the finger, flat on a let-go)', !rm.length, rm.join('; '))
  H.resetFerro()
}

const FILE = fileURLToPath(import.meta.url)
/** Not `--worker`: verify forks its own workers with that flag, and they load this file too. */
const CHILD_FLAG = '--ferro-worker-child'
/** The loop as the worker's copy draws it: a child process with `WorkerGlobalScope` set, so the card reads no input. */
function workerKeys(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    // the flag goes in before any module loads (the card reads it at import)
    const flag = 'data:text/javascript,globalThis.WorkerGlobalScope=function WorkerGlobalScope(){}'
    const proc = spawn(process.execPath, ['--import', flag, '--import', 'tsx', FILE, CHILD_FLAG], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => { try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`ferro worker child exited ${code}: ${text.slice(-300)}`)) } })
  })
}
const WORKER_TS = [0, 2.6, 7.3, 9.9, 12.2]

export async function ferroChecks(assert: Assert, opts: MaterialsOptions = {}): Promise<void> {
  // the warm-up: a fresh copy of the card makes its tables in slices before the first draw, then has nothing to do
  {
    const before = key(1.3)
    H.forgetTables()
    const run = atClock(() => card.prepare?.({ ...card.defaults }, false)) as { step?: () => boolean } | undefined
    let slices = 0
    while (run?.step && slices < 20) { slices++; if (!run.step()) break }
    const again = atClock(() => card.prepare?.({ ...card.defaults }, false)), after = key(1.3)
    assert('ferro: the warm-up makes the card\'s tables in 4 ms slices before the first draw (a fast box fits them in one), then has nothing left to do, and the frame is the same',
      !!run && slices >= 1 && again === undefined && after === before, `${slices} slices, warm after ${again === undefined}, same frame ${after === before}`)
  }
  physicsChecks(assert)
  loopChecks(assert)
  inputChecks(assert)
  H.resetFerro()
  const worker = await workerKeys(), loop = WORKER_TS.map(t => key(t))
  assert('ferro: the worker\'s copy draws the loop as the main thread does, and reads no input', worker.length === WORKER_TS.length && worker.every((k, i) => k === loop[i]), `${worker.filter((k, i) => k !== loop[i]).length} frames differ`)
  H.resetFerro()
  if (opts.quick) return
  const rest = medianLoaded(i => dots(5.5 + i / 24), 13)
  H.resetFerro()
  const held = medianLoaded(i => dots(5.5 + i / 24, { pointers: [finger(50 + i, 66, true, { tDown: 5 })], pressed: 'on', data: { on: 1 } }), 13)
  H.resetFerro()
  assert('ferro: frame ≤ 4 ms (layers + sample, median, warm, × load), idle and with a dragged magnet', rest.ms <= 4 * rest.load && held.ms <= 4 * held.load, `${fmtLoaded(rest)} idle, ${fmtLoaded(held)} held`)
}

if (process.argv.includes(CHILD_FLAG) && process.argv[1] === FILE) {
  // the worker's frames carry no pointers; pass one anyway: its copy must not read it
  if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'undefined') throw new Error('ferro worker child: no WorkerGlobalScope')
  console.log(JSON.stringify(WORKER_TS.map(t => key(t, { pointers: [finger(40, 40, true)], pressed: 'on', data: { on: 1 } }))))
}
