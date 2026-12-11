/**
 * Regression checks for the engine drawing pass (NP2):
 *   1. The IR register evaluator (`evalRow`, `evalOne`) matches the `new Function` backend bit for bit, on the card
 *      programs and on a few hundred seeded random programs (`ir-fuzz.ts`), and `irGuard` keeps its deadline in `evalRow`.
 *   2. The sample worker's theme reuse (`sameTheme`): a structured-cloned theme with the same values comes back as the
 *      same object, whatever ran before, so the palette and repeat caches hit across worker messages.
 *   3. The speed hints (`Field.cells` with its tone / group / form channels, `Field.evalRow`) change nothing: each card
 *      drawn through the buffer path matches the same layers with every hint stripped, drawn through the array path.
 *   4. The SCENES G-buffer cache: sc-lathe warm frames match cold frames bit for bit around the sun's whole orbit.
 *   5. The MAKE pasteboard: `pasteDots` keeps its faint, glow and cue dots, and `drawPaste`'s cached base (blitted at a
 *      whole device pixel, smoothing off, one reused canvas freed by `releasePaste`) plus its patch draws the same dots
 *      as the uncached draw.
 */
import { createDotBuffer, paletteOf, toDots } from '../../src/engine/buffer/dotBuffer'
import { irProgram } from '../../src/engine/ir'
import { irGuard } from '../../src/engine/ir/guard'
import { sampleLayers, sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { forgetFrames, stableLayers } from '../../src/engine/sampler/repeat'
import { forgetRays } from '../../src/engine/sdf3d/render'
import { installSquares } from '../../src/engine/squares'
import { dot480 } from '../../src/engine/theme/tokens'
import type { DotInstance, Field, Layer } from '../../src/engine/types'
import { drawPaste, pasteDots, releasePaste, type PasteCue } from '../../src/components/editor/render'
import { sameTheme } from '../../src/workers/sameTheme'
import { fuzzIR } from './ir-fuzz'
import { widgetById, withChrome } from '../../src/widgets'
import { PLASMA_SRC, STARS_SRC } from '../../src/widgets/boards/gpu'
import type { Assert } from '../lib/check'

/** `layers` with every speed hint gone: each field becomes a plain call (its `bounds` and `footprint` kept). */
const stripped = (layers: Layer[]): Layer[] => layers.map(l => {
  const f = l.field, g: Field = Object.assign((u: number, v: number, du?: number, dv?: number) => f(u, v, du, dv), { bounds: f.bounds, footprint: f.footprint })
  return { ...l, field: g }
})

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
    const fuzz = fuzzIR(400)
    assert('engine-perf: 400 random IR programs, register evaluator matches new Function bit for bit', fuzz.bad.length === 0 && fuzz.ran > 300, `ran=${fuzz.ran} ${fuzz.bad.join(' | ')}`)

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

  // 2. Worker theme reuse: equal clones come back as one object (order-independent), so palette and repeat caches hit
  {
    forgetFrames()
    const clonedA = sameTheme(structuredClone(dot480)), clonedB = sameTheme(structuredClone(dot480))
    const other = sameTheme({ ...dot480, dotActive: '#123456' }), back = sameTheme(structuredClone(dot480))
    const reused = clonedA === clonedB && other !== clonedA && back !== other && paletteOf(clonedA) === paletteOf(clonedB)
    let calls = 0
    const ls = stableLayers([{ field: (u, v) => { calls++; return u * v }, tone: 'idle' }])
    const buf = createDotBuffer(64), grid = { cols: 16, rows: 16, pitch: 2.25 }, style = { shape: 'circle' as const, sizeMin: 0.2, sizeMax: 1, quantizeSteps: 4 }
    const t1 = sameTheme(structuredClone(dot480))
    sampleLayersInto(ls, grid, style, t1, buf)
    const afterFirst = calls
    sampleLayersInto(ls, grid, style, sameTheme(structuredClone(dot480)), buf)
    assert('engine-perf: worker theme clones are reused, so palette and repeat caches hit', reused && afterFirst === 256 && calls === afterFirst, `reused=${reused} calls=${afterFirst}->${calls}`)
  }

  // 3. Speed hints change nothing: buffer path with hints vs array path with every hint stripped
  {
    const ids = ['sq-hat', 'sq-ammann', 'sq-quads', 'sq-ascii', 'pond-waterfall', 'frames-rain', 'frames-city', 'frames-crossing', 'lv-corridor', 'sc-lathe', 'sc-posts', 'sc-chain', 'sc-twist', 'ir-ripple', 'ir-dial']
    const bad: string[] = []
    const buf = createDotBuffer(64)
    for (const id of ids) {
      const p = widgetById(id)
      if (!p) { bad.push(`${id}:missing`); continue }
      for (const t of [0, 1.3]) {
        const layers = withChrome(p)({ t, data: { ...p.defaults } })
        sampleLayersInto(layers, p.grid, p.style, dot480, buf)
        const dec = toDots(buf), arr = sampleLayers(stripped(layers), p.grid, p.style, dot480)
        if (arr.length !== dec.length || arr.some((d, i) => !sameDot(d, dec[i]))) bad.push(`${id}@${t}`)
      }
    }
    assert('engine-perf: cells channels and evalRow draw what the plain fields draw', bad.length === 0, bad.join(', '))
  }

  // 4. Static-geometry SDF G-buffer cache: sc-lathe warm frames match cold frames bit-for-bit across moving sun angles
  {
    const p = widgetById('sc-lathe')!
    // the sun orbits in about 14 s: cover all of it
    const ts = [0, 0.4, 1.3, 2.7, 5.1, 7.3, 9.6, 11.8, 13.9]
    forgetRays()
    const warm = ts.map(t => sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480))
    const cold = ts.map(t => { forgetRays(); return sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480) })
    const diffs = ts.filter((_, i) => warm[i].length !== cold[i].length || warm[i].some((d, k) => !sameDot(d, cold[i][k])))
    assert('engine-perf: sc-lathe G-buffer cache and VASE_BOUND match cold frames bit-for-bit', diffs.length === 0, diffs.join(', '))
  }

  // 5. MAKE pasteboard: the cached base + patch draws the same dots as the uncached draw, crisp and in one canvas
  {
    const cam = { x: 37.5, y: -19.25, z: 1.25 }, glow = { x: 240, y: 180 }, dpr = 1.5
    const cue: PasteCue = { k: 0.75, guides: [{ axis: 'x', at: 200, from: 60, to: 320 }] }
    const res = pasteDots(cam, 640, 480, glow, cue, '#E03D2F')
    const hasFaint = res.dots.some(d => d.color === dot480.dotFaint)
    const hasMid = res.dots.some(d => d.color === dot480.dotMid)
    const hasCue = res.dots.some(d => d.color === '#E03D2F')
    // recording mocks: a dot is its arc centre through the transform at fill time, in device px
    type Dot = string
    class Rec { arcs: [number, number][] = []; moveTo() {} lineTo() {} rect() {} bezierCurveTo() {} arcTo() {} closePath() {} arc(x: number, y: number) { this.arcs.push([x, y]) } }
    const ctxOf = (into: Dot[]) => {
      let m = [1, 0, 0, 1, 0, 0]
      const ctx = {
        fillStyle: '', globalAlpha: 1, imageSmoothingEnabled: true, blits: [] as { x: number; y: number; smooth: boolean; from: Dot[] }[], clears: [] as number[][],
        setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { m = [a, b, c, d, e, f] },
        clearRect(x: number, y: number, w: number, h: number) { ctx.clears.push([x, y, w, h]); for (let i = into.length - 1; i >= 0; i--) { const [px, py] = into[i].split(',').map(Number); if (px >= x && px < x + w && py >= y && py < y + h) into.splice(i, 1) } },
        fill(p: Rec) { for (const [x, y] of p.arcs) into.push(`${(m[0] * x + m[4]).toFixed(2)},${(m[3] * y + m[5]).toFixed(2)},${ctx.fillStyle},${ctx.globalAlpha.toFixed(2)}`) },
        drawImage(src: { dots: Dot[] }, x: number, y: number) {
          ctx.blits.push({ x, y, smooth: ctx.imageSmoothingEnabled, from: src.dots })
          for (const d of src.dots) { const [px, py, ...rest] = d.split(','); into.push(`${(+px + x).toFixed(2)},${(+py + y).toFixed(2)},${rest.join(',')}`) }
        },
      }
      return ctx
    }
    let made = 0
    class Off { width: number; height: number; dots: Dot[] = []; ctx = ctxOf(this.dots); constructor(w: number, h: number) { made++; this.width = w; this.height = h } getContext() { this.dots.length = 0; return this.ctx } }
    const g = globalThis as { Path2D?: unknown; OffscreenCanvas?: unknown }, prev = [g.Path2D, g.OffscreenCanvas]
    g.Path2D = Rec; g.OffscreenCanvas = Off
    let ok = false, detail = ''
    try {
      const draw = (c: typeof cam, gl = glow) => {
        const dots: Dot[] = [], ctx = ctxOf(dots)
        drawPaste({ width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement, c, 640, 480, dpr, gl, cue, '#E03D2F')
        // what the canvas shows: dots whose centre is on it, give or take a dot's radius (the cache is a cell wider)
        const cw = Math.round(640 * dpr), ch = Math.round(480 * dpr), on = (d: Dot) => { const [x, y] = d.split(',').map(Number); return x > -3 && x < cw + 3 && y > -3 && y < ch + 3 }
        return { dots: dots.filter(on).sort(), ctx }
      }
      releasePaste()
      const cold = draw(cam), settle = draw(cam), warm = draw(cam)
      // the zoom changes and settles again: the cache is rebuilt in the same canvas
      const z2 = { ...cam, z: 2.5 }
      draw(z2); draw(z2); draw(z2)
      const madeAfter = made
      releasePaste()
      const blit = warm.ctx.blits[0], same = cold.dots.length === warm.dots.length && cold.dots.every((d, i) => d === warm.dots[i])
      ok = cold.ctx.blits.length === 0 && settle.ctx.blits.length === 1 && !!blit && Number.isInteger(blit.x) && Number.isInteger(blit.y) && !blit.smooth && same && madeAfter === 1
      detail = `blits=${cold.ctx.blits.length}/${settle.ctx.blits.length}/${warm.ctx.blits.length} at=${blit?.x},${blit?.y} smooth=${blit?.smooth} dots=${cold.dots.length}/${warm.dots.length} same=${same} canvases=${madeAfter}`
    } finally {
      g.Path2D = prev[0]; g.OffscreenCanvas = prev[1]
    }
    assert('engine-perf: pasteDots keeps faint/mid/cue dots', hasFaint && hasMid && hasCue, `dots=${res.dots.length}`)
    assert('engine-perf: drawPaste cached base + patch matches the uncached draw, blitted crisp from one reused canvas', ok, detail)
  }
}
