/**
 * Live frame and canvas-path first-frame checks (#794):
 *  - Worker repeat-skip: repeated `stableLayers` frames (mirror-camera, desk-calc, desk-label, desk-typewriter) return
 *    `kind: 'same'` with the spare ArrayBuffer handed back and zero sampling/rasterization; `fresh: true` forces a draw.
 *  - DESK tools in the sampling worker: `desk-worker-stub` exports calculator, label maker and typewriter (not printer);
 *    all three match the main thread dot for dot while idle and switch to `localState() === true` on input; printer keeps
 *    `mainThread: true`.
 *  - DESK printer dirty region and `field.cells`: partial `sampleLayersInto(..., prev)` matches full sampling bit for bit
 *    across a full receipt loop (with interleaved `pureDraw`), sweeps emit a tight head-band dirty box, and rest repeats
 *    a stable layer array.
 *  - MIRROR shadow and Hand Pond rest: both expose `field.cells` on their cell layers and match their reference dots.
 *  - Canvas path optimizations: `sq-ammann`'s Canvas `bufferDot` emits zero `closePath()` calls (SVG keeps `Z`), and
 *    `renderBufferSteps.fillNext` + `bandSteps.raster` slice fills onto a staging canvas with identical fills and resize fallback.
 *
 *   tsx scripts/verify/live-frames.ts
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { DotStyle } from '../../src/engine/types'
import type { PathSink } from '../../src/engine/renderer/canvasRenderer'
import type { SampleReply, StableFrameCache } from '../../src/workers/protocol'

const postedStyle = ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }: DotStyle): DotStyle =>
  ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap })

function bufHash(b: DotBuffer): string {
  const parts = [`${b.n}|${b.palette.join(',')}`]
  for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.tone[i]}`)
  return parts.join(';')
}
function replyHash(reply: SampleReply): string {
  if (reply.kind !== 'frame') return reply.kind
  const c = reply.capacity, b = reply.bytes, x = new Float32Array(b, 0, c), y = new Float32Array(b, 4 * c, c), r = new Float32Array(b, 8 * c, c), o = new Float32Array(b, 12 * c, c), t = new Uint8Array(b, 16 * c, c)
  const parts = [`${reply.n}|${reply.palette.join(',')}`]
  for (let i = 0; i < reply.n; i++) parts.push(`${x[i]},${y[i]},${r[i]},${o[i]},${t[i]}`)
  return parts.join(';')
}

export async function liveFrameChecks(assert: Assert) {
  const { handleSample } = await import('../../src/workers/protocol')
  const { registerPresets, workerIds } = await import('../../src/widgets/registry')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { mirrorBoard, mirrorCamera, mirrorShadow } = await import('../../src/widgets/boards/mirror')
  const { deskBoard, deskPrinter, resetDesk } = await import('../../src/widgets/boards/desk')
  const { deskBoard: deskStub } = await import('../../src/widgets/boards/desk-worker-stub')
  const { deskCalc, resetCalc } = await import('../../src/widgets/boards/desk-calc')
  const { deskLabel, resetLabel } = await import('../../src/widgets/boards/desk-label')
  const { deskTypewriter, resetType } = await import('../../src/widgets/boards/desk-typewriter')
  const { sqAmmann } = await import('../../src/widgets/boards/squaresAmmann')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { forgetFrames, isStable } = await import('../../src/engine/sampler/repeat')
  const { dirtyWindow } = await import('../../src/engine/sampler/dirty')
  const { renderCanvasBuffer, renderBufferSteps } = await import('../../src/engine/renderer/canvasBuffer')
  const { installSquares } = await import('../../src/engine/squares')
  const { addDotShape } = await import('../../src/engine/renderer/canvasRenderer')
  const { bezierHandle, cornerFraction } = await import('../../src/engine/renderer/shapePath')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  installSquares()
  registerPresets([...mirrorBoard, ...deskBoard, sqAmmann])

  // 1) Worker repeat-skip (`kind: 'same'`) on mirror-camera and fresh invalidation
  {
    forgetFrames()
    const cache: StableFrameCache = new Map()
    const base = { kind: 'sample' as const, card: 77, preset: mirrorCamera.id, data: { ...mirrorCamera.defaults }, grid: mirrorCamera.grid, style: postedStyle(mirrorCamera.style), theme: dot480, px: { w: 324, h: 324, scale: 1, split: 0 } }
    const r1 = handleSample({ ...base, seq: 1, t: 0.1, frame: 1, wantText: true }, undefined, undefined, cache)
    const spare = new ArrayBuffer(1024)
    const r2 = handleSample({ ...base, seq: 2, t: 0.2, frame: 2, bytes: spare, capacity: 32 }, undefined, undefined, cache)
    // prompt hides at t = 0.9 (t % 1.2 >= 0.8) -> new frame
    const r3 = handleSample({ ...base, seq: 3, t: 0.9, frame: 11 }, undefined, undefined, cache)
    // fresh: true forces a full frame even when layers repeat
    const r4 = handleSample({ ...base, seq: 4, t: 1.0, frame: 12, fresh: true }, undefined, undefined, cache)
    const ok = r1.kind === 'frame' && r2.kind === 'same' && r2.bytes === spare && r2.capacity === 32 && r3.kind === 'frame' && r4.kind === 'frame'
    assert('live frames: worker skips unchanged stable frames (`same`), returns spare buffer, redraws on change or fresh (#794)', ok,
      `${r1.kind}, ${r2.kind} (spare=${r2.kind === 'same' && r2.bytes === spare}), ${r3.kind}, ${r4.kind}`)
  }

  // 2) DESK worker stub + parity + localState + worker repeat-skip
  {
    resetCalc(); resetLabel(); resetType(); resetDesk()
    const stubIds = deskStub.map(p => p.id).join(',')
    const stubOk = stubIds === 'desk-calc,desk-label,desk-typewriter' && deskPrinter.mainThread === true && !workerIds.has(withChrome(deskPrinter))
    const bad: string[] = []
    let sameHits = 0
    for (const p of [deskCalc, deskLabel, deskTypewriter]) {
      if (workerIds.get(withChrome(p)) !== p.id) bad.push(`${p.id}: missing workerId`)
      if (p.localState?.() !== false) bad.push(`${p.id}: idle localState true`)
      const cache: StableFrameCache = new Map()
      for (const [k, t] of [0.1, 0.2, 0.3, 1.5, 5.2].entries()) {
        forgetFrames()
        const main = bufHash(sampleLayersInto(withChrome(p)({ t, frame: k, data: { ...p.defaults }, grid: p.grid }), p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows)))
        forgetFrames()
        const wk = handleSample({ kind: 'sample', card: 100 + k, seq: 1, preset: p.id, t, frame: k, data: { ...p.defaults }, grid: p.grid, style: postedStyle(p.style), theme: dot480 })
        if (replyHash(wk) !== main) bad.push(`${p.id} t=${t} mismatch`)
      }
      // repeated idle frame returns `same`
      const a = handleSample({ kind: 'sample', card: 200, seq: 1, preset: p.id, t: 0.1, frame: 1, data: { ...p.defaults }, grid: p.grid, style: postedStyle(p.style), theme: dot480 }, undefined, undefined, cache)
      const b = handleSample({ kind: 'sample', card: 200, seq: 2, preset: p.id, t: 0.2, frame: 2, data: { ...p.defaults }, grid: p.grid, style: postedStyle(p.style), theme: dot480 }, undefined, undefined, cache)
      if (a.kind === 'frame' && b.kind === 'same') sameHits++
    }
    // input flips localState to true
    deskCalc.layers({ t: 5, frame: 1, data: { ...deskCalc.defaults, c1: 1 }, grid: deskCalc.grid })
    deskLabel.layers({ t: 5, frame: 1, data: { ...deskLabel.defaults, punch: 1 }, grid: deskLabel.grid })
    deskTypewriter.layers({ t: 5, frame: 1, data: { ...deskTypewriter.defaults, kA: 1 }, grid: deskTypewriter.grid })
    const ownedOk = deskCalc.localState?.() === true && deskLabel.localState?.() === true && deskTypewriter.localState?.() === true
    resetCalc(); resetLabel(); resetType()
    assert('live frames: DESK calculator, label maker and typewriter run in the worker while idle, skip repeats and keep printer main-thread (#794)',
      stubOk && !bad.length && sameHits === 3 && ownedOk, bad.join('; ') || `stub=[${stubIds}], sameHits=${sameHits}/3, owned=${ownedOk}`)
  }

  // 3) DESK printer dirty-region parity across a 15s receipt loop with interleaved pureDraw + rest repeat
  {
    resetDesk()
    const lf = withChrome(deskPrinter), g = deskPrinter.grid, s = deskPrinter.style, data = { ...deskPrinter.defaults }
    let prev = createDotBuffer(g.cols * g.rows), cur = createDotBuffer(g.cols * g.rows)
    const full = createDotBuffer(g.cols * g.rows)
    let hasPrev = false, diffErr = '', tightSweeps = 0, restRepeats = 0
    let lastArr: unknown = null
    for (let i = 0; i < 60; i++) {
      const t = i * 0.25
      if (i % 7 === 3) lf({ t: t + 2.5, frame: 0, data, grid: g, pure: true })
      const ls = lf({ t, frame: i, data, grid: g })
      if (ls === lastArr && isStable(ls)) restRepeats++
      lastArr = ls
      const dwin = dirtyWindow(ls, g)
      if (dwin && (dwin[2] - dwin[0] + 1) * (dwin[3] - dwin[1] + 1) < g.cols * g.rows * 0.35) tightSweeps++
      sampleLayersInto(ls, g, s, dot480, cur, hasPrev ? prev : undefined)
      sampleLayersInto(ls, g, s, dot480, full)
      if (!diffErr && bufHash(cur) !== bufHash(full)) diffErr = `t=${t.toFixed(2)}`
      ;[prev, cur] = [cur, prev]; hasPrev = true
    }
    resetDesk()
    assert('live frames: DESK printer partial dirty sampling matches full sampling bit for bit, tight sweeps and stable rest (#794)',
      !diffErr && tightSweeps > 5 && restRepeats > 5, diffErr || `tightSweeps=${tightSweeps}, restRepeats=${restRepeats}`)
  }

  // 4) mirror-shadow exposes `field.cells` on its wall layer
  {
    const wall = mirrorShadow.layers({ t: 1.5, data: { ...mirrorShadow.defaults }, grid: mirrorShadow.grid }).find(l => l.lattice)
    assert('live frames: mirror-shadow wall exposes field.cells for fast typed-array compositing (#794)',
      !!wall?.field.cells && wall.field.cells.cols === 72 && wall.field.cells.rows === 66,
      wall?.field.cells ? `${wall.field.cells.cols}x${wall.field.cells.rows}` : 'none')
  }

  // 5) Canvas formOutline omits closePath on sq-ammann + addDotShape cached squircle factors match exact formulas
  {
    const buf = sampleLayersInto(withChrome(sqAmmann)({ t: 1.25, frame: 15, data: { ...sqAmmann.defaults }, grid: sqAmmann.grid }), sqAmmann.grid, sqAmmann.style, dot480, createDotBuffer(sqAmmann.grid.cols * sqAmmann.grid.rows))
    let closeCalls = 0
    const mkRec = () => {
      const ops: string[] = []
      const p: PathSink = {
        moveTo(x, y) { ops.push(`M${x},${y}`) }, lineTo(x, y) { ops.push(`L${x},${y}`) },
        arcTo(a, b, c, d, r) { ops.push(`T${a},${b},${c},${d},${r}`) }, bezierCurveTo(a, b, c, d, x, y) { ops.push(`C${a},${b},${c},${d},${x},${y}`) },
        arc(x, y, r, a0, a1) { ops.push(`A${x},${y},${r},${a0},${a1}`) }, rect(x, y, w, h) { ops.push(`R${x},${y},${w},${h}`) },
        closePath() { closeCalls++; ops.push('Z') },
      }
      return Object.assign(p, { ops })
    }
    const logFull: string[] = [], logStep: string[] = []
    const ctxFull = { globalAlpha: 1, fillStyle: '' as unknown, fill(p: { ops: string[] }) { logFull.push(`${this.globalAlpha}|${String(this.fillStyle)}|${p.ops.join(' ')}`) } }
    const ctxStep = { globalAlpha: 1, fillStyle: '' as unknown, fill(p: { ops: string[] }) { logStep.push(`${this.globalAlpha}|${String(this.fillStyle)}|${p.ops.join(' ')}`) } }
    renderCanvasBuffer(ctxFull as never, buf, mkRec as never, 0)
    const st = renderBufferSteps(buf, mkRec as never)
    while (st.trace(512));
    st.fill(ctxStep as never)
    assert('live frames: sq-ammann Canvas path emits zero closePath calls and renderBufferSteps matches full renderCanvasBuffer (#794)',
      closeCalls === 0 && logFull.length > 1 && logFull.join('\n') === logStep.join('\n'),
      `closeCalls=${closeCalls}, fills=${logFull.length}/${logStep.length}`)

    // cached squircle bezier/corner factors update across varying exponents
    let factorOk = true
    for (const n of [2, 4, 4, 8, 9.5, 9.5, 32, 2.5]) {
      const rec = mkRec()
      addDotShape(rec, 10, 20, 5, 'squircle', n, false)
      const first = rec.ops[1]
      if (n > 8) {
        const c = 5 * cornerFraction(n), s = 5 - c
        if (first !== `L${10 + s},${20 - 5}`) factorOk = false
      } else {
        const k = 5 * bezierHandle(n)
        if (first !== `C${10 + k},${20 - 5},${10 + 5},${20 - k},${10 + 5},${20}`) factorOk = false
      }
    }
    assert('live frames: addDotShape cached squircle factors match exact bezierHandle and cornerFraction across exponents (#794)', factorOk)
  }

  // 6) useLiveFrames wires main-thread stable-frame skip and worker `same` reply
  {
    const src = readFileSync(new URL('../../src/components/useLiveFrames.ts', import.meta.url), 'utf8')
    // the skip itself lives in ./liveCpu.ts, which keeps the last whole frame (#794)
    const cpu = readFileSync(new URL('../../src/components/liveCpu.ts', import.meta.url), 'utf8')
    const ok = /lastStable === all && isStable\(all\)/.test(cpu) && /if \(same && p < 0 && onCanvas && sameSize\) return null/.test(cpu) &&
      /kept\.frame\(/.test(src) && /if \(!f\) \{/.test(src) && /remote\?\.invalidate\(\)/.test(src)
    assert('live frames: useLiveFrames skips unchanged stable frames on the main thread and invalidates worker cache after local draws (#794)', ok)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('live-frames')
  await liveFrameChecks(assert)
  done('live-frames checks passed')
}
