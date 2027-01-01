/**
 * Field IR (`dot`) v0: a tiny, pure, size-bounded expression language for fields.
 *   parse(src) → AST → compileJS(ast)(env) → Field     (CPU; closure tree, CSP-safe)
 *                    → emitGLSL(ast)                    (GPU; GLSL ES 3.0 function)
 *                    → serialize(ast) / deserialize()   (JSON, validated, no eval)
 *                    → compileBytecode(ast)             (f32 stack VM bytecode for devices; runBytecode / targets/esp32/dotvm.c)
 * Grammar and semantics: docs/DOT-MATRIX-ENGINE-PLAN.md › Field IR.
 */
import type { FrameContext } from '../context'
import type { GridConfig } from '../types'
import { validate } from './ast'
import { compileJS, type CompileOptions, type IREnv, type IRProgram } from './compile'
import { emitGLSL } from './emit'
import { parse } from './parse'

export { IR_COST, IR_FUNCTIONS, IR_LIMITS, IRError, nodeCost, deserialize, serialize, validate, type IRInfo, type Node as IRNode } from './ast'
export { parse } from './parse'
export { IR_CHECK_STEPS, IR_FRAME_MS, irGuard, type GuardState, type IRGuard } from './guard'
export { compileJS, type CompileOptions, type IREnv, type IRProgram } from './compile'
export { emitGLSL, emitJS } from './emit'
export { reference, referenceField } from './reference'
export { BC_MAX_STEPS, BC_STACK, BC_VERSION, OP as BC_OP, bytecodeInfo, compileBytecode, loadBytecode, runBytecode, verifyBytecode, type BytecodeInfo, type BytecodeProgram } from './bytecode'

const cache = new Map<string, IRProgram>()
/** Parse + compile IR source once (memoised by source and mode). Throws `IRError` on bad source. */
export function irProgram(src: string, opts: CompileOptions = {}): IRProgram {
  const key = `${opts.mode ?? 'closure'}${opts.raw ? '+raw' : ''}\n${src}`
  let p = cache.get(key)
  if (!p) {
    // tag each frame's field with its source so a card spec can carry it as an `ir` layer (src/spec)
    const run = compileJS(parse(src), opts), from = opts.raw ? { ir: src, raw: true } : { ir: src }
    cache.set(key, (p = Object.assign((env?: IREnv) => { const f = run(env); f.from = from; return f }, { info: run.info, mode: run.mode })))
  }
  return p
}

/**
 * Compile a program a visitor wrote or opened (MAKE · CODE, the studio, DOTS, links, the remix gallery, the essay's IR
 * figure, card spec documents): always the closure tree, never `new Function`. It takes no `mode`, so code is only
 * ever built from registered card sources (`scripts/ir-sandbox.ts` checks the callers).
 */
export function compileUntrusted(src: string, opts: { raw?: boolean } = {}): IRProgram {
  return irProgram(src, { mode: 'closure', raw: opts.raw === true })
}

const glsl = new Map<string, { glsl: string; data: string[]; nodes: number }>()
/**
 * A card's program as GLSL only, parsed once and memoised: the GLSL function, the data keys it reads and its node count.
 * A GPU card that brings its own CPU field (the same values in plain JS) needs nothing more, so it skips the JS compile
 * `irProgram` does and the main thread's cold start with it (#932).
 */
export function irGLSL(src: string): { glsl: string; data: string[]; nodes: number } {
  let g = glsl.get(src)
  if (!g) { const ast = parse(src), info = validate(ast); glsl.set(src, (g = { glsl: emitGLSL(ast), data: info.data, nodes: info.nodes })) }
  return g
}
/** Has `irGLSL` already turned this source into GLSL? (A card's warm-up skips what an earlier frame did.) */
export const hasGLSL = (src: string): boolean => glsl.has(src)

/** Every source `irProgram` or `irGLSL` has compiled so far (the cost check lists the repo's programs with it). */
export const irSources = (): string[] => [...new Set([...[...cache.keys()].map(k => k.slice(k.indexOf('\n') + 1)), ...glsl.keys()])]

/**
 * IR inputs from a frame context: `t`, `data`, and the primary pointer mapped from card cells to
 * the u/v of `rect` = [col, row, w, h] on `grid` (default: the whole grid).
 */
export function contextEnv(ctx: FrameContext, grid: GridConfig, rect: [number, number, number, number] = [0, 0, grid.cols, grid.rows]): IREnv {
  const p = ctx.pointers?.find(q => !q.up), [col, row, w, h] = rect
  return { t: ctx.t, data: ctx.data, pointer: p && { x: (p.x - col) / w, y: (p.y - row) / h, down: p.down } }
}
