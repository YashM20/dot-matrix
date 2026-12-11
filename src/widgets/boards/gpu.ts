/**
 * Board · GPU — Field IR cards drawn by the WebGL2 renderer at a pitch only the GPU can hold: the IR is
 * evaluated per dot on the GPU (`gpuIR`), `density`× finer than the card's own lattice. Without WebGL2
 * (and in goldens, SVG export, describe) the same program is sampled on the CPU at the card pitch, so
 * the card still reads as itself, just coarser. Still frames (reduced motion) and OG images draw the passes too.
 */
import { irProgram } from '../../engine/ir'
import { gpuIR, layerPass, type GPUField } from '../../engine/renderer/webgl'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { Layer, Tone } from '../../engine/types'
import { TINY_PROGRAMS } from '../creditSources'
import { TILE, layer, layoutFor, tileStyle, type WidgetContext, type WidgetPreset } from '../types'

const T = layoutFor(TILE)
const tile = { group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, credit: TINY_PROGRAMS } as const
/** The IR window: full width, rows 10–129 (label above, footer below). */
const ORIGIN: [number, number] = [0, 10], ROWS = 120, FOOT = 134, SUB_ROWS = latticeGrid(TILE, 1, ORIGIN).rows

export const kilo = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n))
/** The dots a GPU layer draws: its pass's instances, from the same `layerPass` the WebGL2 renderer runs (#241). */
export const fineDots = (l: Layer) => { const p = layerPass(l, TILE, tileStyle, TILE.pitch ?? 2.25); return p ? p.cols * p.rows : 0 }
const counted = new Map<string, number>(), footers = new Map<string, Layer>()
/** One GPU field over the IR window, plus a footer naming the dots it draws and the program's size. */
function gpuCard(src: string, density: number, tone: Tone, ctx: WidgetContext): Layer[] {
  const program = irProgram(src, { mode: 'function' })
  const ir = gpuIR(src, { t: ctx.t, data: ctx.data }, { density, program, bounds: [0, 0, TILE.cols - 1, ROWS - 1] })
  const evalRow = ir.evalRow ? (us: Float64Array, c0: number, c1: number, v: number, out: Float64Array) => {
    if (v * (SUB_ROWS - 1) <= ROWS - .5) ir.evalRow!(us, c0, c1, v, out); else out.fill(0, 0, c1 - c0 + 1)
  } : undefined
  // zero below the window, so `bounds` stays a pure hint (the GPU pass only covers the bounds anyway)
  const field: GPUField = Object.assign((u: number, v: number) => (v * (SUB_ROWS - 1) <= ROWS - .5 ? ir(u, v) : 0), { bounds: ir.bounds, gpu: ir.gpu, evalRow })
  const gpu: Layer = { field, lattice: 1, origin: ORIGIN, tone }
  let foot = footers.get(src)
  if (!foot) {
    let dots = counted.get(src)
    if (dots === undefined) counted.set(src, (dots = fineDots(gpu)))
    footers.set(src, (foot = layer(T.text(`${kilo(dots)} DOTS  ${program.info.nodes} NODES`, 0, FOOT), 'idle')))
  }
  return [gpu, foot]
}

// ── PLASMA ── half a million dots: four interfering sines folded into contour bands.
export const PLASMA_SRC = `// four interfering sines, folded into contour bands
let x = u * 9; let y = v * 7.5;
let s = sin(x + t * .6) + sin(y * 1.3 - t * .45)
      + sin((x + y) * .7 + t * .3) + sin(length(x - 4.5, y - 3.7) * 1.8 - t * .8);
.5 + .5 * sin(s * 1.9)`
export const gpuPlasma: WidgetPreset = {
  id: 'gpu-plasma', name: 'Plasma', label: 'PLASMA', ...tile,
  layers: ctx => gpuCard(PLASMA_SRC, 5.42, 'auto', ctx),
}

// ── STARFIELD ── six depth shells of hashed stars flying at the eye; the board's one red is the live dot.
// Owner's call on #241: near stars stay soft glowing clusters of fine dots, an exception to the AGENTS.md rule that bigger
// elements are sites. The single-site version read too sparse for a half-million-dot card.
// A star whose disc would reach the window's top or bottom edge fades out whole, so none is cut flat by the edge.
const EDGE = (ROWS - .5) / (SUB_ROWS - 1) - .5 // y of the window's bottom edge (the top is y = -.5)
export const STARS_SRC = `// six depth shells of hashed stars flying at the eye
let x = (u - .5) * 1.2; let y = v - .5;
for i in 0..6 with s = 0 {
  let w = fract(i / 6 - t * .06);
  let px = x * 26 * w + i * 7.3; let py = y * 26 * w - i * 3.1;
  let cx = floor(px); let cy = floor(py);
  let h = hash(cx + i * 61, cy);
  let dx = px - cx - .2 - .6 * hash(cx, cy + i * 13);
  let dy = py - cy - .2 - .6 * hash(cy, cx - i * 7);
  let size = .05 + .22 * (1 - w);
  let k = max(26 * w, .01); let yc = y - dy / k; let r = size / k;
  let edge = smoothstep(0, .03, min(yc - r + .5, ${EDGE.toFixed(4)} - yc - r));
  let lit = (h > .72) * (1 - smoothstep(size * .3, size, length(dx, dy)));
  max(s, lit * edge * (1 - smoothstep(.75, 1, w)) * smoothstep(0, .08, w) * (.4 + .6 * h))
}`
export const gpuStarfield: WidgetPreset = {
  id: 'gpu-starfield', name: 'Starfield', label: 'STARFIELD', live: true, ...tile,
  layers: ctx => gpuCard(STARS_SRC, 4, 'value', ctx),
}

export const gpuBoard = [gpuPlasma, gpuStarfield]
