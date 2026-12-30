/**
 * A pond card that comes back after a gap (#794): board time runs on while a card is away (scrolled off, or the visitor
 * on a card page and then Back), and its first live frame used to replay the whole gap in one task (150 to 320 ms on a
 * desktop at 4x CPU, 5 s away). Now a live frame past `RESUME_GAP` goes on one step from where the world was
 * (`worldAt`'s `resume`, src/engine/physics/world.ts).
 *
 * For every pond card with a world, on its live frames (the card's grid, as DotCanvas sends them):
 * - the frame after a 30 s gap, and after a seek back, takes at most `RESUME_GAP` of steps, shows the next step of the
 *   run it left, and the frames after it run at the usual rate;
 * - a run with no gap is the pristine run at board time, frame for frame (nothing changes while a card stays on screen);
 * - a draw-only call (X-ray, a description) moves nothing and draws board time, as a fresh world does; reduced motion
 *   keeps its still at board time.
 * And a heal that ends after slow frames (time dropped) picks the pristine run up where the live run is, without
 * replaying the dropped time; koi's warm-up asks for the time the next frame will show (`worldTime`).
 * The physics board's worlds and mirror-pond's (round 2) run the same gap checks. And for every world that heals, a
 * 6 s drag: the touch's frames step only the live run, and no frame after it (the wait, the heal) takes more than
 * `RESUME_GAP` of pristine steps (the heal's first frame replayed the whole touch: 1265 steps on plankton after 10 s),
 * the card ends on its loop, and the heal starts when it does without `resume` (reduced motion), after a 6 s and a 1 s
 * drag.
 *
 *   tsx scripts/verify/pond-resume.ts
 */
import { freezeWallClock } from '../lib/freeze'
import { checker, type Assert } from '../lib/check'
import { RESUME_GAP, worldAt, worldReset, worldStep, worldTime, type FrameInput, type World } from '../../src/engine/physics/world'
import { simAtStep, simReset, simStep } from '../../src/engine/sim/sim'
import { withChrome, type WidgetContext, type WidgetPreset } from '../../src/widgets/types'

/** The pond cards with a world, in the order of `pondWorlds` (the waterfall and the maples have none). */
const WORLD_CARDS = ['pond-koi', 'pond-jelly', 'pond-slime', 'pond-fireflies', 'pond-murmur', 'pond-terrarium', 'pond-marble', 'pond-plankton', 'pond-turing', 'pond-flow']

