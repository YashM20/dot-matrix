/**
 * Pond first-draw regression checks (#778): verifies bounded warm-up steps per slice, zero replay steps after warm-up,
 * bit-identical chunked warmers for Turing and Marble, worker-stub numbering parity, pixel-identical waterfall rocks,
 * the waterfall's sliced frames and the maple scene's sliced build (#794).
 *
 *   tsx scripts/verify/pond-first-draw.ts
 */
import { createMarble, createMarbleBaker, marbleBake } from '../../src/engine/life/marble'
import { createTuring, createTuringWarmer } from '../../src/engine/life/turing'
import { simAtStep, simReset } from '../../src/engine/sim/sim'
import { pondBoard, pondProbe } from '../../src/widgets/boards/pond/index'
import { MARBLE_SPEC } from '../../src/widgets/boards/pond/marble'
import { pondBoard as workerPond } from '../../src/widgets/boards/pond/worker-stub'
import { BOULDERS, paintRocks } from '../../src/widgets/boards/pond/waterfall-rocks'
import { frameReady, paint as paintWaterfall, warmFrame } from '../../src/widgets/boards/pond/waterfall-art'
import { H, W, newFrame, putter } from '../../src/widgets/boards/pond/waterfall-ink'
import { hash01 } from '../../src/engine/math'
import { R_FACE, R_TOP, R_UNDER, R_UP } from '../../src/widgets/boards/pond/waterfall-ink'
import { registerPresets, workerIds } from '../../src/widgets/registry'
import { seedDrawSpeed } from '../../src/widgets/drawSpeed'
import { withChrome } from '../../src/widgets/chrome'
import { checker, type Assert } from '../lib/check'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const MAX_STEPS: Record<string, number> = {
  'pond-koi': 24,
  'pond-jelly': 45,
  'pond-slime': 40,
  'pond-fireflies': 30,
  'pond-murmur': 8,
  'pond-terrarium': 30,
  'pond-plankton': 30,
  'pond-flow': 8,
}

