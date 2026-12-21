/**
 * Slow-board first-draw regression checks (#781): verifies the DotCanvas reduced-motion re-prepare hold,
 * `revealBuffer` / worker `reveal` parity, `narrowForm` worker dispatch, chunked blue-noise warming,
 * `field.cells.{tones,inks}` parity, and `prepare()` / `localState()` behaviour across the warmed cards; the ALGORITHMS
 * warm-ups (sliced stipple, knot and frost) draw what a cold build draws, and CREST's attract loop is the same in the worker.
 *
 *   tsx scripts/verify/board-first-draw.ts
 */
import { blueNoise, blueNoiseReady, stepBlueNoise } from '../../src/engine/halftone/mask'
import { toDots } from '../../src/engine/buffer/dotBuffer'
import { maskByName, revealBuffer, revealDots } from '../../src/engine/motion'
import { sampleLayers, sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { DotInstance } from '../../src/engine/types'
import { keepStaticCanvas, skipsEntrance, staticFrameView } from '../../src/components/staticFrame'
import { createReplyGuard } from '../../src/components/workerGuard'
import { narrowForm, withChrome } from '../../src/widgets/chrome'
import { registerPresets, workerIds } from '../../src/widgets/registry'
import { handleSample } from '../../src/workers/protocol'
import type { WidgetPreset } from '../../src/widgets/types'
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'
import { freezeWallClock } from '../lib/freeze'
import { halftone, halftoneSteps, type HalftoneOptions } from '../../src/engine/halftone'
import { createRaster } from '../../src/engine/raster'
import { rngFor } from '../../src/engine/noise/dmath'
import { goldenRow, type Entry } from '../lib/goldenKey'

const sameDots = (a: DotInstance[], b: DotInstance[]): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i]
    if (p.x !== q.x || p.y !== q.y || p.r !== q.r || Math.abs(p.opacity - q.opacity) > 1e-6 || p.color !== q.color || p.join !== q.join || p.aspect !== q.aspect || p.rot !== q.rot) return false
  }
  return true
}

/** A worker reply's dot channels, read over its transferred bytes (the layout `dotBufferOver` lays down). */
const replyChannels = (reply: { bytes: ArrayBuffer; capacity: number; n: number; palette: readonly string[]; shape?: DotInstance['shape']; roundness?: number; pitch?: number }) => ({
  x: new Float32Array(reply.bytes, 0, reply.capacity),
  y: new Float32Array(reply.bytes, 4 * reply.capacity, reply.capacity),
  r: new Float32Array(reply.bytes, 8 * reply.capacity, reply.capacity),
  opacity: new Float32Array(reply.bytes, 12 * reply.capacity, reply.capacity),
  tone: new Uint8Array(reply.bytes, 16 * reply.capacity, reply.capacity),
  n: reply.n, capacity: reply.capacity, bytes: reply.bytes, palette: reply.palette as string[], shape: reply.shape, roundness: reply.roundness, pitch: reply.pitch,
})