export async function pondResumeChecks(assert: Assert): Promise<void> {
  freezeWallClock()
  const { pondBoard, pondWorlds } = await import('../../src/widgets/boards/pond/index')
  const { physicsBoard, physicsWorlds } = await import('../../src/widgets/boards/physics')
  const { mirrorPond, getMirrorPondWorld } = await import('../../src/widgets/boards/mirror-pond')
  const pond = WORLD_CARDS.map((id, i) => ({ p: pondBoard.find(q => q.id === id) as WidgetPreset, w: pondWorlds[i] }))
  const cards = [...pond, ...physicsWorlds.map((w, i) => ({ p: physicsBoard[i], w })), { p: mirrorPond, w: getMirrorPondWorld().world }]
  const fresh = (w: World) => { worldReset(w); simReset(w.sim) }
  const live = (p: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}) => withChrome(p)({ t, grid: p.grid, data: {}, ...extra })
  /** Live frames at the card's rate from `t0` for `secs`; returns the last frame's t. */
  const run = (p: WidgetPreset, t0: number, secs: number) => { const fps = p.fps ?? 12; let t = t0; for (let k = 0; k <= secs * fps; k++) live(p, (t = t0 + k / fps)); return t }
  const loop = (w: World) => [Math.round((w.spec.lead ?? 0) / w.spec.dt), Math.round((w.spec.period ?? Infinity) / w.spec.dt)]
  /** Step `n` folded into the loop, and the steps from `a` forward to `b` round it. */
  const fold = (w: World, n: number) => { const [start, len] = loop(w); return Number.isFinite(len) ? start + (((n - start) % len) + len) % len : n }
  const ahead = (w: World, a: number, b: number) => { const [, len] = loop(w); return Number.isFinite(len) ? (((b - a) % len) + len) % len : b - a }

  const gapBad: string[] = [], seekBad: string[] = [], rateBad: string[] = [], steadyBad: string[] = [], pureBad: string[] = []
  const pure: { p: WidgetPreset; t: number; xray: string }[] = []
  let worstGap = 0
  for (const { p, w } of cards) {
    const fps = p.fps ?? 12, dt = w.spec.dt, cap = Math.ceil(RESUME_GAP / dt)
    // the usual run: its first frame starts where the run stands (the warm-up left it at the loop start) and replays
    // nothing (#936), then frames with no gap step the pristine run at board time less a fixed skew, frame for frame
    fresh(w)
    simAtStep(w.sim, loop(w)[0])
    const pre = w.sim.stepsTaken
    live(p, 10)
    const firstSteps = w.sim.stepsTaken - pre, firstStep = worldStep(w, 10), skew0 = w.skew
    // a frame again at the same board time (a re-render) moves nothing, though t - skew rounds a hair below the last
    const again = w.sim.stepsTaken
    live(p, 10)
    if (w.sim.stepsTaken !== again || worldStep(w, 10) !== firstStep) steadyBad.push(`${p.id}: a frame again at the same time went on to step ${worldStep(w, 10)}`)
    let t = run(p, 10 + 1 / fps, 1.5)
    if (firstSteps || firstStep !== loop(w)[0] || w.skew !== skew0 || worldStep(w, t) !== simStep(w.sim, t - w.skew)) steadyBad.push(`${p.id}: first frame ${firstSteps} steps at step ${firstStep}, skew ${skew0.toFixed(3)} then ${w.skew.toFixed(3)} s`)
    // 30 s away: the first frame back
    const before = worldStep(w, t), want = worldTime(w, t + 30), taken = w.sim.stepsTaken
    live(p, (t += 30))
    const steps = w.sim.stepsTaken - taken
    worstGap = Math.max(worstGap, steps)
    if (steps > cap || w.lastT !== want) gapBad.push(`${p.id}: ${steps} steps (cap ${cap})${w.lastT !== want ? ', not the time worldTime gave' : ''}`)
    const at = worldStep(w, t)
    if (at !== fold(w, before + 1)) gapBad.push(`${p.id}: step ${at} after ${before}`)
    // a draw-only frame (X-ray a second behind, a description at 0) moves nothing and draws board time
    const skew = w.skew, lastT = w.lastT, xray = JSON.stringify(live(p, t - .9, { pure: true }))
    withChrome(p)({ t: 0, data: {} })
    if (w.skew !== skew || w.lastT !== lastT) pureBad.push(`${p.id} moved its clock`)
    pure.push({ p, t: t - .9, xray })
    // then the usual rate: 1 s of frames moves the run 1 s on
    const t1 = run(p, t + 1 / fps, 1), moved = ahead(w, at, worldStep(w, t1))
    if (Math.abs(moved - Math.round((t1 - t) / dt)) > 1) rateBad.push(`${p.id}: ${moved} steps in ${(t1 - t).toFixed(2)} s`)
    // a seek back (X-ray's scrubber, then live again): no replay either
    const back = w.sim.stepsTaken
    live(p, t1 - 12)
    if (w.sim.stepsTaken - back > cap) seekBad.push(`${p.id}: ${w.sim.stepsTaken - back} steps`)
    fresh(w)
  }
  assert(`pond resume: a card's first live frame after 30 s away (pond, physics, mirror-pond) takes at most ${RESUME_GAP} s of steps and shows the next step of the run it left (#794)`, !gapBad.length && worstGap > 0, gapBad.join('; ') || `worst ${worstGap} steps`)
  assert('pond resume: after it, 1 s of frames moves the run 1 s (± 1 step)', !rateBad.length, rateBad.join('; '))
  assert('pond resume: a seek back on live frames goes on from where the run was (no replay)', !seekBad.length, seekBad.join('; '))
  assert('pond resume: a first live frame starts at the loop start with no steps, a frame again at that time moves nothing, and frames with no gap follow the pristine run (#936)', !steadyBad.length, steadyBad.join('; '))
  // the same draw-only frames from fresh worlds (no gap behind them)
  for (const { p, t, xray } of pure) { fresh(cards.find(c => c.p === p)!.w); if (JSON.stringify(live(p, t, { pure: true })) !== xray) pureBad.push(`${p.id} differs from a fresh world`) }
  for (const { w } of cards) fresh(w)
  assert('pond resume: a draw-only call after a gap moves nothing and draws board time, as a fresh world does', !pureBad.length, pureBad.join(', '))

  // reduced motion: the still stays at board time after a gap on the card's clock
  {
    const { p, w } = cards[3] // fireflies: a fixed still time under reduced motion
    fresh(w)
    const rest = JSON.stringify(live(p, 5, { reducedMotion: true }))
    run(p, 10, 1); live(p, 50)
    const after = JSON.stringify(live(p, 51, { reducedMotion: true }))
    assert('pond resume: reduced motion keeps its still after a gap (resume is off there)', w.skew > 0 && rest === after, `skew ${w.skew.toFixed(2)} s`)
    fresh(w)
  }

  // a long touch, then the wait and the heal: no frame replays the touch, and the heal starts when it did. The cards'
  // wiring is checked above; here the world runner is driven at the card's rate (no drawing, so it runs fast).
  {
    /** A hand in world units that keeps moving (each world reads it in its own way; down is enough to touch it). */
    const hand = (k: number): FrameInput => ({ pointers: [{ id: 1, x: 8 + 20 * Math.abs(Math.sin(k / 15)), y: 8 + 10 * Math.abs(Math.sin(k / 23)), down: true }] })
    /**
     * 1 s untouched, `secs` of drag, then frames until it heals, at `fps`: pristine steps in the touch's later frames,
     * the worst frame after it, when the heal started (from the last input) and whether the world is on its loop after.
     * `resume` off is the heal as it was (and as reduced motion has it).
     */
    const drag = (w: World, fps: number, secs: number, resume: boolean, t0 = 10) => {
      let t = t0, touchSteps = 0, worst = 0, healAt = NaN
      for (let k = 0; k <= fps; k++) worldAt(w, (t += 1 / fps), undefined, false, resume)
      // the world time its first frame showed: on the card's clock that is the loop start (#936)
      const first = resume ? w.lastT - 1 : t0 + 1 / fps
      for (let k = 0; k <= secs * fps; k++) { const n = w.sim.stepsTaken; worldAt(w, (t += 1 / fps), hand(k), false, resume); if (k) touchSteps += w.sim.stepsTaken - n }
      const last = t
      for (let k = 0; k < 60 * fps && (w.mode !== 'pristine' || k < 2); k++) {
        const n = w.sim.stepsTaken
        worldAt(w, (t += 1 / fps), undefined, false, resume)
        worst = Math.max(worst, w.sim.stepsTaken - n)
        if (w.mode === 'heal' && healAt !== healAt) healAt = t - last
      }
      const healed = w.mode === 'pristine', onLoop = healed && worldStep(w, t) === simStep(w.sim, t - w.skew)
      return { touchSteps, worst, healAt, healed, onLoop, first }
    }
    const healBad: string[] = [], touchBad: string[] = [], lateBad: string[] = [], SLOW = new Set(['pond-murmur', 'pond-plankton', 'pond-flow'])
    let worstHeal = 0
    for (const { p, w } of cards) {
      if (!Number.isFinite(w.spec.idle ?? 3)) continue // never heals (splash, pit)
      const cap = Math.ceil(RESUME_GAP / w.spec.dt), fps = p.fps ?? 12
      // the long drag on every world; the timing against the runner without `resume` (both drags, and the heal that
      // replays the touch) on all but the three whose steps are slow (the same runner path, 3 times the check's time)
      for (const secs of SLOW.has(p.id) ? [6] : [6, 1]) {
        fresh(w)
        const r = drag(w, fps, secs, true)
        fresh(w)
        // without resume from the same place in the loop, so the touch meets the same stretch of the run
        const was = SLOW.has(p.id) ? r : drag(w, fps, secs, false, r.first - 1 / fps)
        fresh(w)
        if (secs === 6) {
          worstHeal = Math.max(worstHeal, r.worst / cap)
          if (!r.onLoop || r.worst > cap) healBad.push(`${p.id}: ${r.worst} steps in one frame (cap ${cap})${r.healed ? r.onLoop ? '' : ', off its loop' : ', never healed'}`)
          if (r.touchSteps) touchBad.push(`${p.id}: ${r.touchSteps}`)
        }
        // the wait after the last input (or the last busy step), as the card's text says
        if (!was.healed || Math.abs(r.healAt - was.healAt) > 1.5 / fps) lateBad.push(`${p.id} after ${secs} s: ${r.healAt.toFixed(2)} s, was ${was.healAt.toFixed(2)} s`)
      }
    }
    assert(`world resume: after a 6 s drag no frame (the wait, the heal) takes more than ${RESUME_GAP} s of pristine steps, and the card heals onto its loop (#794)`, !healBad.length, healBad.join('; ') || `worst ${(worstHeal * 100).toFixed(0)}% of the cap`)
    assert('world resume: a touch\'s frames step only the live run (they cost what they did)', !touchBad.length, touchBad.join('; '))
    assert('world resume: after a 6 s and a 1 s drag the heal starts when it did without resume (the wait after the last input)', !lateBad.length, lateBad.join('; '))
  }

  // a heal after slow frames: the live run dropped time, so its step is behind board time; the pristine run picks up there
  {
    const { p, w } = cards[4] // murmur
    fresh(w)
    let t = run(p, 10, .5), last = 0
    for (let k = 0; k < 4; k++) live(p, (t += 1 / 24), { pointers: [{ id: 1, x: 72, y: 80, down: true, inside: true, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 }] })
    const touched = w.mode !== 'pristine'
    for (let k = 0; k < 120 && w.mode !== 'pristine'; k++) { const n = w.sim.stepsTaken; live(p, (t += .4)); last = w.sim.stepsTaken - n }
    const healed = w.mode === 'pristine', liveN = w.liveN, cap = Math.ceil(RESUME_GAP / w.spec.dt) + (w.spec.maxLiveSteps ?? 8)
    assert('pond resume: a heal that ends after slow frames (time dropped) picks the pristine run up at the live step, without replaying the dropped time',
      touched && healed && w.dropped > 0 && last <= cap && worldStep(w, t) === liveN, `${last} steps in the frame that ended the heal (cap ${cap}), ${w.dropped} steps dropped`)
    fresh(w)
  }
}

if (/verify[\\/]pond-resume\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('pond resume')
  await pondResumeChecks(assert)
  done('pond resume checks passed')
}
