/**
 * Dirty-region sampler and canvas renderer checks (#750):
 * 1) Partial `sampleLayersInto(..., prev)` equals a fresh full `sampleLayersInto` bit for bit on every dot across
 *    consecutive live frames of `frames-crossing` (full and narrow), `mat-kintsugi`, `lift` (including interleaved
 *    `pureDraw` calls) and synthetic edge cases (unchanged frames, moving sites, stamp mismatch, jitter).
 * 2) Incremental `renderCanvasDirty` on a persistent software 2D canvas equals a fresh full `clearRect` +
 *    `renderCanvasBuffer` pixel for pixel across frames, scales, overlapping tones and joined squares.
 *
 *   tsx scripts/verify/dirty-region.ts
 */
import { fileURLToPath } from 'node:url'
import { createDotBuffer, type DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { stampDirty } from '../../src/engine/sampler/dirty'
import { diffDotBuffers, renderCanvasBuffer, renderCanvasDirty, type DirtyCtx } from '../../src/engine/renderer/canvasBuffer'
import type { PathSink } from '../../src/engine/renderer/canvasRenderer'
import { installSquares } from '../../src/engine/squares'
import type { DotStyle, GridConfig, Layer } from '../../src/engine/types'
import { dot480 } from '../../src/engine/theme/tokens'
import { narrowForm, withChrome, type WidgetPreset } from '../../src/widgets/types'
import { framesCrossing, resetCrossing } from '../../src/widgets/boards/frames-crossing-card'
import { matKintsugi } from '../../src/widgets/boards/workshop-kintsugi'
import { lift, resetLift } from '../../src/widgets/boards/departures-lift'
import { sqAscii } from '../../src/widgets/boards/squaresAscii'
import { rgb } from '../lib/raster'
import type { Assert } from '../lib/check'

/** Exact bit-for-bit comparison of two DotBuffers; returns null on match or the first mismatch. */
function compareBuffers(a: DotBuffer, b: DotBuffer): string | null {
  if (a.n !== b.n) return `n ${a.n} != ${b.n}`
  if (a.palette.length !== b.palette.length) return `palette len ${a.palette.length} != ${b.palette.length}`
  for (let i = 0; i < a.palette.length; i++) if (a.palette[i] !== b.palette[i]) return `palette[${i}]`
  for (let i = 0; i < a.n; i++) {
    if (a.x[i] !== b.x[i] || a.y[i] !== b.y[i] || a.r[i] !== b.r[i] || a.opacity[i] !== b.opacity[i] || a.tone[i] !== b.tone[i])
      return `dot[${i}]: (${a.x[i]},${a.y[i]},${a.r[i]},${a.opacity[i]},${a.tone[i]}) != (${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.tone[i]})`
  }
  return null
}

/** Tiny software 2D path + scanline/box rasterizer for headless pixel-for-pixel dirty vs full verification. */
class SoftPath implements PathSink {
  pts: [number, number][] = []
  polys: [number, number][][] = []
  private cur: [number, number][] | null = null
  moveTo(x: number, y: number) { this.cur = [[x, y]]; this.polys.push(this.cur) }
  lineTo(x: number, y: number) { this.cur?.push([x, y]) }
  closePath() { if (this.cur && this.cur.length > 1) this.cur.push(this.cur[0]) }
  rect(x: number, y: number, w: number, h: number) { this.polys.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]) }
  arc(cx: number, cy: number, r: number, a0: number, a1: number) {
    const p: [number, number][] = [], steps = 16
    for (let i = 0; i <= steps; i++) { const a = a0 + (a1 - a0) * i / steps; p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]) }
    this.polys.push(p)
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, _r: number) { this.cur?.push([x1, y1], [x2, y2]) }
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) {
    const cur = this.cur
    if (!cur || !cur.length) return
    const [x0, y0] = cur[cur.length - 1]
    for (let k = 1; k <= 4; k++) {
      const t = k / 4, u = 1 - t
      cur.push([u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x, u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y])
    }
  }
}

