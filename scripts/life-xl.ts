/**
 * XL pond senses checks (#22, docs/living-matter/X-advanced.md #9 and §7 XL), Node only. Called from scripts/life.ts
 * (`lifeParts.xl`, its own verify group); alone: `npx tsx scripts/life-xl.ts`. The browser half is in scripts/life-browser.ts.
 *
 * - Flow (`src/vision/flow.ts`): a moving patch reads in its direction (right, down, left); a still camera with sensor
 *   noise, and an exposure step, give no moving patch; one push costs ≤ 1 ms × load.
 * - Onsets (`src/audio/onset.ts`): a steady room never fires, each clap fires once, a held tone fires once, a clap
 *   under the floor never fires.
 * - Pokes (`FrameInput.pokes` → the koi world): a poke takes the world live and splashes the water; a fast one
 *   C-starts the koi near it and a slow one doesn't; a poke on the bank does nothing; the pristine run is unchanged.
 * - The card (`mirror-pond`): a pure draw changes no sense state; a still camera for 10 s leaves the pond pristine (no
 *   startle loop); a hand sweeping across it pokes the world on the frame that shows it and makes the koi flee; a mic
 *   onset pokes once; reduced motion pokes nothing; it lives on MIRROR and not on POND.
 */
import { MODE_BEND, MODE_ESCAPE, koiView, rippleEnergy } from '../src/engine/life'
import { simAtStep, simReset } from '../src/engine/sim'
import { worldAt, worldReset, POKE } from '../src/engine/physics/world'
import type { Raster } from '../src/engine/raster'
import { createFlow } from '../src/vision/flow'
import { createOnset, ONSET } from '../src/audio/onset'
import { onceLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void

/** A textured backdrop with a bright disc at (cx, cy) and hashed sensor noise of amplitude `noise`, `w`×`h`, 0..1. */
function scene(w: number, h: number, cx: number, cy: number, r: number, noise: number, f: number, into?: Float32Array): Float32Array {
  const a = into ?? new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - cx, y - cy)
    let l = .3 + .1 * Math.sin(x * .7 / (w / 48)) * Math.sin(y * .5 / (w / 48)) + (d < r ? .4 * Math.min(1, r - d) : 0)
    const k = Math.sin(x * 12.9898 + y * 78.233 + f * 37.719) * 43758.5453
    l += noise * (k - Math.floor(k) - .5)
    a[y * w + x] = Math.max(0, Math.min(1, l))
  }
  return a
}

