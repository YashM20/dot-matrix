/**
 * CREST checks (#311): the fixed-step sim is deterministic (a replay and any split of real time into frames land on
 * the same state), a flip registers as a crash, the tank runs dry and ends the run, a can refills it, the attract
 * loop survives its whole length and is a pure function of t, reduced motion holds still until a press (which runs the
 * host's clock for the run, #495), a press
 * starts a run and idling hands back, the best distance survives hostile storage, and a card frame (layers +
 * sampling) stays inside the 4 ms live-card budget. The rover (#515) keeps its shape at every tilt, never crowds two dots
 * together, and its wheels rest on the drawn crest with no gap and no overlap.
 * Called from verify.ts (`crestChecks(assert)`); runnable alone: `npx tsx scripts/crest.ts`.
 */
import { sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { createDotBuffer } from '../src/engine/buffer/dotBuffer'
import { dot480 } from '../src/engine/theme/tokens'
import { driver } from '../src/game/crest/bot'
import { loadBest, saveBest } from '../src/game/crest/best'
import { DT, GAS, advance, newRun, runHash, step } from '../src/game/crest/sim'
import { roverFrame } from '../src/game/crest/draw'
import { REST_D, TYRE, hullDots, roverLayers, wheelHubs } from '../src/game/crest/rover'
import { ATTRACT_SEED, LOOP, crestMode, crestRun, lvCrest, resetCrest } from '../src/widgets/boards/levels-crest'
import { TILE } from '../src/widgets/types'
import type { WidgetContext } from '../src/widgets/types'

type Assert = (name: string, cond: boolean, detail?: string) => void

export function crestChecks(assert: Assert): void {
  // determinism: record the autopilot's buttons, replay them into a fresh run
  const a = newRun(7), inputs: number[] = [], marks: string[] = []
  for (let i = 0; i < 60 * 30; i++) { const b = driver(a); inputs.push(b); step(a, b); if (i % 60 === 59) marks.push(runHash(a)) }
  const b = newRun(7), again: string[] = []
  inputs.forEach((x, i) => { step(b, x); if (i % 60 === 59) again.push(runHash(b)) })
  assert('crest: replaying the recorded buttons reproduces the run bit for bit', again.join() === marks.join(), `${marks.length} hashes, final ${marks.at(-1)}, ${a.dist.toFixed(0)} m`)
  // the clock: any split of real time into frames steps the same whole 1/60 s frames
  const fixed = newRun(3)
  for (let i = 0; i < 600; i++) step(fixed, GAS)
  const split = newRun(3), clock = { acc: 0 }, chunks = [.011, .033, .0167, .05, .004, .021]
  let n = 0, k = 0
  while (split.frame < 600) n += advance(split, clock, Math.min(chunks[k++ % chunks.length], (600 - split.frame) * DT + 1e-9), GAS)
  assert('crest: uneven frame times step the same fixed frames (render rate never changes the physics)', runHash(split) === runHash(fixed) && n === 600, `${runHash(split)} vs ${runHash(fixed)}`)
  const stall = newRun(3), c2 = { acc: 0 }
  assert('crest: a long stall is clamped, never replayed as a burst', advance(stall, c2, 5, GAS) <= 15)

  // a flip is a crash: dropped upside down onto the flat start, and full gas into the hills
  const flip = newRun(1)
  flip.a = Math.PI; flip.y += 2
  for (let i = 0; i < 180 && !flip.over; i++) step(flip, 0)
  assert('crest: landing on the cab ends the run as FLIPPED', flip.over === 'flip')
  const gas = newRun(3)
  for (let i = 0; i < 60 * 120 && !gas.over; i++) step(gas, GAS)
  assert('crest: full gas, no feathering, flips on the hills', gas.over === 'flip', `${gas.over || 'still running'} at ${gas.dist.toFixed(0)} m`)

  // fuel: a dry tank stops the gas and ends the run; a can refills it
  const dry = newRun(4)
  dry.can = 1e6
  let emptied = -1
  for (let i = 0; i < 60 * 90 && !dry.over; i++) { step(dry, GAS); if (emptied < 0 && dry.fuel === 0) emptied = dry.frame }
  assert('crest: the tank runs dry on the gas and the run ends as NO FUEL', dry.fuel === 0 && dry.over === 'fuel' && emptied > 0, `dry at ${(emptied * DT).toFixed(1)} s, over at ${(dry.overAt * DT).toFixed(1)} s`)
  const coast = newRun(4)
  coast.fuel = 0
  for (let i = 0; i < 120; i++) step(coast, GAS)
  assert('crest: with no fuel the gas does nothing', Math.abs(coast.vx) < .05, `vx ${coast.vx.toFixed(3)}`)

  // the attract loop: survives its length, picks up a can, and is a pure function of t
  const demo = newRun(ATTRACT_SEED)
  let refills = 0
  for (let i = 0; i < LOOP * 60; i++) { const f = demo.fuel; step(demo, driver(demo)); if (demo.fuel > f) refills++ }
  assert('crest: the attract run survives the whole loop and refuels on the way', !demo.over && refills > 0, `${demo.dist.toFixed(0)} m, ${refills} can(s)`)
  const buf = createDotBuffer(TILE.cols * TILE.rows), style = lvCrest.style, grid = TILE
  const hash = (ctx: WidgetContext) => { sampleLayersInto(lvCrest.layers(ctx), grid, style, dot480, buf); let h = 0; for (let i = 0; i < buf.n; i++) h = (Math.imul(h, 31) + Math.round(buf.x[i] * 8) * 7 + Math.round(buf.y[i] * 8) + buf.tone[i]) | 0; return `${h}:${buf.n}` }
  resetCrest()
  const at = (t: number) => hash({ t, data: { gas: 0, brake: 0 } })
  const h9 = at(9.3), mixed = [at(2), at(15.5), at(1), at(9.3)]
  resetCrest()
  const twice = at(9.3)
  assert('crest: an attract frame depends on t only (any visit order, any rewind)', mixed[3] === h9 && twice === h9 && mixed[0] !== h9)
  // one accent: red only ever draws fuel cans (seven dots each, at most two in view), and the loop shows one
  let most = 0, seen = 0
  for (let t = 0; t < LOOP; t += .5) {
    at(t)
    let r = 0
    for (let i = 0; i < buf.n; i++) if (buf.tone[i] === 5 && buf.r[i] > 0) r++
    most = Math.max(most, r); if (r) seen++
  }
  assert('crest: red is the fuel can only, and the attract loop shows one', seen > 0 && most <= 14, `red in ${seen} of ${LOOP * 2} frames, at most ${most} dots`)

  // reduced motion: one still frame; a press starts a run there too
  resetCrest()
  const still = [3, 11, 20].map(t => hash({ t, data: {}, reducedMotion: true }))
  assert('crest: reduced motion holds one still frame', still.every(s => s === still[0]))
  hash({ t: 21, data: { gas: 1 }, reducedMotion: true })
  assert('crest: under reduced motion a press starts the run', crestMode() === 'play')
  // #495: the run waits for the host's clock; the clocked frames (`playing`) drive it, and stills never move it
  const rmStill = (gas: number) => hash({ t: 0, data: { gas }, reducedMotion: true })
  const clocked = (t: number, gas = 1) => hash({ t, data: { gas }, reducedMotion: true, playing: true })
  rmStill(1); const waiting = crestRun().frame
  assert('crest: under reduced motion the card declares `playing` and the new run waits for the clock', lvCrest.playing?.() === true && waiting === 0)
  for (let i = 0; i <= 60; i++) clocked(500 + i / 30)
  const driven = crestRun().frame
  assert('crest: its clocked frames drive the run from the first one, however far the clock stood', crestMode() === 'play' && driven >= 115 && driven <= 125, `${driven} steps in 2 s`)
  rmStill(0); rmStill(0)
  const held = crestRun().frame
  rmStill(1); clocked(900); clocked(900 + 1 / 30)
  assert('crest: a still mid-run holds it; a press resumes it with no jump for the gap', held === driven && crestMode() === 'play' && crestRun().frame - held <= 3, `${driven} → ${held} → ${crestRun().frame}`)

  // play: a press starts a run, gas drives it, idling hands the card back to attract (live hills are random: pinned here)
  const random = Math.random
  Math.random = () => .5
  resetCrest()
  at(1)
  hash({ t: 1.1, data: { gas: 1 } })
  assert('crest: a press on the card starts a run', crestMode() === 'play' && crestRun().frame === 0)
  for (let i = 1; i <= 120; i++) hash({ t: 1.1 + i / 30, data: { gas: 1 } })
  assert('crest: holding the gas half drives the rover', crestRun().dist > 8, `${crestRun().dist.toFixed(1)} m after 4 s`)
  const fast = crestRun().vx
  for (let i = 1; i <= 30; i++) hash({ t: 5.1 + i / 30, data: { kbrake: i < 30 ? 1 : 0 } })
  assert('crest: the card page\'s held keys reach the run (the brake key slows the rover)', crestMode() === 'play' && crestRun().vx < fast - 3, `${fast.toFixed(1)} → ${crestRun().vx.toFixed(1)} m/s`)
  hash({ t: 0, data: {} })
  assert('crest: a t = 0 probe while the clock runs leaves the run alone', crestMode() === 'play')
  hash({ t: 6.2, data: {} }); hash({ t: 26.5, data: {} })
  assert('crest: 20 s without input hands the card back to the attract loop', crestMode() === 'attract')
  Math.random = random
  resetCrest()

  // the best distance: kept, never lowered, hostile values read as 0 or clamped
  const store = new Map<string, string>()
  const g = globalThis as { localStorage?: unknown }, had = g.localStorage
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  saveBest(312.7); saveBest(90)
  const kept = loadBest()
  store.set('dot480.crest.best.v1', 'NaN'); const nan = loadBest()
  store.set('dot480.crest.best.v1', '1e12'); const big = loadBest()
  store.set('dot480.crest.best.v1', '-40'); const neg = loadBest()
  g.localStorage = had
  assert('crest: the best distance is kept on the device and never lowered; bad stored values are safe', kept === 312 && nan === 0 && big === 99999 && neg === 0, `${kept} ${nan} ${big} ${neg}`)

  // the rover (#515): the hull at every 5° tilt, turned back level, lies within one rover pixel of the level drawing
  // (both ways: no dot strays, no part goes missing), so it never turns into a stair-step blob
  const level = hullDots(0), gap = (p: number[], set: number[][]) => Math.min(...set.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))
  let stray = 0
  for (let d = 5; d < 360; d += 5) {
    const a = (d * Math.PI) / 180, back = hullDots(a).map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)])
    stray = Math.max(stray, ...back.map(p => gap(p, level)), ...level.map(p => gap(p, back)))
  }
  assert('crest: the rover keeps its shape at every tilt (each dot within a rover pixel of the level drawing)', stray <= 2.3, `worst ${stray.toFixed(2)} cells`)
  // its wheels rest on the drawn crest: a tyre dot never overlaps a crest dot, and a wheel on the ground sits on it;
  // no two rover dots crowd into one (attract, a full-gas run to its flip, another autopilot run)
  let overlap = 99, lift = 0, crowd = 99
  for (const seed of [ATTRACT_SEED, 3, 7]) {
    const run = newRun(seed)
    for (let i = 0; i < 60 * 40 && !run.over; i++) {
      step(run, seed === 3 ? GAS : driver(run))
      const { at, crest } = roverFrame(run)
      wheelHubs(run, at, crest).forEach(([hx, hy], w) => {
        let d = 99
        for (const [tx, ty] of TYRE) for (let c = 0; c < crest.rows.length; c++) d = Math.min(d, Math.hypot(c * crest.k + 1 - hx - tx, crest.rows[c] - hy - ty))
        overlap = Math.min(overlap, d)
        if (run.wheels[w].down) lift = Math.max(lift, d)
      })
      if (i % 15) continue
      const dots = roverLayers(run, at, crest).flatMap(l => l.sites ?? [])
      for (let p = 0; p < dots.length; p++) for (let q = p + 1; q < dots.length; q++) crowd = Math.min(crowd, Math.hypot(dots[p][0] - dots[q][0], dots[p][1] - dots[q][1]))
    }
  }
  assert('crest: a wheel never sinks into the crest line and a wheel on the ground rests on it (no gap)', overlap >= REST_D && lift <= REST_D + 1, `closest ${overlap.toFixed(2)}, grounded furthest ${lift.toFixed(2)} cells`)
  assert('crest: the rover never crowds two dots together', crowd >= 1.8, `closest pair ${crowd.toFixed(2)} cells`)

  // frame time: layers + sampling for live frames across a run (warm), the main-thread cost of the card
  resetCrest()
  for (let i = 0; i < 60; i++) at(i / 30)
  const ms: number[] = []
  for (let i = 0; i < 240; i++) { const t0 = performance.now(); at(2 + i / 30); ms.push(performance.now() - t0) }
  ms.sort((p, q) => p - q)
  const med = ms[ms.length >> 1], p95 = ms[Math.floor(ms.length * .95)]
  assert('crest: median card frame ≤ 4 ms (live-card budget)', med <= 4, `median ${med.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, ${buf.n} dots`)
  resetCrest()
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/crest.ts')) {
  const { assert, done } = (await import('./lib/check')).checker('crest')
  crestChecks(assert)
  done()
}