/** Headless RGBA canvas supporting transform, integer device-pixel clip, clearRect and even-odd polygon fill. */
class SoftCanvas {
  px: Uint8ClampedArray
  w: number; h: number
  sx = 1; sy = 1; tx = 0; ty = 0
  clipBox: [number, number, number, number]
  pendingRect: [number, number, number, number] | null = null
  stack: { sx: number; sy: number; tx: number; ty: number; clip: [number, number, number, number] }[] = []
  globalAlpha = 1
  fillStyle = '#ffffff'
  tracedPolys = 0
  constructor(w: number, h: number) {
    this.w = w; this.h = h
    this.px = new Uint8ClampedArray(w * h * 4)
    this.clipBox = [0, 0, w, h]
  }
  save() { this.stack.push({ sx: this.sx, sy: this.sy, tx: this.tx, ty: this.ty, clip: [...this.clipBox] as [number, number, number, number] }) }
  restore() { const s = this.stack.pop(); if (s) { this.sx = s.sx; this.sy = s.sy; this.tx = s.tx; this.ty = s.ty; this.clipBox = s.clip } }
  setTransform(a: number, _b: number, _c: number, d: number, e: number, f: number) { this.sx = a; this.sy = d; this.tx = e; this.ty = f }
  getTransform() { return { a: this.sx, b: 0, c: 0, d: this.sy, e: this.tx, f: this.ty } }
  beginPath() { this.pendingRect = null }
  rect(x: number, y: number, w: number, h: number) {
    this.pendingRect = [Math.round(x * this.sx + this.tx), Math.round(y * this.sy + this.ty), Math.round((x + w) * this.sx + this.tx), Math.round((y + h) * this.sy + this.ty)]
  }
  clip() {
    if (!this.pendingRect) return
    const [a, b, c, d] = this.pendingRect, [x0, y0, x1, y1] = this.clipBox
    this.clipBox = [Math.max(x0, a), Math.max(y0, b), Math.min(x1, c), Math.min(y1, d)]
  }
  clearRect(x: number, y: number, w: number, h: number) {
    const [cx0, cy0, cx1, cy1] = this.clipBox
    const x0 = Math.max(cx0, Math.floor(x * this.sx + this.tx)), y0 = Math.max(cy0, Math.floor(y * this.sy + this.ty))
    const x1 = Math.min(cx1, Math.ceil((x + w) * this.sx + this.tx)), y1 = Math.min(cy1, Math.ceil((y + h) * this.sy + this.ty))
    for (let py = y0; py < y1; py++) {
      const base = (py * this.w + x0) * 4
      this.px.fill(0, base, base + (x1 - x0) * 4)
    }
  }
  fill(path: SoftPath) {
    const [cx0, cy0, cx1, cy1] = this.clipBox
    const [cr, cg, cb] = rgb(this.fillStyle), alpha = Math.max(0, Math.min(1, this.globalAlpha))
    if (!(alpha > 0) || cx0 >= cx1 || cy0 >= cy1) return
    const cov = new Uint8Array((cx1 - cx0) * (cy1 - cy0)), cw = cx1 - cx0
    for (const poly of path.polys) {
      if (poly.length < 3) continue
      this.tracedPolys++
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity
      const n = poly.length
      const xs = new Float64Array(n), ys = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const px = poly[i][0] * this.sx + this.tx, py = poly[i][1] * this.sy + this.ty
        xs[i] = px; ys[i] = py
        if (px < bx0) bx0 = px; if (py < by0) by0 = py; if (px > bx1) bx1 = px; if (py > by1) by1 = py
      }
      const rx0 = Math.max(cx0, Math.floor(bx0)), ry0 = Math.max(cy0, Math.floor(by0))
      const rx1 = Math.min(cx1, Math.ceil(bx1)), ry1 = Math.min(cy1, Math.ceil(by1))
      if (rx0 >= rx1 || ry0 >= ry1) continue
      // 2x2 subpixel coverage per device pixel inside polygon bounds
      for (let py = ry0; py < ry1; py++) for (let px = rx0; px < rx1; px++) {
        let hit = 0
        for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
          const tx = px + (sx + .5) * .5, ty = py + (sy + .5) * .5
          let inside = false
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const yi = ys[i], yj = ys[j]
            if ((yi > ty) !== (yj > ty) && tx < (xs[j] - xs[i]) * (ty - yi) / (yj - yi) + xs[i]) inside = !inside
          }
          if (inside) hit++
        }
        if (hit) {
          const idx = (py - cy0) * cw + (px - cx0)
          const sum = cov[idx] + hit
          cov[idx] = sum > 4 ? 4 : sum
        }
      }
    }
    for (let py = cy0; py < cy1; py++) for (let px = cx0; px < cx1; px++) {
      const c = cov[(py - cy0) * cw + (px - cx0)]
      if (!c) continue
      const a = (c / 4) * alpha, o = (py * this.w + px) * 4
      const da = this.px[o + 3] / 255, outA = a + da * (1 - a)
      if (outA > 0) {
        this.px[o] = Math.round((cr * a + this.px[o] * da * (1 - a)) / outA)
        this.px[o + 1] = Math.round((cg * a + this.px[o + 1] * da * (1 - a)) / outA)
        this.px[o + 2] = Math.round((cb * a + this.px[o + 2] * da * (1 - a)) / outA)
        this.px[o + 3] = Math.round(outA * 255)
      }
    }
  }
}

function diffPixels(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let bad = 0
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) bad++
  }
  return bad
}