const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export async function pondFirstDrawChecks(assert: Assert) {
  // 1) Each sim-backed pond card warms up in bounded step slices and leaves 0 lead-in steps for frame 0
  const simOf: Record<string, { sim: ReturnType<typeof pondProbe.koi.pond.world.sim.checkpoints.get> extends never ? never : typeof pondProbe.jelly.world.sim; rm?: boolean }> = {
    'pond-koi': { sim: pondProbe.koi.pond.world.sim },
    'pond-jelly': { sim: pondProbe.jelly.world.sim },
    'pond-slime': { sim: pondProbe.slime.world.sim },
    'pond-fireflies': { sim: pondProbe.fireflies.world.sim },
    'pond-murmur': { sim: pondProbe.murmur.world.sim },
    'pond-terrarium': { sim: pondProbe.terrarium.world.sim },
    'pond-plankton': { sim: pondProbe.plankton.world.sim, rm: true },
    'pond-flow': { sim: pondProbe.flow.world.sim },
  }
  const bad: string[] = []
  for (const [id, { sim, rm }] of Object.entries(simOf)) {
    const card = pondBoard.find(p => p.id === id)!
    simReset(sim)
    const run = card.prepare?.({ ...(card.defaults ?? {}) }, !!rm) as ({ step?: () => boolean } | undefined)
    if (!run?.step) { bad.push(`${id}: prepare returned undefined after simReset`); continue }
    let chunks = 0, worst = 0
    while (chunks < 200) {
      const before = sim.stepsTaken
      const more = run.step()
      const taken = sim.stepsTaken - before
      if (taken > worst) worst = taken
      chunks++
      if (!more) break
    }
    const beforeDraw = sim.stepsTaken
    card.layers({ t: 0, frame: 0, data: { ...(card.defaults ?? {}) }, grid: card.grid, pure: true, ...(rm ? { reducedMotion: true } : {}) })
    const drawSteps = sim.stepsTaken - beforeDraw
    const alreadyWarm = card.prepare?.({ ...(card.defaults ?? {}) }, !!rm) === undefined
    if (worst > MAX_STEPS[id] || drawSteps !== 0 || !alreadyWarm) {
      bad.push(`${id}: max ${worst}/${MAX_STEPS[id]} steps, drawSteps ${drawSteps}, warm=${alreadyWarm}`)
    }
    simReset(sim)
  }
  assert('pond first-draw: every sim card warms in bounded step slices and draws frame 0 with 0 extra steps (#778)', !bad.length, bad.join('; ') || `${Object.keys(simOf).length} cards`)

  // 2) Chunked Turing warmer matches synchronous createTuring bit for bit
  const tSpec = { seed: 480, period: 12, lifeAt: .14, units: 4000 }
  const refTuring = createTuring(tSpec)
  const warmer = createTuringWarmer(tSpec)
  let tChunks = 0
  while (warmer.step(30)) tChunks++
  const chunkedTuring = warmer.finish()
  const tOk = tChunks >= 3 && sameBytes(refTuring.egg, chunkedTuring.egg) && sameBytes(simAtStep(refTuring.world.sim, 0), simAtStep(chunkedTuring.world.sim, 0))
  assert('pond first-draw: createTuringWarmer matches createTuring bit for bit (#778)', tOk, `${tChunks + 1} chunks`)

  // 3) Chunked Marble baker matches synchronous marbleBake bit for bit
  const m = createMarble(MARBLE_SPEC)
  const refBake = marbleBake(m.ops, m.spec.card, m.spec.sdf)
  const bakeStep = createMarbleBaker(m)
  let mChunks = 0
  while (bakeStep(16)) mChunks++
  assert('pond first-draw: createMarbleBaker matches marbleBake bit for bit (#778)', mChunks >= 2 && !!m.bake && sameBytes(refBake, m.bake), `${mChunks + 1} chunks`)

  // 4) Worker stub carries pond-waterfall + pond-maple cards with matching board numbers and labels, and registry only maps them to workerIds
  const wantIds = ['pond-waterfall', 'pond-maple', 'pond-maple-mono']
  const stubMatch = workerPond.length === wantIds.length && workerPond.every((w, i) => {
    const main = pondBoard.find(p => p.id === wantIds[i])
    return !!main && w.id === main.id && w.number === main.number && w.label === main.label
  })
  registerPresets(pondBoard)
  const workerMapOk = pondBoard.every(p => workerIds.has(withChrome(p)) === wantIds.includes(p.id))
  assert('pond first-draw: worker-stub exports stateless pond cards with matching board numbers and labels (#778, #781)', stubMatch && workerMapOk, workerPond.map(p => `${p.id}:${p.label}`).join(', '))

  // 5) Waterfall paintRocks matches brute-force scan pixel for pixel
  const fast = newFrame(), ref = newFrame()
  for (const rocks = paintRocks(putter(fast)); !rocks.next().done;) { /* every slice */ }
  const putRef = putter(ref)
  const level = ([cx, cy, rx, ry, n = 4]: (typeof BOULDERS)[number], x: number, y: number) => {
    const a = ((x - cx) / rx) ** 2, b = ((y - cy) / ry) ** 2
    let p = a, q = b
    for (let k = 2; k < n; k += 2) { p *= a; q *= b }
    return p + q
  }
  const inside = (b: (typeof BOULDERS)[number], x: number, y: number) => Math.abs(x - b[0]) <= b[2] && Math.abs(y - b[1]) <= b[3] && level(b, x, y) <= 1
  for (let y = 0; y < 112; y++) for (let x = 0; x < W; x++) {
    let top = -1, under = false
    for (let i = 0; i < BOULDERS.length; i++) if (inside(BOULDERS[i], x, y)) { if (top >= 0) under = true; top = i }
    if (top < 0) continue
    const b = BOULDERS[top], [, cy, , ry] = b
    if (under && (!inside(b, x - 1, y) || !inside(b, x + 1, y) || !inside(b, x, y - 1) || !inside(b, x, y + 1))) continue
    const ny = (y - cy) / ry, speck = hash01(x, y, 634), open = (d: number) => !BOULDERS.some(o => inside(o, x, y - d))
    const ink = open(1.2) ? R_TOP : open(3.2) ? (speck < .1 ? R_FACE : R_UP)
      : !inside(b, x, y + 2) || ny > .5 ? R_UNDER : ny < -.35 ? R_UP : speck < .03 ? R_UNDER : R_FACE
    putRef(x, y, ink)
  }
  assert('pond first-draw: waterfall paintRocks matches reference scan pixel for pixel (#778)', fast.v.length === W * H && sameBytes(fast.v, ref.v) && sameBytes(fast.tone, ref.tone))

  // in a process that loaded nothing else: the painted frames are module state, and a group that ran before on the same
  // verify worker (engine, frame-cache) may have painted every frame, leaving no cold one to test (#897)
  const out = execFileSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--waterfall-cold'], { encoding: 'utf8' })
  for (const [name, ok, detail] of JSON.parse(out.trim().split('\n').pop()!) as [string, boolean, string?][]) assert(name, ok, detail)
  await mapleWarmChecks(assert)
}

/**
 * MAPLE's warm-up (#794): the scene's one-time build (17 ms at 1x inside the card page's first `layers()`) runs in
 * slices first. A fresh copy of the scene module built a slice at a time holds the scene the cached copy built in one
 * go; the cards warm up in slices and then have nothing left to do.
 */
