/**
 * Field IR black-hole pack: `lens(b, psi)` and `bend(b)` as IR builtins (`./blackhole.ts`, rs = 1). A side-effect
 * import (idempotent), like the noise pack (`../noise/ir.ts`): it registers the names and arities, the cost weights,
 * the JS implementations (`irMath`), the oracle (`IR_REF`) and one GLSL prelude under 'lens' (`GLSL_PRELUDE` points
 * both names at it). Only the GPU board imports it, so it stays out of first load. Device bytecode rejects both.
 *
 * | builtin | meaning |
 * | `lens(b, psi)` | u = rs/r of the ray with impact parameter b after sweeping psi (0: gone out again, 1: fallen in). CPU: the table (`lensU`); GPU: RK4 like `rayU` (a call further along the same ray carries on from the last) |
 * | `bend(b)` | total bending of an escaping ray in radians, -1 when it falls in. CPU: a table (`bendU`); GPU: the quadrature of `deflection` |
 *
 * Why a pack: a ray is two numbers of state (u, u') carried through a loop, and an IR fold carries one, so the orbit
 * cannot be written in IR itself. The CPU needs the table to hold the frame budget; the table cannot ride into GLSL.
 */
import { IR_COST, IR_FUNCTIONS, type LensFn } from '../ir/ast'
import { GLSL_HELPERS, GLSL_PRELUDE } from '../ir/emit'
import { IR_REF } from '../ir/reference'
import { irMath } from '../ir/runtime'
import { LENS_GLSL, bendU, deflection, lensU, rayU } from './blackhole'

const PACK: Record<LensFn, [arity: number, js: (...a: number[]) => number, ref: (...a: number[]) => number, cost: number]> = {
  // the GPU's worst case is 26 RK4 steps of ~30 operations
  lens: [2, (b, psi) => lensU(b, psi), (b, psi) => rayU(b, psi, .02), 800],
  bend: [1, b => bendU(b), b => deflection(b), 240],
}
for (const [name, [n, js, ref, cost]] of Object.entries(PACK) as [LensFn, (typeof PACK)[LensFn]][]) {
  ;(IR_FUNCTIONS as Record<string, number>)[name] = n
  IR_COST.fn[name] = cost
  irMath[name] = js
  IR_REF[name] = ref
  GLSL_HELPERS[name] = name === 'lens' ? LENS_GLSL : ''
  GLSL_PRELUDE[name] = 'lens'
}

/** The pack's builtin names (also a handle for consumers that only need the import's side effect). */
export const IR_LENS_BUILTINS = Object.keys(PACK) as LensFn[]