function checkPresetFrames(assert: Assert, label: string, preset: WidgetPreset, times: number[], scale: number, opts?: { reset?: () => void; pureAt?: number[] }) {
  opts?.reset?.()
  const lf = withChrome(preset), data = { ...preset.defaults }, g = preset.grid, s = preset.style
  const pitch = g.pitch ?? dot480.gridPx, w = g.cols * pitch, h = g.rows * pitch
  const cw = Math.round(w * scale), ch = Math.round(h * scale)
  const dirtyCanvas = new SoftCanvas(cw, ch), fullCanvas = new SoftCanvas(cw, ch)
  let prev = createDotBuffer(g.cols * g.rows), cur = createDotBuffer(g.cols * g.rows)
  const full = createDotBuffer(g.cols * g.rows)
  let hasPrev = false, bufErr: string | null = null, pxErr: string | null = null, dirtyPolys = 0, fullPolys = 0

  for (let i = 0; i < times.length; i++) {
    const t = times[i]
    if (opts?.pureAt?.includes(i)) {
      // simulate an interleaved pureDraw (describe / export / X-ray) between live frames
      lf({ t: t + 1.7, frame: 0, data, grid: g, pure: true })
    }
    const layers = lf({ t, frame: i, data, grid: g })
    const from = hasPrev ? prev : undefined
    sampleLayersInto(layers, g, s, dot480, cur, from)
    sampleLayersInto(layers, g, s, dot480, full) // full redraw without `prev`
    const bDiff = compareBuffers(cur, full)
    if (bDiff && !bufErr) bufErr = `frame ${i} (t=${t.toFixed(2)}): ${bDiff}`

    const dp0 = dirtyCanvas.tracedPolys
    renderCanvasDirty(dirtyCanvas as unknown as DirtyCtx, cur, from, w, h, scale, () => new SoftPath() as never, 0)
    dirtyPolys += dirtyCanvas.tracedPolys - dp0

    const fp0 = fullCanvas.tracedPolys
    fullCanvas.setTransform(scale, 0, 0, scale, 0, 0)
    fullCanvas.clearRect(0, 0, w, h)
    renderCanvasBuffer(fullCanvas as unknown as DirtyCtx, full, () => new SoftPath() as never, 0)
    fullPolys += fullCanvas.tracedPolys - fp0

    const pDiff = diffPixels(dirtyCanvas.px, fullCanvas.px)
    if (pDiff > 0 && !pxErr) pxErr = `frame ${i} (t=${t.toFixed(2)}): ${pDiff} px differ`

    const swap = prev; prev = cur; cur = swap; hasPrev = true
  }
  assert(`${label}: partial sampleLayersInto matches full buffer across ${times.length} frames`, bufErr === null, bufErr ?? 'bit-identical')
  assert(`${label} (${scale}x): renderCanvasDirty matches full redraw pixel for pixel`, pxErr === null, pxErr ?? `0 px diff (traced ${dirtyPolys} vs ${fullPolys} polys)`)
}

