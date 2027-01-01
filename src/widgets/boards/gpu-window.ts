/**
 * The GPU board's shared frame: the IR window every card draws its field in (full width, rows 10–129, the label above
 * and the footer below), and the dot count the footer names. Kept apart so card files can share it without importing
 * the board.
 */
import type { IREnv } from '../../engine/ir'
import { irGLSL, irProgram } from '../../engine/ir'
import { gpuIR, layerPass, type GPUField } from '../../engine/renderer/webgl'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { CellBounds, Field, Layer } from '../../engine/types'
import { TILE, tileStyle } from '../types'

/** The IR window: full width, rows 10–129 (label above, footer below). */
export const ORIGIN: [number, number] = [0, 10]
export const ROWS = 120, FOOT = 134, SUB_ROWS = latticeGrid(TILE, 1, ORIGIN).rows
const BOUNDS: CellBounds = [0, 0, TILE.cols - 1, ROWS - 1]

export const kilo = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n))
/** The dots a GPU layer draws: its pass's instances, from the same `layerPass` the WebGL2 renderer runs (#241). */
export const fineDots = (l: Layer) => { const p = layerPass(l, TILE, tileStyle, TILE.pitch ?? 2.25); return p ? p.cols * p.rows : 0 }

/**
 * A Field IR program over the window as a GPU field: `density`× finer on the GPU, the card lattice on the CPU, zero below
 * the window, so `bounds` stays a pure hint (the GPU pass only covers the bounds anyway). `cpu`: a JS field the CPU
 * samples in place of the compiled program (it must give the same values, zero below the window included); it is
 * returned itself with the GPU parts added, so its own speed hints (`cells`) carry over, and the program is only turned
 * into GLSL (`irGLSL`): its JS compile would never run.
 */
export function windowField(src: string, env: IREnv, density: number, cpu?: Field): GPUField {
  if (cpu) { const { glsl, data } = irGLSL(src); return Object.assign(cpu, { bounds: BOUNDS, gpu: { density, ir: { glsl, data, env } } }) }
  const program = irProgram(src, { mode: 'function' })
  const ir = gpuIR(src, env, { density, program, bounds: BOUNDS })
  const evalRow = ir.evalRow ? (us: Float64Array, c0: number, c1: number, v: number, out: Float64Array) => {
    if (v * (SUB_ROWS - 1) <= ROWS - .5) ir.evalRow!(us, c0, c1, v, out); else out.fill(0, 0, c1 - c0 + 1)
  } : undefined
  return Object.assign((u: number, v: number) => (v * (SUB_ROWS - 1) <= ROWS - .5 ? ir(u, v) : 0), { bounds: ir.bounds, gpu: ir.gpu, evalRow })
}