export async function lifeXLChecks(assert: Assert): Promise<void> {
  // ── flow ──
  {
    const { MIN_CELLS } = await import('../src/widgets/boards/mirror-pond')
    const W = 48, H = 44, got: string[] = []
    let ok = true
    for (const [name, vx, vy] of [['right', 1.5, 0], ['down', 0, 1.2], ['left', -2, .5]] as const) {
      const fl = createFlow(W, H)
      let su = 0, sv = 0, n = 0
      for (let f = 0; f < 12; f++) { fl.push(scene(W, H, 20 + vx * f, 20 + vy * f, 6, .03, f)); if (f > 1) for (const c of fl.strongest(3)) { su += c.u; sv += c.v; n++ } }
      const mu = su / Math.max(1, n), mv = sv / Math.max(1, n), dot = (mu * vx + mv * vy) / (Math.hypot(mu, mv) * Math.hypot(vx, vy) || 1)
      got.push(`${name} (${mu.toFixed(2)}, ${mv.toFixed(2)}) cos ${dot.toFixed(2)}`)
      if (n < 10 || dot < .9) ok = false
    }
    assert('xl flow: a moving patch reads in its direction (cos ≥ .9 to the true motion)', ok, got.join('; '))
    const still = createFlow(W, H)
    let moved = 0, patches = 0
    for (let f = 0; f < 300; f++) { still.push(scene(W, H, 20, 20, 6, .03, f)); moved += still.energy * W * H; patches += still.energy * W * H >= MIN_CELLS ? 1 : 0 }
    const ex = createFlow(W, H)
    let exMoved = 0
    for (let f = 0; f < 20; f++) { const a = scene(W, H, 20, 20, 6, .02, f), g = f < 10 ? 1 : 1.15; for (let i = 0; i < a.length; i++) a[i] *= g; ex.push(a); exMoved += ex.energy * W * H >= MIN_CELLS ? 1 : 0 }
    assert(`xl flow: a still noisy camera gives no patch (≥ ${MIN_CELLS} cells) in 300 frames and at most 10 stray cells, an exposure step no patch`, patches === 0 && moved <= 10 && exMoved === 0, `${Math.round(moved)} cells, ${patches} patches; exposure ${exMoved}`)
    const fl = createFlow(W, H), frames = [0, 1, 2, 3].map(f => scene(W, H, 20 + f, 20, 6, .03, f))
    for (let k = 0; k < 20; k++) fl.push(frames[k & 3])
    const c = onceLoaded(() => { for (let k = 0; k < 30; k++) fl.push(frames[k & 3]) })
    assert('xl flow: one 48×44 push (12 iterations) ≤ 1.5 ms × load', c.ms / 30 <= 1.5 * c.load, `${(c.ms / 30).toFixed(3)} ms, load ${c.load.toFixed(2)}`)
  }

  // ── onsets ──
  {
    const room = createOnset()
    let fired = 0
    for (let k = 0; k < 300; k++) fired += room.push(-62 + 3 * Math.sin(k * 1.7), k / 30) > 0 ? 1 : 0
    const claps = createOnset()
    let n = 0
    for (let k = 0; k < 300; k++) { const inClap = k >= 30 && k % 15 < 2; n += claps.push(inClap ? -20 : -60, k / 30) > 0 ? 1 : 0 }
    const tone = createOnset()
    let held = 0
    for (let k = 0; k < 150; k++) held += tone.push(k >= 30 && k < 120 ? -25 : -60, k / 30) > 0 ? 1 : 0
    const soft = createOnset()
    let quiet = 0
    for (let k = 0; k < 300; k++) quiet += soft.push(k % 15 < 2 ? -52 : -75, k / 30) > 0 ? 1 : 0
    assert('xl onset: a steady room never fires, 18 claps fire 18 times, a held tone once, claps under the floor never', fired === 0 && n === 18 && held === 1 && quiet === 0, `room ${fired}, claps ${n}, tone ${held}, soft ${quiet}`)
    assert('xl onset: the frame layout the mic writes', ONSET.strength === 0 && ONSET.level === 1 && ONSET.count === 2)
  }

  // ── pokes into the koi world ──
  const { mirrorPond, getMirrorPondWorld, pondSenses, resetSenses } = await import('../src/widgets/boards/mirror-pond')
  const pond = getMirrorPondWorld()
  const W = pond.world, sim = W.sim, K = pond.spec.koi.length
  const escaping = (s: Float32Array) => pond.spec.koi.map((_, i) => koiView(pond, s, i).mode).filter(m => m === MODE_BEND || m === MODE_ESCAPE).length
  {
    simReset(sim)
    const before = Array.from(simAtStep(sim, 600))
    worldReset(W)
    const t0 = 20
    worldAt(W, t0, {})
    // the koi heads at t0: a slow poke on the second koi's head, then a fast one on the first's
    const s0 = simAtStep(sim, Math.round(t0 * 30))
    const h = (i: number) => koiView(pond, s0, i)
    worldAt(W, t0 + 1 / 30, { pokes: [h(1).x, h(1).y, 10, 0, .8] })
    const live = W.mode === 'live', s1 = worldAt(W, t0 + 2 / 30, {})
    const e1 = rippleEnergy(pond.ripple, s1), escSlow = escaping(s1), e0 = rippleEnergy(pond.ripple, simAtStep(sim, W.liveN))
    worldAt(W, t0 + 3 / 30, { pokes: [h(0).x, h(0).y, 200, 0, 1] })
    const escFast = escaping(worldAt(W, t0 + 4 / 30, {}))
    assert('xl pokes: a poke on the touching frame takes the world live and splashes the water on the next step', live && e1 > e0 * 2 + 1e-6, `mode ${W.mode}, energy pristine ${e0.toExponential(2)}, live ${e1.toExponential(2)}`)
    assert('xl pokes: a fast sweep C-starts a koi near it, a slow one none', escSlow === 0 && escFast >= 1, `slow ${escSlow}, fast ${escFast} of ${K}`)
    worldReset(W)
    worldAt(W, t0, {})
    worldAt(W, t0 + 1 / 30, { pokes: [2, 140, 200, 0, 1] })
    const sBank = worldAt(W, t0 + 2 / 30, {}), ref = simAtStep(sim, W.liveN)
    let same = true
    for (let i = 0; i < sBank.length; i++) if (!Object.is(sBank[i], ref[i])) { same = false; break }
    assert('xl pokes: a poke on the bank changes nothing (the live state equals the pristine one)', same)
    simReset(sim)
    const after = Array.from(simAtStep(sim, 600))
    assert('xl pokes: the pristine run is unchanged by live pokes', before.every((v, i) => Object.is(v, after[i])))
    assert('xl pokes: POKE is 5 floats (x, y, vx, vy, strength)', POKE === 5)
    worldReset(W)
  }

  // ── the card ──
  {
    const cols = 144, rows = 144, cam: Raster = { grid: { cols, rows }, space: 'card', data: new Float32Array(cols * rows) }
    const grid = mirrorPond.grid, ctx = (t: number, extra: Record<string, unknown> = {}) => ({ t, data: { cam: 1, camState: 2 }, grid, ...extra })
    const snap = () => JSON.stringify([pondSenses.lastT, pondSenses.micSeen, pondSenses.drift, Array.from(pondSenses.flow.u.slice(0, 64))])
    resetSenses(); worldReset(W); simReset(sim)
    // a still camera for 10 s: no poke, no startle, the world stays pristine
    let pokes = 0
    for (let f = 0; f < 300; f++) {
      scene(cols, rows, 72, 80, 18, .03, f, cam.data)
      mirrorPond.layers(ctx(30 + f / 30, { media: { camera: cam } }))
      pokes += pondSenses.pokes.length / POKE
    }
    assert('xl card: a still camera for 10 s pokes nothing and the pond stays pristine (no startle loop)', pokes === 0 && W.mode === 'pristine', `${pokes} pokes, mode ${W.mode}`)
    // a pure draw (describe, export, X-ray) changes no sense state
    const was = snap()
    mirrorPond.layers({ t: 40.5, data: { cam: 1, camState: 2 }, media: { camera: cam } })
    mirrorPond.layers({ t: 40.5, data: { cam: 1, camState: 2 }, grid, pure: true, media: { camera: cam } })
    assert('xl card: a pure draw changes no sense state', snap() === was)
    // a hand sweeping right across the pond: poked on the first frame that shows motion, koi flee
    let first = -1, esc = 0
    const t1 = 41
    resetSenses()
    for (let f = 0; f < 30; f++) {
      scene(cols, rows, 20 + f * 4, 80, 18, .03, 300 + f, cam.data)
      mirrorPond.layers(ctx(t1 + f / 30, { media: { camera: cam } }))
      if (first < 0 && pondSenses.pokes.length) first = f
      if (W.mode !== 'pristine') esc = Math.max(esc, escaping(W.live))
    }
    assert('xl card: a sweep pokes on the second camera frame (the first only primes; latency ≤ 1 camera frame)', first === 1, `first poke on frame ${first}`)
    assert('xl card: the sweep takes the pond live and at least one koi flees', W.mode !== 'pristine' && esc >= 1, `mode ${W.mode}, ${esc} fleeing`)
    assert('xl card: the pads drift the way the hand went (right)', pondSenses.drift[0] > .2, `drift (${pondSenses.drift[0].toFixed(2)}, ${pondSenses.drift[1].toFixed(2)})`)
    // the mic: one poke per new onset count, none for the first frame it is seen
    resetSenses(); worldReset(W)
    const onset: Raster = { grid: { cols: 4, rows: 1 }, space: 'card', data: new Float32Array([0, -60, 0, 1]) }
    const micPokes: number[] = []
    for (let f = 0; f < 20; f++) {
      if (f === 5 || f === 12) { onset.data[ONSET.count]++; onset.data[ONSET.strength] = .8 }
      mirrorPond.layers({ t: 60 + f / 30, data: { mic: 1, micState: 2 }, grid, media: { onset } })
      micPokes.push(pondSenses.pokes.length / POKE)
    }
    assert('xl card: each mic onset pokes once', micPokes.reduce((a, b) => a + b, 0) === 2 && micPokes[5] === 1 && micPokes[12] === 1, micPokes.join(''))
    // reduced motion: no input at all
    resetSenses(); worldReset(W)
    onset.data[ONSET.count] = 0
    for (let f = 0; f < 6; f++) { onset.data[ONSET.count] += f > 2 ? 1 : 0; scene(cols, rows, 20 + f * 6, 80, 18, .03, f, cam.data); mirrorPond.layers({ t: 70 + f / 30, data: {}, grid, reducedMotion: true, media: { camera: cam, onset } }) }
    assert('xl card: reduced motion pokes nothing', W.mode === 'pristine' && pondSenses.lastT === -1, `mode ${W.mode}`)
    resetSenses(); worldReset(W); simReset(sim)
  }

  // ── where it lives ──
  {
    const { mirrorBoard } = await import('../src/widgets/boards/mirror')
    const { pondBoard } = await import('../src/widgets/boards/pond/index')
    assert('xl: the senses card is on MIRROR and not on POND (/pond/ never asks for the camera)', mirrorBoard.some(p => p.id === 'mirror-pond') && !pondBoard.some(p => p.media || p.controls?.some(c => c.key === 'cam' || c.key === 'mic')))
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('life-xl')
  ;(await import('./lib/freeze')).freezeWallClock()
  await lifeXLChecks(assert)
  done()
}
