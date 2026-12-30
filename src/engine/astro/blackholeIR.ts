/**
 * Field IR black-hole pack: `lens(b, psi)` and `bend(b)` as IR builtins (`./blackhole.ts`, rs = 1). A side-effect
 * import (idempotent), like the noise pack (`../noise/ir.ts`): it registers the names and arities, the cost weights,
 * the JS implementations (`irMath`), the oracle (`IR_REF`) and one GLSL prelude under 'lens' (`GLSL_PRELUDE` points
 * both names at it). Only the GPU board imports it, so it stays out of first load. Device bytecode rejects both.
 *
 * | builtin | meaning |
 * | `lens(b, psi)` | u = rs/r of the ray with impact parameter b after sweeping psi (0: gone out again, 1: fallen in). CPU: the table (`lensU`); GPU: RK4 like `rayU` (a call further along the same ray carries on from the last) |
 * | `bend(b)` | total bending of an escaping ray in radians, -1 when it falls in. CPU: a table (`bendU`); GPU: the quadrature of `deflection` |
 * | `disc(r, a, c)` | channel c (0 threads, 1 clouds, 2 dust, 3 sparks) of the gas at radius r, azimuth a (`./disc.ts`). CPU: a small table (`discU`); GPU: a texture the renderer builds once (`PACK_TEXTURES`) |
 *
 * Why a pack: a ray is two numbers of state (u, u') carried through a loop, and an IR fold carries one, so the orbit
 * cannot be written in IR itself. The CPU needs the table to hold the frame budget; the table cannot ride into GLSL.
 * The gas is a texture because the same noise worked out per dot (four crossings, two flow phases, ~24 octaves each)
 * costs several times a frame's budget; read from a texture it is a few fetches.
 */
import { IR_COST, IR_FUNCTIONS, type LensFn } from '../ir/ast'
import { GLSL_HELPERS, GLSL_PRELUDE } from '../ir/emit'
import { IR_REF } from '../ir/reference'
import { irMath } from '../ir/runtime'
import { PACK_TEXTURES } from '../renderer/webgl/packTex'
import { LENS_GLSL, bendU, deflection, lensU, rayU } from './blackhole'
import { DISC_BUILD_FS, DISC_GLSL, DISC_LEVELS, discU } from './disc'

const PACK: Record<LensFn, [arity: number, js: (...a: number[]) => number, ref: (...a: number[]) => number, cost: number]> = {
  // the GPU's worst case is 26 RK4 steps of ~30 operations
  lens: [2, (b, psi) => lensU(b, psi), (b, psi) => rayU(b, psi, .02), 800],
  bend: [1, b => bendU(b), b => deflection(b), 240],
  // eight bilinear fetches' worth (trilinear, a vec4 read for one channel)
  disc: [3, (r, a, c) => discU(r, a, c), (r, a, c) => discU(r, a, c), 40],
}
for (const [name, [n, js, ref, cost]] of Object.entries(PACK) as [LensFn, (typeof PACK)[LensFn]][]) {
  ;(IR_FUNCTIONS as Record<string, number>)[name] = n
  IR_COST.fn[name] = cost
  irMath[name] = js
  IR_REF[name] = ref
  GLSL_HELPERS[name] = name === 'lens' ? LENS_GLSL : name === 'disc' ? DISC_GLSL : ''
  GLSL_PRELUDE[name] = name === 'disc' ? 'disc' : 'lens'
}
PACK_TEXTURES.uDisc = { w: DISC_LEVELS.full.cols, h: DISC_LEVELS.full.rows, fs: DISC_BUILD_FS, repeatX: true }

/** The pack's builtin names (also a handle for consumers that only need the import's side effect). */
export const IR_LENS_BUILTINS = Object.keys(PACK) as LensFn[]
