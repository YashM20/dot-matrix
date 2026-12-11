/**
 * Field IR → JS `Field`. The default backend is a register program run a row at a time (`vec.ts`, no `eval`, CSP-safe). `mode:
 * 'function'` emits straight-line JS and builds it with `new Function` for speed, for registered card
 * presets only (visitor programs compile with `compileUntrusted`, which can't ask for it). The body must
 * pass the token allowlist (`allow.ts`) first; if it doesn't, the program falls back to the register program.
 * Browsers (pages and workers) always get the register program: the site's CSP has no 'unsafe-eval', and even a refused
 * attempt logs a CSP violation and a Trusted Types report (#198). Only Node (the scripts and parity tests) builds code.
 */
import type { Field } from '../types'
import { allowedBody } from './allow'
import { validate, type IRInfo, type Node } from './ast'
import { emitJS } from './emit'
import { irMath } from './runtime'
import { compileVec } from './vec'
import { makeVecRunner } from './vecRun'

/** Per-frame inputs. `pointer` is in the field's u/v; absent = (-1, -1), up. Missing data keys read 0. */
export interface IREnv { t?: number; data?: Readonly<Record<string, number>>; pointer?: { x: number; y: number; down?: boolean | number } }
export interface IRProgram {
  /** A Field for one frame's inputs; values are clamped to [0, 1] (NaN → 0) unless compiled `raw`. */
  (env?: IREnv): Field
  info: IRInfo
  mode: 'closure' | 'function'
}
export interface CompileOptions { mode?: 'closure' | 'function'; raw?: boolean }

// input slots (u and v are 0 and 1, filled per dot by the runner)
const T = 2, PX = 3, PY = 4, PD = 5, INPUTS = 6

const clamp01 = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0)
const own = (o: object | undefined, key: string) => o !== undefined && Object.prototype.hasOwnProperty.call(o, key)
function inputs(env: IREnv, data: string[], into: Float64Array) {
  const p = env.pointer
  into[T] = env.t ?? 0
  into[PX] = p ? p.x : -1
  into[PY] = p ? p.y : -1
  into[PD] = p?.down ? 1 : 0
  data.forEach((key, i) => { const x = own(env.data, key) ? env.data![key] : 0; into[INPUTS + i] = typeof x === 'number' ? x : 0 })
}

/** Code may be built only outside a browser: no `document` (a page) and no `WorkerGlobalScope` (a worker). */
const CAN_EVAL = typeof document === 'undefined' && typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === 'undefined'

type Fn = (u: number, v: number, t: number, px: number, py: number, pd: number, D: Float64Array, M: typeof irMath) => number
/**
 * The `new Function` backend for an emitted body that reads `dataCount` data values. Null when the body breaks the
 * token allowlist or it runs in a browser (`CAN_EVAL`); the caller then uses the closure tree.
 */
export function buildFunction(body: string, dataCount: number): Fn | null {
  if (!CAN_EVAL || !allowedBody(body, dataCount)) return null
  try { return new Function('u', 'v', 't', 'px', 'py', 'pd', 'D', 'M', `"use strict";\n${body}`) as Fn } catch { return null }
}
function tryFunction(ast: Node): { fn: Fn; data: string[] } | null {
  const { body, data } = emitJS(ast), fn = buildFunction(body, data.length)
  return fn && { fn, data }
}

/** Compile a validated AST to a JS program; call it with the frame's inputs to get a `Field`. */
export function compileJS(ast: Node, opts: CompileOptions = {}): IRProgram {
  const info = validate(ast), out = opts.raw ? (x: number) => x : clamp01
  const gen = opts.mode === 'function' ? tryFunction(ast) : null
  const vec = compileVec(ast, info.data, !!opts.raw)
  let program: (env?: IREnv) => Field
  if (gen) {
    const { fn, data } = gen
    program = (env = {}) => {
      const s = vec.initS.slice()
      inputs(env, data, s)
      const D = s.subarray(INPUTS, INPUTS + data.length), t = s[T], px = s[PX], py = s[PY], pd = s[PD]
      const { evalRow } = makeVecRunner(vec, s)
      const f: Field = (u, v) => out(fn(u, v, t, px, py, pd, D, irMath))
      f.evalRow = evalRow
      return f
    }
  } else {
    program = (env = {}) => {
      const s = vec.initS.slice()
      inputs(env, info.data, s)
      const { evalOne, evalRow } = makeVecRunner(vec, s)
      const f: Field = evalOne
      f.evalRow = evalRow
      return f
    }
  }
  return Object.assign(program, { info, mode: gen ? 'function' as const : 'closure' as const })
}
