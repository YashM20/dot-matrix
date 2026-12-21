/**
 * How a heavy live card draws its first frame (#794). A card page mounts its card with no entrance, so the live
 * effect's first frame sampled and drew the whole card in the mount task: on a phone that was the page's long task
 * (pond-maple's 17,000 dots, mirror-camera's 12,000). A heavy card now samples that frame in row bands and traces its
 * paths in slices, a few ms a task (`../widgets/slices.ts`), and fills it once in the last task: the same dots in the
 * same fills as the one-shot frame, so the same pixels. A light card keeps its one-shot first frame.
 *
 * Plain TypeScript (no React), so the rule and the steps are checked in Node (`scripts/verify/first-frame.ts`).
 */
import type { DotStyle, GridConfig, Layer, ThemeTokens } from '../engine/types'
import { createDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import { sampleLayersSteps } from '../engine/sampler/gridSampler'
import { renderBufferSteps, splits } from '../engine/renderer/canvasBuffer'
import { warmSlices } from '../widgets/slices'
import { gpuTag } from '../engine/renderer/webgl/tag'

/** A live card whose first frame may light more dots than this samples it in bands. The static entrance's worker bar (#819). */
export const BAND_FIRST_DOTS = 4000
/** Rows a sample step takes, dots a trace step takes, and about how long (ms) a task runs steps for. */
export const BAND_ROWS = 4, TRACE_DOTS = 512, BAND_MS = 6

/** Probe every this many cells (each way) of a field with no cells of its own: about 1/16 of its window is evaluated. */
const PROBE = 4

/**
 * About how many dots a frame of `layers` lights, from the layers alone (nothing is sampled or drawn): a site layer's
 * sites; a field with cells on its own grid, its lit cells (a typed-array scan); a GPU field, every cell of
 * its window (its program runs for each); any other field, its lit share of a
 * 1-in-16 probe of its window (`bounds`, else the whole grid of its lattice) times the window. Overlapping layers add up,
 * so a card with a full backdrop under its picture reads a little high.
 */
export function estimateDots(layers: readonly Layer[], grid: GridConfig): number {
  let n = 0
  for (const l of layers) {
    if (l.sites) { n += l.sites.length; continue }
    const [kx, ky] = factors(l.lattice), [ox, oy] = l.origin ?? [0, 0]
    const cols = Math.max(1, Math.floor((grid.cols - ox) / kx)), rows = Math.max(1, Math.floor((grid.rows - oy) / ky))
    const f = l.field, b = f.bounds
    const c0 = b ? Math.max(0, Math.floor(b[0])) : 0, r0 = b ? Math.max(0, Math.floor(b[1])) : 0
    const c1 = b ? Math.min(cols - 1, Math.ceil(b[2])) : cols - 1, r1 = b ? Math.min(rows - 1, Math.ceil(b[3])) : rows - 1
    if (c0 > c1 || r0 > r1) continue
    // a GPU field drawn on the CPU (no WebGL2, or a GPU too slow) runs its program for every cell of its window, lit or
    // not: count them all. Its lit share (a starfield's sparse stars) said light, and its first frame was one long task (#794)
    if (gpuTag(f)) { n += (c1 - c0 + 1) * (r1 - r0 + 1); continue }
    const cells = f.cells
    if (cells && cells.cols === cols && cells.rows === rows) {
      const d = cells.data, m = cells.mask
      for (let r = r0; r <= r1; r++) for (let c = c0, k = r * cols + c0; c <= c1; c++, k++) if (d[k] > 0 && !(m && m[k] < 0)) n++
      continue
    }
    // the sampler's cell centres (gridSampler `cellU`) and, for a footprint field, its cell size
    const du = 1 / Math.max(1, cols - 1), dv = 1 / Math.max(1, rows - 1)
    let lit = 0, probes = 0
    for (let r = r0 + (PROBE >> 1) % (r1 - r0 + 1); r <= r1; r += PROBE) {
      const v = rows === 1 ? .5 : r * dv
      for (let c = c0 + (PROBE >> 1) % (c1 - c0 + 1); c <= c1; c += PROBE) {
        const u = cols === 1 ? .5 : c * du, value = f.footprint ? f(u, v, du, dv) : f(u, v)
        probes++
        if (value > 0) lit++
      }
    }
    if (probes) n += Math.round(lit / probes * (c1 - c0 + 1) * (r1 - r0 + 1))
  }
  return n
}

const factor = (k: number | undefined) => (k !== undefined && Number.isFinite(k) && k > 0 ? k : 1)
const factors = (k: Layer['lattice']): [number, number] => (Array.isArray(k) ? [factor(k[0]), factor(k[1])] : [factor(k), factor(k)])

/**
 * Does a live card's first frame, the one drawn before paint on a canvas its live frames haven't used yet, go in bands?
 * When the card keeps no local state right now (`local`: input answers at once), no transient runs (an entrance's first
 * frame is blank and draws nothing; a burst, change or migration needs its frame now), the canvas isn't a blank one
 * that replaced a canvas this card already drew on (`remounted`: a renderer switch, where the card would vanish until
 * the last band), and the frame is heavy. `dots` is asked last, so a card that fails a cheaper test never pays for it.
 */
export function bandFirstFrame(o: { local: boolean; transient: string | undefined; remounted: boolean }, dots: () => number): boolean {
  return !o.local && !o.transient && !o.remounted && dots() > BAND_FIRST_DOTS
}

/** Backing-store dimensions for offscreen rasterization during a banded first frame. */
export interface BandSurface { bw: number; bh: number; scale: number }
/** Pre-rasterized offscreen canvas ready to blit once in `fillBand` if the surface size still matches. */
export interface BandStage extends BandSurface { canvas: OffscreenCanvas | HTMLCanvasElement }
/** A banded frame: its dots, its traced fills (null: a frame that splits its fills draws through `renderCanvasBuffer`), and an optional pre-rasterized stage. */
export interface BandFrame { buf: DotBuffer; fill: ((ctx: CanvasRenderingContext2D) => number) | null; stage?: BandStage | null; steps: number }

function makeStage(bw: number, bh: number, scale: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null {
  if (!(bw > 0) || !(bh > 0)) return null
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(bw, bh), ctx = canvas.getContext('2d')
    if (ctx) { ctx.setTransform(scale, 0, 0, scale, 0, 0); return { canvas, ctx } }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = bw; canvas.height = bh
    const ctx = canvas.getContext('2d')
    if (ctx) { ctx.setTransform(scale, 0, 0, scale, 0, 0); return { canvas, ctx } }
  }
  return null
}

/** The steps of one banded frame: row bands of the sample, slices of its trace, then optional sliced fills onto a staging canvas. `step()` is true while steps remain. */
export function bandSteps(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, split: number): { step: () => boolean; frame: BandFrame; raster: (getSize: () => BandSurface) => void } {
  const buf = createDotBuffer(grid.cols * grid.rows), sample = sampleLayersSteps(layers, grid, style, theme, buf)
  const frame: BandFrame = { buf, fill: null, stage: null, steps: 0 }
  let trace: ReturnType<typeof renderBufferSteps> | null = null, sampled = false, traced = false
  let getSize: (() => BandSurface) | null = null
  let stage: { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D; bw: number; bh: number; scale: number } | null = null
  const step = () => {
    frame.steps++
    if (!sampled) {
      if (sample(BAND_ROWS)) return true
      sampled = true
      if (splits(buf, split)) return false
      trace = renderBufferSteps(buf); frame.fill = trace.fill
      return true
    }
    if (!traced) {
      if (trace!.trace(TRACE_DOTS)) return true
      traced = true
      if (!getSize || trace!.fillCount() < 1) return false
      const sz = getSize(), s = makeStage(sz.bw, sz.bh, sz.scale)
      if (!s) return false
      stage = { ...s, ...sz }
      return true
    }
    if (stage) {
      const cur = getSize!()
      if (cur.bw !== stage.bw || cur.bh !== stage.bh || cur.scale !== stage.scale) { stage = null; frame.stage = null; return false }
      if (trace!.fillNext(stage.ctx as CanvasRenderingContext2D)) return true
      frame.stage = { canvas: stage.canvas, bw: stage.bw, bh: stage.bh, scale: stage.scale }
      stage = null
    }
    return false
  }
  return { step, frame, raster: fn => { getSize = fn } }
}

/** Run a banded frame's steps over macrotasks, about `BAND_MS` a task; `done(frame)` in the last one. Returns a cancel. */
export function runBands(steps: ReturnType<typeof bandSteps>, done: (frame: BandFrame) => void, getSize?: () => BandSurface): () => void {
  if (getSize) steps.raster(getSize)
  return warmSlices(steps.step, BAND_MS)(() => done(steps.frame))
}