export function dirtyRegionChecks(assert: Assert): void {
  installSquares()

  // 1) Synthetic sampler + canvas checks: unchanged frames skip evaluation, moving sites, stamp mismatch, jitter, overlapping tones
  {
    const g: GridConfig = { cols: 24, rows: 16, pitch: 4 }
    const s: DotStyle = { shape: 'squircle', sizeMin: 0.2, sizeMax: 1.6, cornerRoundness: 0.2, opacityMode: 'fromValue', quantizeSteps: 5 }
    let evals = 0
    const makeBg = (dirty?: [number, number, number, number] | null): Layer => ({
      field: (u, v) => { evals++; return (Math.round(u * 23) + Math.round(v * 15)) % 2 === 0 ? 0.6 : 0 },
      tone: 'mid', dirty,
    })
    const makeDot = (cx: number, cy: number, dirty?: [number, number, number, number] | null): Layer => ({
      field: (u, v) => (Math.round(u * 23) === cx && Math.round(v * 15) === cy ? 1 : 0),
      tone: 'active', dirty,
    })
    const b0 = createDotBuffer(512), b1 = createDotBuffer(512), full = createDotBuffer(512)
    sampleLayersInto(stampDirty([makeBg(), makeDot(4, 4)], 0, 1), g, s, dot480, b0)
    // unchanged frame (dirty: null) skips every field evaluation
    evals = 0
    sampleLayersInto(stampDirty([makeBg(null), makeDot(4, 4, null)], 1, 2), g, s, dot480, b1, b0)
    assert('dirty: null skips field evaluation and copies buffer', evals === 0 && compareBuffers(b1, b0) === null, `evals=${evals}`)
    assert('diffDotBuffers reports same for identical frames', diffDotBuffers(b0, b1) === 'same')

    // partial change: dot moves from (4,4) to (8,6); dirty box covers both
    evals = 0
    const moved = stampDirty([makeBg([4, 4, 8, 6]), makeDot(8, 6, [4, 4, 8, 6])], 2, 3)
    sampleLayersInto(moved, g, s, dot480, b0, b1)
    const partialEvals = evals
    sampleLayersInto(moved, g, s, dot480, full)
    assert('partial dirty box evaluates only changed cells and matches full sample', partialEvals < g.cols * g.rows && compareBuffers(b0, full) === null, `evals=${partialEvals}/${g.cols * g.rows}`)

    // moving site dot covers new cell and uncovers old cell
    const siteFrame = (sx: number, sy: number, dirty?: [number, number, number, number] | null): Layer[] => [
      makeBg(dirty),
      { field: () => 1, sites: [[sx, sy]], size: 2.4, tone: 'active', dirty },
    ]
    sampleLayersInto(siteFrame(6, 6), g, s, dot480, b0)
    const sNext = siteFrame(14, 9, [4, 4, 16, 11])
    sampleLayersInto(sNext, g, s, dot480, b1, b0)
    sampleLayersInto(sNext, g, s, dot480, full)
    assert('moving site dot uncovers old base cells and matches full sample', compareBuffers(b1, full) === null, compareBuffers(b1, full) ?? 'ok')

    // stamp mismatch safely falls back to full sample
    evals = 0
    sampleLayersInto(stampDirty([makeBg(null), makeDot(10, 10, null)], 999, 1000), g, s, dot480, b0, b1)
    assert('stampDirty mismatch falls back to full sample', evals === g.cols * g.rows, `evals=${evals}`)

    // overlapping multi-tone dots preserve exact slot fill order under clipping
    const og: GridConfig = { cols: 12, rows: 12, pitch: 4 }
    const os: DotStyle = { shape: 'circle', sizeMin: 0.5, sizeMax: 3.2, opacityMode: 'constant' }
    const ov = (shift: number): Layer[] => [
      { field: () => 1, sites: [[1, 1], [6, 6]], size: 1, tone: 'faint' },
      { field: () => 1, sites: [[6 + shift, 6]], size: 1, tone: 'active' },
    ]
    const oa = sampleLayersInto(ov(0), og, os, dot480, createDotBuffer(64))
    const ob = sampleLayersInto(ov(0.4), og, os, dot480, createDotBuffer(64))
    const ca = new SoftCanvas(48, 48), cb = new SoftCanvas(48, 48)
    renderCanvasDirty(ca as unknown as DirtyCtx, oa, undefined, 48, 48, 1, () => new SoftPath() as never, 0)
    renderCanvasDirty(ca as unknown as DirtyCtx, ob, oa, 48, 48, 1, () => new SoftPath() as never, 0)
    cb.setTransform(1, 0, 0, 1, 0, 0); cb.clearRect(0, 0, 48, 48)
    renderCanvasBuffer(cb as unknown as DirtyCtx, ob, () => new SoftPath() as never, 0)
    assert('clipped redraw preserves slot draw order for overlapping tones', diffPixels(ca.px, cb.px) === 0, `diff=${diffPixels(ca.px, cb.px)}`)
  }

  // 2) Real heavy cards: partial sample + dirty canvas redraw === full sample + full redraw pixel for pixel
  // frames-crossing: quiet (15..16s), bell/lamps/barrier (0..3s), train passing (5.5..8s), barrier lifting (10..11s)
  checkPresetFrames(assert, 'frames-crossing', framesCrossing, [15, 15.2, 23.2, 23.8, 0.5, 1.0, 2.5, 5.2, 6.2, 11.0], 1, { reset: resetCrossing, pureAt: [2, 6] })
  checkPresetFrames(assert, 'frames-crossing@narrow', narrowForm(framesCrossing), [15, 15.2, 0.5, 2.5, 6.2], 1.5, { reset: resetCrossing, pureAt: [3] })

  // mat-kintsugi: mending -> mended (unchanged) -> whole -> reveal -> parting -> mending
  checkPresetFrames(assert, 'mat-kintsugi', matKintsugi, [0, 0.2, 0.4, 2.0, 2.2, 4.0, 4.5, 5.2, 7.0, 7.2], 1.25, { pureAt: [2, 6] })

  // lift: attract loop frames across moving, opening, dwell, walkers and floor roll
  checkPresetFrames(assert, 'lift', lift, [0, 0.1, 0.2, 1.0, 1.1, 2.0, 4.0, 4.1, 8.0, 8.1], 1.5, { reset: resetLift, pureAt: [3, 7] })

  // sq-ascii: joined squares channels via diffDotBuffers + clipped renderCanvasDirty
  checkPresetFrames(assert, 'sq-ascii', sqAscii, [0, 1 / 12, 2 / 12, 3 / 12], 1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('dirty-region')
  dirtyRegionChecks(assert)
  done('dirty-region checks passed')
}
