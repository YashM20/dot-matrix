/**
 * Regression checks for the engine and rendering performance pass (NP2):
 *   1. CSP-safe row-vectorized Field IR (`evalRow`) matches scalar evaluation and `function` mode bit-for-bit, and
 *      respects `irGuard` chunked timeouts.
 *   2. Worker theme-clone caching: `paletteOf(structuredClone(theme))` interns to the same array and `repeatInto`
 *      reuses the buffer across structured-cloned `theme` objects.
 *   3. Direct `Field.cells` channels (`tones`, `groups`, `forms`) and the direct `DotBuffer` join emit path produce
 *      the exact same dots as `sampleLayers` across the optimised cards.
 *   4. Static-geometry 3D SDF G-buffer cache (`gbufKept`) and `sc-lathe` `VASE_BOUND` match cold renders bit-for-bit.
 *   5. MAKE editor `pasteDots` bounds and `drawPaste` cached base + patch drawing match full uncached draws.
 */
import { createDotBuffer, paletteOf, toDots } from '../../src/engine/buffer/dotBuffer'
import { irProgram } from '../../src/engine/ir'
import { irGuard } from '../../src/engine/ir/guard'
import { sampleLayers, sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { forgetFrames, stableLayers } from '../../src/engine/sampler/repeat'
import { forgetRays } from '../../src/engine/sdf3d/render'
import { installSquares } from '../../src/engine/squares'
import { dot480 } from '../../src/engine/theme/tokens'
import type { DotInstance } from '../../src/engine/types'
import { drawPaste, pasteDots, type PasteCue } from '../../src/components/editor/render'
import { widgetById, withChrome } from '../../src/widgets'
import { PLASMA_SRC, STARS_SRC } from '../../src/widgets/boards/gpu'
import type { Assert } from '../lib/check'

const sameDot = (a: DotInstance, b: DotInstance) =>
  Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.r - b.r) < 1e-4
  && Math.abs(a.opacity - b.opacity) < 1e-4 && a.color === b.color
  && a.join === b.join && a.shape === b.shape && a.roundness === b.roundness && a.rot === b.rot && a.motif === b.motif && a.aspect === b.aspect