async function mapleWarmChecks(assert: Assert) {
  type Scene = typeof import('../../src/widgets/boards/pond/maple-scene')
  const fresh = await import(`../../src/widgets/boards/pond/maple-scene.ts?fresh=${Date.now()}`) as Scene
  const whole = await import('../../src/widgets/boards/pond/maple-scene')
  let slices = 0
  while (fresh.warmScene()) slices++
  const same = fresh.sceneReady() && sameBytes(fresh.getRef(), whole.getRef()) && sameBytes(fresh.getMapleAt(), whole.getMapleAt())
    && [0, 1.25, 7.5].every(t => fresh.poseKey(t) === whole.poseKey(t))
  const bad: string[] = []
  for (const id of ['pond-maple', 'pond-maple-mono']) {
    const card = pondBoard.find(p => p.id === id)!
    if (!card.prepare) { bad.push(`${id}: no warm-up`); continue }
    const run = card.prepare({}, false, () => 2.5) as { step?: () => boolean } | undefined
    let n = 0
    while (run?.step && n < 500) { n++; if (!run.step()) break }
    if (card.prepare?.({}, false, () => 2.5) !== undefined) bad.push(`${id}: warm after ${n} slices still has work`)
  }
  assert("pond first-draw: MAPLE builds its scene in slices to the same scene as in one go, then has nothing left (#794)",
    slices >= 8 && same && !bad.length, `${slices + 1} slices, same ${same}${bad.length ? `; ${bad.join('; ')}` : ''}`)
}

/**
 * The waterfall's warm-up (#794): its first `layers()` painted the frame in one go (41 ms at 1x, the card page's long
 * task on a phone). `prepare` paints the frame its first draw shows in slices first, following the clock, and the next
 * frame near the step. Sliced frames, a frame painted at once halfway through another's warm-up included, are the
 * frames painted in one go; a second `prepare` has nothing to do; the warm-up takes many slices.
 */
function waterfallWarmChecks(assert: Assert) {
  const card = pondBoard.find(p => p.id === 'pond-waterfall')!
  // a 1x-class device (the draw-speed probe under its slow line) skips the warm-up and paints in its first draw: there
  // the slices and the render pass after them made the card show later (card_px x1.05 at 1x); a slow one warms up
  const cold = [0, 1, 2, 5].find(f => !frameReady(f))
  let fast: unknown = 'no cold frame', slow: unknown, edge: unknown
  if (cold !== undefined) {
    try {
      seedDrawSpeed(.8); fast = card.prepare?.({}, false, () => cold / 10 + .05)
      seedDrawSpeed(3); slow = card.prepare?.({}, false, () => cold / 10 + .05)
      // a 4x read that came in fast (1.0 to 1.5) still warms up
      seedDrawSpeed(1.2); edge = card.prepare?.({}, false, () => cold / 10 + .05)
    } finally { seedDrawSpeed(null) }
  }
  assert('pond first-draw: on a 1x-class device the waterfall paints its frame in the first draw, with no warm-up (#794)',
    cold !== undefined && fast === undefined && typeof slow === 'function' && typeof edge === 'function' && !frameReady(cold), `cold frame ${cold}, fast ${typeof fast}, slow ${typeof slow}, 1.2 ${typeof edge}`)
  // a clock that moves 5 ms a read: each 4 ms task runs one slice, so the count is the card's slices on any machine
  let fake = 0, t = .35
  const real = performance.now
  Object.defineProperty(performance, 'now', { value: () => (fake += 5), configurable: true, writable: true })
  let slices = 0, again: unknown
  const notes: string[] = []
  try {
    const run = card.prepare?.({}, false, () => t) as { step?: () => boolean } | undefined
    while (run?.step && slices < 2000) { slices++; if (slices === 30) t = .45; if (!run.step()) break }
    again = card.prepare?.({}, false, () => t)
  } finally { Object.defineProperty(performance, 'now', { value: real, configurable: true, writable: true }) }
  // frame 3 was the clock's frame, then 4 (the clock stepped mid warm-up): the warm-up follows it to 4
  const warmed = frameReady(4)
  notes.push(`${slices} slices, frames ready ${[0, 1, 2, 3, 4, 5, 6, 7].filter(frameReady).join(' ')}`)
  // a frame painted at once while another's warm-up is half done: both match their one-go paint
  for (let i = 0; i < 12; i++) warmFrame(6)
  const seven = card.layers({ t: .7, frame: 7, data: {}, grid: card.grid, pure: true })
  while (warmFrame(6)) { /* the rest of frame 6 */ }
  const same = [3, 4, 6, 7].every(f => {
    const ref = paintWaterfall(f), got = card.layers({ t: f / 10, frame: f, data: {}, grid: card.grid, pure: true })[1].field.cells!
    return sameBytes(got.data, ref.v)
  }) && seven[1].field.cells!.data.length === W * H
  const ok = slices >= 40 && again === undefined && warmed && same
  assert("pond first-draw: the waterfall's warm-up paints its frame in slices that match one go, then has nothing left (#794)", ok, `${notes.join('; ')}, same ${same}`)
}

const self = /verify[\\/]pond-first-draw\.ts$/.test(process.argv[1] ?? '')
/** `--waterfall-cold`: the waterfall's warm-up checks in this fresh process, printed for the parent to assert. */
if (self && process.argv.includes('--waterfall-cold')) {
  const said: [string, boolean, string?][] = []
  waterfallWarmChecks((name, ok, detail) => { said.push([name, ok, detail]) })
  console.log(JSON.stringify(said))
} else if (self) {
  const { assert, done } = checker('pond first-draw')
  await pondFirstDrawChecks(assert)
  done('pond first-draw checks passed')
}