export async function boardFirstDrawChecks(assert: Assert) {
  // 1) Chunked blue-noise warmer runs in bounded slices and produces the exact 64^2 rank table
  let bnSlices = 0
  if (!blueNoiseReady()) {
    while (stepBlueNoise(240)) bnSlices++
    bnSlices++
  }
  const bn = blueNoise(), seen = new Uint8Array(4096)
  for (let i = 0; i < bn.length; i++) seen[Math.floor(bn[i] * 4096)] = 1
  const allRanks = bn.length === 4096 && seen.every(v => v === 1) && !stepBlueNoise(240)
  assert('board first-draw: stepBlueNoise builds the 64x64 table in bounded slices with every rank once (#781)', allRanks && (bnSlices === 0 || bnSlices >= 10), `slices=${bnSlices}`)

  // 2a) an animated card off screen skips its board entrance (no invisible 30 fps redraws on the main thread); a card on
  //     screen, a static card (its sight isn't tracked: always on screen) and other transients keep theirs (#781)
  assert('board first-draw: an off-screen animated card skips its entrance; on-screen, static and other transients keep theirs (#781)',
    skipsEntrance('enter', true, false) && !skipsEntrance('enter', true, true) && !skipsEntrance('enter', false, true) && !skipsEntrance('spring', true, false) && !skipsEntrance(null, true, false))

  // 2) DotCanvas helpers: reduced-motion re-prepare hold and worker reply guard (including backward clock seeks)
  {
    const srcA = () => [], srcB = () => []
    const day0 = [{ x: 1, y: 1, r: 1, opacity: 1, color: '#fff' }]
    const day1 = [{ x: 2, y: 2, r: 1, opacity: 1, color: '#fff' }]
    const empty: DotInstance[] = []
    const mount = staticFrameView({ src: srcA, dots: empty }, srcA, empty, false, false)
    const ready0 = staticFrameView({ src: srcA, dots: day0 }, srcA, day0, true, false)
    const rePrep = staticFrameView({ src: srcA, dots: day0 }, srcA, empty, false, false)
    const ready1 = staticFrameView({ src: srcA, dots: day1 }, srcA, day1, true, false)
    const swap = staticFrameView({ src: srcA, dots: day0 }, srcB, empty, false, false)
    const live = staticFrameView({ src: srcA, dots: day0 }, srcA, empty, false, true)
    const holdOk = !keepStaticCanvas({ src: srcA, dots: empty }, srcA, false, false)
      && keepStaticCanvas({ src: srcA, dots: day0 }, srcA, false, false)
      && !keepStaticCanvas({ src: srcA, dots: day0 }, srcA, true, false)
      && !keepStaticCanvas({ src: srcA, dots: day0 }, srcB, false, false)
      && !keepStaticCanvas({ src: srcA, dots: day0 }, srcA, false, true)
    assert('board first-draw: static-frame hold keeps the last frame while prepare() re-warms under reduced motion (#781)',
      mount === empty && ready0 === day0 && rePrep === day0 && ready1 === day1 && swap === empty && live === empty && holdOk,
      `holdOk=${holdOk}`)

    // Sync first frame at t = 50, then X-ray seeks clock backwards to t = 5
    const g1 = createReplyGuard()
    g1.drewLocal()
    g1.requested(1, 5)
    const seekAfterSync = g1.accept(1)

    // In-flight worker request (seq 1 at t = 50) -> hover local draw -> backward seek (seq 2 at t = 5):
    // late reply seq 1 must be dropped; fresh reply seq 2 must pass
    const g2 = createReplyGuard()
    g2.requested(1, 50)
    g2.drewLocal()
    g2.requested(2, 5)
    const dropLatePreLocal = !g2.accept(1)
    const passFreshAfterSeek = g2.accept(2)

    // Backward seek with no local draw: in-flight seq 1 (t = 50) must not flash past seq 2 (t = 5)
    const g3 = createReplyGuard()
    g3.requested(1, 50)
    g3.requested(2, 5)
    const dropLatePreSeek = !g3.accept(1) && g3.accept(2)

    // Normal forward pipelining: seq 1 (t = 1) in flight while seq 2 (t = 1.08) is queued -> both pass
    const g4 = createReplyGuard()
    g4.requested(1, 1)
    g4.requested(2, 1.08)
    const forwardPipeline = g4.accept(1) && g4.accept(2)

    // Hover draws locally while seq 1 is in flight -> late seq 1 dropped; same-time re-request seq 2 passes; seq 0 ignored
    const g5 = createReplyGuard()
    g5.requested(1, 50)
    g5.drewLocal()
    g5.requested(0, 0)
    const dropHover = !g5.accept(1)
    g5.requested(2, 50)
    const sameTimePass = g5.accept(2)

    assert('board first-draw: worker reply guard rejects late pre-local replies and accepts replies after backward clock seek (#811)',
      seekAfterSync && dropLatePreLocal && passFreshAfterSeek && dropLatePreSeek && forwardPipeline && dropHover && sameTimePass,
      `seek=${seekAfterSync} preLocal=${dropLatePreLocal} fresh=${passFreshAfterSeek} preSeek=${dropLatePreSeek} fwd=${forwardPipeline} hover=${dropHover} sameT=${sameTimePass}`)
  }

  // Load boards lazily after blueNoise check so module-load timing stays isolated
  const [{ framesBoard, framesRain, resetFrames }, { framesCity, resetCity }, { framesCrossing, resetCrossing }, workerFrames] = await Promise.all([
    import('../../src/widgets/boards/frames'),
    import('../../src/widgets/boards/frames-night-card'),
    import('../../src/widgets/boards/frames-crossing-card'),
    import('../../src/widgets/boards/frames-worker-stub'),
  ])
  const [{ lvCorridor, lvVault }, { mirrorCamera, mirrorShadow }, { mirrorPond }, { xrayBelt, mosaicBoard }, { pondMaple, pondMapleMono }] = await Promise.all([
    import('../../src/widgets/boards/levels'),
    import('../../src/widgets/boards/mirror'),
    import('../../src/widgets/boards/mirror-pond'),
    import('../../src/widgets/boards/mosaic'),
    import('../../src/widgets/boards/pond/maple'),
  ])
  const { resetXray, xrayInput } = await import('../../src/widgets/boards/mosaic-xray')
  const { sqAmmann } = await import('../../src/widgets/boards/squaresAmmann')
  const { algoStipple, algoCollapse, algoAggregate, algorithmsBoard } = await import('../../src/widgets/boards/algorithms')

  // 3) revealBuffer matches revealDots dot-for-dot (plain cards, inked cards, and squares ext channels)
  {
    const bad: string[] = []
    for (const p of [lvCorridor, pondMaple, sqAmmann]) {
      const ls = withChrome(p)({ t: 1.2, frame: 10, data: { ...p.defaults }, grid: p.grid, pure: true })
      const baseBuf = sampleLayersInto(ls, p.grid, p.style, dot480)
      const baseDots = toDots(baseBuf)
      const pitch = p.grid.pitch ?? dot480.gridPx
      for (const maskName of ['bayer', 'ign'] as const) {
        for (const exit of [false, true]) {
          for (const pv of [0, 0.25, 0.6, 1]) {
            const copy = sampleLayersInto(ls, p.grid, p.style, dot480)
            const opts = { p: pv, mask: maskByName(maskName), cols: p.grid.cols, rows: p.grid.rows, pitch, edge: .06, exit }
            const got = toDots(revealBuffer(copy, opts))
            const want = revealDots(baseDots, opts)
            if (!sameDots(got, want)) bad.push(`${p.id} ${maskName} exit=${exit} p=${pv}: ${got.length} vs ${want.length}`)
          }
        }
      }
    }
    assert('board first-draw: revealBuffer matches revealDots across plain, inked and squares frames (#781)', !bad.length, bad.slice(0, 3).join('; '))
  }

  // 4) Worker protocol supports req.reveal and narrowForm dispatch (frames-worker-stub parity)
  {
    registerPresets([...framesBoard, lvCorridor, xrayBelt, pondMaple, pondMapleMono])
    const stubOk = workerFrames.framesBoard.length === framesBoard.length
      && workerFrames.framesBoard.every((p, i) => p.id === framesBoard[i].id)
    const narrowRegOk = framesBoard.every(p => workerIds.get(withChrome(p)) === p.id && workerIds.get(withChrome(narrowForm(p))) === p.id)
    const narrowCard = narrowForm(framesCity)
    const reply = handleSample({
      kind: 'sample', card: 1, seq: 1, preset: framesCity.id, t: 2.5, frame: 30,
      data: { ...framesCity.defaults }, grid: narrowCard.grid, style: narrowCard.style, theme: dot480,
      reveal: { p: 0.45, mask: 'bayer', edge: .06 },
    })
    let workerMatch = false
    if (reply.kind === 'frame') {
      const refBuf = sampleLayersInto(withChrome(narrowCard)({ t: 2.5, frame: 30, data: { ...framesCity.defaults }, grid: narrowCard.grid }), narrowCard.grid, narrowCard.style, dot480)
      revealBuffer(refBuf, { cols: narrowCard.grid.cols, rows: narrowCard.grid.rows, pitch: narrowCard.grid.pitch ?? dot480.gridPx, p: 0.45, mask: maskByName('bayer'), edge: .06 })
      const gotBuf = { ...refBuf, n: reply.n }
      const view = toDots({
        x: new Float32Array(reply.bytes, 0, reply.capacity),
        y: new Float32Array(reply.bytes, 4 * reply.capacity, reply.capacity),
        r: new Float32Array(reply.bytes, 8 * reply.capacity, reply.capacity),
        opacity: new Float32Array(reply.bytes, 12 * reply.capacity, reply.capacity),
        tone: new Uint8Array(reply.bytes, 16 * reply.capacity, reply.capacity),
        n: reply.n, capacity: reply.capacity, bytes: reply.bytes, palette: reply.palette,
        shape: reply.shape, roundness: reply.roundness, pitch: reply.pitch,
      })
      workerMatch = gotBuf.n === refBuf.n && sameDots(view, toDots(refBuf))
    }
    const zeroReply = handleSample({
      kind: 'sample', card: 2, seq: 1, preset: lvCorridor.id, t: 0, frame: 0,
      data: {}, grid: lvCorridor.grid, style: lvCorridor.style, theme: dot480,
      reveal: { p: 0, mask: 'bayer', edge: .06 },
    })
    assert('board first-draw: worker protocol handles narrowForm and reveal requests bit-identically (#781)',
      stubOk && narrowRegOk && workerMatch && zeroReply.kind === 'frame' && zeroReply.n === 0,
      `stub=${stubOk} reg=${narrowRegOk} match=${workerMatch} p0=${zeroReply.kind === 'frame' ? zeroReply.n : zeroReply.kind}`)
  }

  // 4b) mirror-pond builds its koi scene in slices (#707): its first task does not build the whole scene, and the frames
  //     drawn after the warm-up match goldens/mirror.json (koiPondSteps ≡ createKoiPond is workshop-first-draw's check)
  {
    const { mirrorPondBuilt } = await import('../../src/widgets/boards/mirror-pond')
    const cold = !mirrorPondBuilt(), run = mirrorPond.prepare?.({ ...mirrorPond.defaults }, false) as { step?: () => boolean } | undefined
    let tasks = run?.step ? 1 : 0
    const more = run?.step ? run.step() : false, afterFirst = mirrorPondBuilt()
    if (more) while (run!.step!() && tasks < 2000) tasks++
    const Real = Date
    freezeWallClock()
    let same = false
    try {
      const want = (JSON.parse(readFileSync('goldens/mirror.json', 'utf8')) as { presets: Record<string, Record<string, Entry>> }).presets['mirror-pond'], row = goldenRow(mirrorPond)
      same = Object.keys(want).every(t => row[t]?.hash === want[t].hash && row[t]?.dots === want[t].dots)
    } finally { globalThis.Date = Real }
    const warm = mirrorPond.prepare?.({ ...mirrorPond.defaults }, false) === undefined
    assert('board first-draw: mirror-pond builds its koi scene in slices, then is warm, and its frames match the golden (#707)',
      (!cold || (!afterFirst && tasks > 2)) && warm && same && tasks < 2000, `${cold ? `${tasks} tasks, built after the first: ${afterFirst}` : 'already warm'}; golden ${same}`)
  }

  // 4c) mirror-camera's stills in slices (#707): halftoneSteps ≡ halftone on any raster, the stills the warm-ups bake ≡
  //     the ones a frame bakes in one go, and the first-draw warm-up's tasks stay small
  {
    const rand = rngFor(707, 3), bad: string[] = []
    for (let t = 0; t < 24; t++) {
      const cols = 6 + Math.floor(rand() * 60), rows = 6 + Math.floor(rand() * 60), r = createRaster({ cols, rows }, 'card', t % 3 ? [Math.floor(rand() * 4), Math.floor(rand() * 4), cols - 1 - Math.floor(rand() * 4), rows - 1 - Math.floor(rand() * 4)] : undefined)
      for (let i = 0; i < r.data.length; i++) r.data[i] = rand() < .2 ? 0 : rand() * 1.2 - .1
      const o: HalftoneOptions = { step: t % 2 ? 2 : 1, levels: 2 + (t % 6), mode: t % 4 === 3 ? 'area' : 'size', frame: t, radius: 2 + (t % 5) }
      const one = halftone(r, o), sl = halftoneSteps(r, o)
      let n = 0
      while (sl.step(1 + (t % 7)) && n < 1e4) n++
      const got = sl.result()!, diff = one.data.findIndex((v, i) => !Object.is(v, got.data[i]))
      if (diff >= 0 || JSON.stringify(one.bounds) !== JSON.stringify(got.bounds)) bad.push(`${t}: cell ${diff}`)
    }
    const { mirrorCameraHooks: MC, mirrorPortrait } = await import('../../src/widgets/boards/mirror')
    for (const eyes of [1, 0]) {
      let got: number[] = []
      const step = MC.stillSteps(eyes, (_r, h) => { got = [...h.data] })
      while (step()) { /* slices */ }
      const want = halftone(mirrorPortrait(eyes), { step: 2, levels: 6 }).data
      if (got.length !== want.length || want.some((v, i) => !Object.is(v, got[i]))) bad.push(`still eyes=${eyes}`)
    }
    // from a cold open still: an earlier group in this process may have baked it (and part of the blue-noise table),
    // which left a warm-up of one task that says nothing about slicing
    MC.forgetOpen()
    const run = mirrorCamera.prepare?.({ ...mirrorCamera.defaults }, false) as { step?: () => boolean } | undefined
    // on a clock that moves 1 ms a read, so a task's 4 ms budget is a few slices on any runner (a warm JIT baked the
    // whole still inside one real 4 ms budget on CI, which read as one task)
    let worst = 0, tasks = 0
    const realNow = performance.now.bind(performance)
    let fake = 0
    Object.defineProperty(performance, 'now', { value: () => ++fake, configurable: true, writable: true })
    try {
      if (run?.step) for (let more = true; more && tasks < 2000; tasks++) { const a = realNow(); more = run.step(); worst = Math.max(worst, realNow() - a) }
    } finally { delete (performance as { now?: unknown }).now } // the own property goes; the prototype's now is back
    // 4 ms a task plus one slice (a few ms); the one-shot bakes were 30 to 40 ms each in Node
    assert('board first-draw: halftoneSteps ≡ halftone and mirror-camera\'s stills in slices ≡ its one-shot stills (#707)',
      !bad.length, bad.join('; ') || '24 rasters, 2 stills')
    // the slice count, not wall time, is the rule here (this group shares the runner): the old one-shot warm-up was 1 task
    assert('board first-draw: mirror-camera\'s warm-up runs in slices, more than one task where it was one (#707)',
      !run || tasks >= 2, run ? `${tasks} warm-up tasks, longest ${worst.toFixed(1)} ms (info)` : 'already warm')
  }

  // 5) prepare() runners finish in bounded steps and return undefined once warm
  {
    const targets: WidgetPreset[] = [framesRain, framesCity, framesCrossing, mirrorCamera, mirrorShadow, mirrorPond, lvCorridor, lvVault, xrayBelt, sqAmmann, algoStipple, algoCollapse, algoAggregate]
    const bad: string[] = []
    for (const p of targets) {
      const run = p.prepare?.({ ...p.defaults }, false) as ({ step?: () => boolean } | undefined)
      let slices = 0
      if (run?.step) {
        while (slices < 400) {
          slices++
          if (!run.step()) break
        }
      }
      const warmAgain = p.prepare?.({ ...p.defaults }, false) === undefined
      if (!warmAgain || slices >= 400) bad.push(`${p.id}: slices=${slices} warm=${warmAgain}`)
    }
    assert('board first-draw: every warmed preset finishes prepare() cleanly and returns undefined once warm (#781)', !bad.length, bad.join('; ') || `${targets.length} presets`)
  }

  // 6) field.cells.{tones,inks} direct path matches fallback toneOf/inkOf path pixel for pixel
  {
    const cards: WidgetPreset[] = [pondMaple, pondMapleMono, mirrorCamera, xrayBelt, narrowForm(framesRain), narrowForm(framesCity), narrowForm(framesCrossing)]
    const bad: string[] = []
    for (const p of cards) {
      const ctx = { t: 1.5, frame: 18, data: { ...p.defaults }, grid: p.grid, pure: true }
      const ls = withChrome(p)(ctx)
      const fast = sampleLayers(ls, p.grid, p.style, dot480)
      const slowLayers = ls.map(l => {
        if (!l.field.cells) return l
        const fn = l.field
        const stripped = ((u: number, v: number, du?: number, dv?: number) => fn(u, v, du, dv)) as typeof fn
        if (fn.bounds) stripped.bounds = fn.bounds
        return { ...l, field: stripped }
      })
      const slow = sampleLayers(slowLayers, p.grid, p.style, dot480)
      if (!sameDots(fast, slow)) bad.push(`${p.id}: ${fast.length} vs ${slow.length}`)
    }
    assert('board first-draw: field.cells tones and inks match callback fallback dot for dot (#781)', !bad.length, bad.join('; ') || `${cards.length} cards`)
  }

  // 7) localState stays false while pristine, flips true after interaction, and resets cleanly
  {
    // 7) localState stays false while pristine, flips true after interaction, and resets cleanly;
    //    and a fresh hold after worker idle gap does not rewind xray-belt to S.lastT (#811)
    resetFrames(); resetCity(); resetCrossing(); resetXray()
    const clean = !framesRain.localState?.() && !framesCity.localState?.() && !framesCrossing.localState?.() && !xrayBelt.localState?.()
    xrayInput({ t: 1, data: {}, grid: xrayBelt.grid })
    const hold = xrayInput({ t: 10, data: {}, grid: xrayBelt.grid, pointers: [{ id: 1, x: 70, y: 60, vx: 0, vy: 0, pressure: 1, down: true, up: false, inside: true, tDown: 9.95, tUp: 0 }] })
    const noRewind = Math.abs(hold.s - 9.95) < 0.01 && !hold.running
    resetXray()
    xrayInput({ t: 1, data: { belt: 1 }, grid: xrayBelt.grid, focus: 'belt' })
    const dirtyXray = !!xrayBelt.localState?.()
    resetXray()
    const cleanAfter = !xrayBelt.localState?.()
    assert('board first-draw: localState toggles cleanly and xray-belt hold after worker idle does not rewind (#781, #811)', clean && noRewind && dirtyXray && cleanAfter, `s=${hold.s.toFixed(2)}`)
  }
  // 8) ALGORITHMS (#781): the sliced warm-ups (above) leave the same moon, knot and frost as a cold build (a fresh module
  //    copy, as goldens and exports draw it), and the engine's split Lloyd iteration matches the whole one bit for bit
  {
    const cold = (await import('../../src/widgets/boards/algorithms.ts?cold' as string)) as { algorithmsBoard: WidgetPreset[] }
    const bad: string[] = []
    for (const t of [0, 1.3, 5, 9.2, 21]) for (let i = 0; i < algorithmsBoard.length; i++) {
      const a = algorithmsBoard[i], b = cold.algorithmsBoard[i], ctx = { t, frame: Math.round(t * 30), data: {}, grid: a.grid, pure: true }
      if (!sameDots(sampleLayers(withChrome(a)(ctx), a.grid, a.style, dot480), sampleLayers(withChrome(b)(ctx), b.grid, b.style, dot480))) bad.push(`${a.id} t=${t}`)
    }
    const { stipple } = await import('../../src/engine/algo/stipple')
    const mk = () => stipple({ w: 90, h: 90, n: 400, seed: 3, iterations: 8, density: (x, y) => Math.max(0, 1 - Math.hypot(x - 45, y - 45) / 44) })
    const whole = mk(), split = mk()
    let warmSteps = 0
    while (split.warm(8, 333)) warmSteps++
    for (let k = 0; k <= 8; k++) { const p = whole.frame(k), q = split.frame(k); if (p.some((v, j) => v !== q[j])) bad.push(`stipple frame ${k}`) }
    assert('board first-draw: ALGORITHMS warm-ups draw what a cold build draws; a split Lloyd iteration is the whole one (#781)', !bad.length && warmSteps > 8, bad.slice(0, 4).join('; ') || `${warmSteps} stipple slices`)
  }

  // 9) CREST (#781): the attract loop goes to the sampling worker only for a visitor with no best and no run, and the
  //    worker's copy (which can't read the best) draws the attract frames the main thread does
  {
    const g = globalThis as { WorkerGlobalScope?: unknown; localStorage?: unknown }
    g.WorkerGlobalScope = function WorkerGlobalScope() {}
    const inWorker = (await import('../../src/widgets/boards/levels-crest.ts?worker' as string)) as { lvCrest: WidgetPreset }
    delete g.WorkerGlobalScope
    const { lvCrest, resetCrest } = await import('../../src/widgets/boards/levels-crest')
    resetCrest()
    registerPresets([lvCrest])
    const bad: string[] = []
    for (const t of [0, .4, 3.25, 11, 23.9]) {
      const ctx = { t, frame: Math.round(t * 60), data: { ...lvCrest.defaults }, grid: lvCrest.grid }
      if (!sameDots(sampleLayers(withChrome(lvCrest)(ctx), lvCrest.grid, lvCrest.style, dot480), sampleLayers(withChrome(inWorker.lvCrest)(ctx), lvCrest.grid, lvCrest.style, dot480))) bad.push(`t=${t}`)
    }
    const idle = lvCrest.localState?.() === false, worker = workerIds.get(withChrome(lvCrest)) === lvCrest.id
    lvCrest.layers({ t: 24.5, frame: 1470, data: { gas: 1, brake: 0 }, grid: lvCrest.grid })
    const playing = lvCrest.localState?.() === true
    resetCrest()
    assert('board first-draw: CREST draws its attract loop in the worker and keeps runs on the main thread (#781)', !bad.length && idle && worker && playing,
      `mismatch ${bad.join(',') || 'none'} idle=${idle} worker=${worker} playing=${playing}`)
  }

  // 10) A static card's entrance frames come from the worker (#794): each one is the buffer reveal of the card's frame,
  //    dot for dot (as a live card's are; the old DotInstance reveal differs only where a Float32 position rounds onto a
  //    cell edge, a dot that shows one frame sooner), and DotCanvas's static transient (useStaticFrames.ts) asks the worker for them
  {
    const statics = mosaicBoard.filter(p => !p.animated && !p.clock && !p.media)
    registerPresets(statics)
    const bad: string[] = []
    for (const p of statics) {
      const pitch = p.grid.pitch ?? dot480.gridPx, data = { ...p.defaults }
      for (const pv of [0, .2, .55, .9]) {
        const reply = handleSample({ kind: 'sample', card: 9, seq: 1, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: dot480, reveal: { p: pv, mask: 'bayer', edge: .06 } })
        const shown = sampleLayersInto(withChrome(p)({ t: 0, frame: 0, data, grid: p.grid }), p.grid, p.style, dot480)
        const want = toDots(revealBuffer(shown, { p: pv, mask: maskByName('bayer'), cols: p.grid.cols, rows: p.grid.rows, pitch, edge: .06 }))
        if (reply.kind !== 'frame') { bad.push(`${p.id}: ${reply.kind}`); break }
        const got = toDots(replyChannels(reply))
        if (!sameDots(got, want)) { bad.push(`${p.id} p=${pv}: ${got.length} vs ${want.length}`); break }
      }
    }
    const src = readFileSync(new URL('../../src/components/useStaticFrames.ts', import.meta.url), 'utf8')
    // the hook's body asks the worker, and DotCanvas still calls the hook (the parity loop above calls the sampler directly)
    const called = /\buseStaticFrames\(\{/.test(readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8'))
    const asks = called && /transient === 'enter' && !webgl && layers && visible > WORKER_ENTER_DOTS \? remoteSampler\(layers/.test(src) && /remote\.request\(t, 0, raw[^\n]*\{ p, mask: enterSpec\?\.mask, edge: \.06 \}\); return \}/.test(src)
    assert('board first-draw: static cards take their entrance frames from the worker, each the reveal of the card frame (#794)', statics.length > 3 && !bad.length && asks, bad.slice(0, 3).join('; ') || `${statics.length} cards, worker path ${asks}`)
  }
}

if (/verify[\\/]board-first-draw\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('board first-draw')
  await boardFirstDrawChecks(assert)
  done('board first-draw checks passed')
}