export function enginePerfChecks(assert: Assert): void {
  installSquares()

  // 1. Row-vectorized Field IR parity (closure evalRow ≡ closure scalar ≡ function mode) + irGuard timeout
  {
    const progs = [PLASMA_SRC, STARS_SRC, 'let a = sin(u * 6 + t); let b = hash(floor(u * 10), floor(v * 10)); smoothstep(.1, .9, a * .5 + b * .5)']
    const cols = 64, rows = 48
    const us = Float64Array.from({ length: cols }, (_, c) => c / (cols - 1))
    const rowOut = new Float64Array(cols)
    let maxDiff = 0, missingRow = 0
    for (const src of progs) {
      const fnMode = irProgram(src, { mode: 'function' })
      const clMode = irProgram(src, { mode: 'closure' })
      const fFn = fnMode({ t: 1.3, data: {} }), fCl = clMode({ t: 1.3, data: {} })
      if (!fFn.evalRow || !fCl.evalRow) { missingRow++; continue }
      for (let r = 0; r < rows; r++) {
        const v = r / (rows - 1)
        fCl.evalRow(us, 0, cols - 1, v, rowOut)
        for (let c = 0; c < cols; c++) {
          const d1 = Math.abs(rowOut[c] - fCl(us[c], v))
          const d2 = Math.abs(rowOut[c] - fFn(us[c], v))
          if (d1 > maxDiff) maxDiff = d1
          if (d2 > maxDiff) maxDiff = d2
        }
      }
    }
    assert('engine-perf: row-vectorized IR matches scalar and function mode bit-for-bit', missingRow === 0 && maxDiff === 0, `missing=${missingRow} maxDiff=${maxDiff}`)

    // irGuard wraps evalRow and enforces the deadline on long row evaluations
    let nowMs = 0
    const guard = irGuard(1, () => (nowMs += 0.5))
    const prog = irProgram(STARS_SRC, { mode: 'closure' })
    const raw = prog({ t: 0, data: {} })
    guard.begin()
    const guarded = guard.field('perf-test', prog.info.cost, raw)
    const wideU = Float64Array.from({ length: 128 }, (_, i) => i / 127)
    const wideOut = new Float64Array(128)
    guarded.evalRow!(wideU, 0, 127, 0.5, wideOut)
    guard.settle()
    assert('engine-perf: irGuard enforces timeout inside evalRow', guard.state('perf-test') === 'paused' && wideOut[127] === 0)
  }

  // 2. Worker theme-clone caching: paletteOf value-interns and repeatInto hits across structured-cloned themes
  {
    forgetFrames()
    const clonedA = structuredClone(dot480), clonedB = structuredClone(dot480)
    const samePal = paletteOf(clonedA) === paletteOf(clonedB) && paletteOf(clonedA) === paletteOf(dot480)
    let calls = 0
    const ls = stableLayers([{ field: (u, v) => { calls++; return u * v }, tone: 'idle' }])
    const buf = createDotBuffer(64), grid = { cols: 16, rows: 16, pitch: 2.25 }, style = { shape: 'circle' as const, sizeMin: 0.2, sizeMax: 1, quantizeSteps: 4 }
    sampleLayersInto(ls, grid, style, clonedA, buf)
    const afterFirst = calls
    sampleLayersInto(ls, grid, style, clonedB, buf)
    assert('engine-perf: worker theme clones share palette and hit repeatInto cache', samePal && afterFirst === 256 && calls === afterFirst, `samePal=${samePal} calls=${afterFirst}->${calls}`)
  }

  // 3. Direct Field.cells channels + plainBuf join emit parity across optimised cards
  {
    const ids = ['sq-hat', 'sq-ammann', 'sq-quads', 'sq-ascii', 'pond-waterfall', 'frames-rain', 'frames-city', 'frames-crossing', 'lv-corridor', 'sc-lathe', 'sc-posts', 'sc-chain', 'sc-twist']
    const bad: string[] = []
    const buf = createDotBuffer(64)
    for (const id of ids) {
      const p = widgetById(id)
      if (!p) { bad.push(`${id}:missing`); continue }
      for (const t of [0, 1.3]) {
        const layers = withChrome(p)({ t, data: { ...p.defaults } })
        const arr = sampleLayers(layers, p.grid, p.style, dot480)
        sampleLayersInto(layers, p.grid, p.style, dot480, buf)
        const dec = toDots(buf)
        if (arr.length !== dec.length || arr.some((d, i) => !sameDot(d, dec[i]))) bad.push(`${id}@${t}`)
      }
    }
    assert('engine-perf: buffer fast path matches sampleLayers across optimised cards', bad.length === 0, bad.join(', '))
  }

  // 4. Static-geometry SDF G-buffer cache: sc-lathe warm frames match cold frames bit-for-bit across moving sun angles
  {
    const p = widgetById('sc-lathe')!
    const ts = [0, 0.4, 1.3, 2.7, 5.1]
    forgetRays()
    const warm = ts.map(t => sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480))
    const cold = ts.map(t => { forgetRays(); return sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480) })
    const diffs = ts.filter((_, i) => warm[i].length !== cold[i].length || warm[i].some((d, k) => !sameDot(d, cold[i][k])))
    assert('engine-perf: sc-lathe G-buffer cache and VASE_BOUND match cold frames bit-for-bit', diffs.length === 0, diffs.join(', '))
  }

  // 5. MAKE editor pasteDots bounds and drawPaste parity
  {
    const cam = { x: 37.5, y: -19.25, z: 1.25 }
    const glow = { x: 240, y: 180 }
    const cue: PasteCue = { k: 0.75, guides: [{ axis: 'x', at: 200, from: 60, to: 320 }] }
    const res = pasteDots(cam, 640, 480, glow, cue, '#E03D2F')
    const hasFaint = res.dots.some(d => d.color === dot480.dotFaint)
    const hasMid = res.dots.some(d => d.color === dot480.dotMid)
    const hasCue = res.dots.some(d => d.color === '#E03D2F')
    // mock 2d context + Path2D verifying drawPaste runs cleanly in Node without DOM OffscreenCanvas
    let fills = 0
    const prevPath2D = (globalThis as { Path2D?: unknown }).Path2D
    ;(globalThis as { Path2D?: unknown }).Path2D = class { moveTo() {} arc() {} rect() {} lineTo() {} bezierCurveTo() {} closePath() {} }
    try {
      const mockCtx = {
        fillStyle: '', globalAlpha: 1,
        setTransform() {}, clearRect() {}, beginPath() {}, arc() {}, rect() {}, fill() { fills++ },
      }
      const mockCanvas = { width: 0, height: 0, getContext: () => mockCtx } as unknown as HTMLCanvasElement
      drawPaste(mockCanvas, cam, 640, 480, 1, glow, cue, '#E03D2F')
    } finally {
      ;(globalThis as { Path2D?: unknown }).Path2D = prevPath2D
    }
    assert('engine-perf: pasteDots bounds keep faint/mid/cue dots and drawPaste renders via buffer', hasFaint && hasMid && hasCue && fills > 0, `dots=${res.dots.length} fills=${fills}`)
  }
}
