/**
 * CSP-safe stage-split, row-vectorized Field IR evaluator (no `eval`, no `new Function`).
 *
 * Lowers a validated AST to a flat 3-address register program (`Int32Array`, 6 ints/op) and classifies
 * every register by binding time (Jones, Gomard & Sestoft 1993):
 *   - S_CONST (0): compile-time constant, folded during lowering;
 *   - S_FRAME (1): depends only on `t`, `pointer`, `data` — evaluated once per frame;
 *   - S_ROW   (2): depends on `v` (or a scalar loop index) — evaluated once per row;
 *   - S_VEC   (3): depends on `u` — evaluated across an entire row of columns in tight `Float64Array` loops
 *                  (Boncz, Zukowski & Nes 2005 vectorized execution: 144× less dispatch overhead on TILE grids).
 *
 * Matches `irMath` / `reference.ts` bit-for-bit in IEEE-754 float64.
 */
import type { BinOp, FnName, Node } from './ast'
import { irMath, smallPow } from './runtime'

// Register stages (ordered by variability)
const S_CONST = 0, S_FRAME = 1, S_ROW = 2, S_VEC = 3

// Opcodes (packed 6 ints per instruction: [op, dst, a, b, c, d])
const OP_COPY = 0, OP_BCAST = 1, OP_NEG = 2
const OP_ADD = 3, OP_SUB = 4, OP_MUL = 5, OP_DIV = 6, OP_MOD = 7, OP_POW = 8, OP_SPOW = 9
const OP_LT = 10, OP_LE = 11, OP_GT = 12, OP_GE = 13, OP_EQ = 14, OP_NE = 15
const OP_COND = 16
const OP_SIN = 17, OP_COS = 18, OP_ABS = 19, OP_FLOOR = 20, OP_FRACT = 21, OP_SQRT = 22, OP_EXP = 23, OP_SIGN = 24
const OP_MIN = 25, OP_MAX = 26, OP_STEP = 27, OP_ATAN = 28, OP_LEN = 29, OP_HASH = 30
const OP_CLAMP = 31, OP_MIX = 32, OP_SMOOTH = 33, OP_SDCIRCLE = 34, OP_SDBOX = 35, OP_SDRING = 36
const OP_CALL_DYN = 37
const OP_LOOP_INIT = 38, OP_LOOP_END = 39

const BIN_OP: Record<BinOp, number> = {
  '+': OP_ADD, '-': OP_SUB, '*': OP_MUL, '/': OP_DIV, '%': OP_MOD, '^': OP_POW,
  '<': OP_LT, '<=': OP_LE, '>': OP_GT, '>=': OP_GE, '==': OP_EQ, '!=': OP_NE,
}
const FN_OP: Partial<Record<FnName, number>> = {
  sin: OP_SIN, cos: OP_COS, abs: OP_ABS, floor: OP_FLOOR, fract: OP_FRACT, sqrt: OP_SQRT, exp: OP_EXP, sign: OP_SIGN,
  min: OP_MIN, max: OP_MAX, step: OP_STEP, atan: OP_ATAN, length: OP_LEN, hash: OP_HASH,
  clamp: OP_CLAMP, mix: OP_MIX, smoothstep: OP_SMOOTH, sdCircle: OP_SDCIRCLE, sdBox: OP_SDBOX, sdRing: OP_SDRING,
}

const INPUT_SLOT: Record<string, number> = { u: 0, v: 1, t: 2, 'pointer.x': 3, 'pointer.y': 4, 'pointer.down': 5 }
export const VEC_INPUTS = 6

/** Shared vector register scratch (grown as needed, never reallocated per frame; re-entrancy depth-guarded). */
let vPool = new Float64Array(0), vDepth = 0
function acquireVec(need: number): Float64Array {
  vDepth++
  if (vDepth !== 1) return new Float64Array(need)
  if (vPool.length < need) vPool = new Float64Array(Math.max(need, vPool.length * 2, 4096))
  return vPool
}
function releaseVec() { vDepth-- }

// Inline murmur3 hash matching `src/engine/math.ts` `hash32(a, b, 0) >>> 8 / 16777216` bit-for-bit
const INV24 = 1 / 16777216
function fmix(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
const fix = (x: number) => (Number.isFinite(x) ? Math.round(x * 256) | 0 : 0)
const hashScalar = (a: number, b: number) => {
  let h = fmix((fix(a) + 0x9e3779b9) | 0)
  h = fmix((h ^ fix(b)) + 0x7f4a7c15 | 0)
  return (fmix((h + 0x165667b1) | 0) >>> 8) * INV24
}

/** Check whether an AST subtree depends on `u` (directly or through a vector-stage scope binding). */
function usesVec(n: Node, vecVars: ReadonlySet<string>): boolean {
  switch (n.k) {
    case 'num': case 'data': return false
    case 'in': return n.name === 'u'
    case 'ref': return vecVars.has(n.name)
    case 'neg': return usesVec(n.a, vecVars)
    case 'bin': return usesVec(n.a, vecVars) || usesVec(n.b, vecVars)
    case 'cond': return usesVec(n.c, vecVars) || usesVec(n.a, vecVars) || usesVec(n.b, vecVars)
    case 'call': return n.args.some(a => usesVec(a, vecVars))
    case 'let': {
      const v = usesVec(n.value, vecVars)
      const next = v ? new Set(vecVars).add(n.name) : vecVars.has(n.name) ? (s => { s.delete(n.name); return s })(new Set(vecVars)) : vecVars
      return usesVec(n.body, next)
    }
    case 'for': {
      if (usesVec(n.init, vecVars)) return true
      const next = new Set(vecVars); next.delete(n.i); next.delete(n.acc)
      return usesVec(n.body, next)
    }
  }
}

export interface VecProgram {
  regs: number
  vecSlots: number
  /** Per register: vector slot index (0..vecSlots-1), or -1 if scalar (in `S[r]`). */
  vSlot: Int32Array
  /** Initial values for `S` (compile-time constants at their register indices). */
  initS: Float64Array
  frameOps: Int32Array
  rowOps: Int32Array
  vecOps: Int32Array
  dynFns: FnName[]
  result: number
  resultVec: boolean
  raw: boolean
}

/** Compile a validated AST to a stage-split, row-vectorized register program. */
export function compileVec(ast: Node, data: string[], raw: boolean): VecProgram {
  let regs = VEC_INPUTS + data.length
  const stages: number[] = new Array(regs).fill(S_FRAME)
  stages[0] = S_VEC // u
  stages[1] = S_ROW // v
  const constVal = new Map<number, number>()
  const constReg = new Map<number, number>()
  const frameOps: number[] = [], rowOps: number[] = [], vecOps: number[] = []
  const dynCalls: DynCall[] = []

  const alloc = (stage: number) => { const r = regs++; stages[r] = stage; return r }
  const konst = (v: number): number => {
    // distinguish -0 and NaN safely: only dedup finite non-zero or +0
    if (Number.isFinite(v) && (v !== 0 || Object.is(v, 0))) {
      const hit = constReg.get(v)
      if (hit !== undefined) return hit
      const r = alloc(S_CONST); constVal.set(r, v); constReg.set(v, r); return r
    }
    const r = alloc(S_CONST); constVal.set(r, v); return r
  }
  const stream = (stage: number, inLoop: number[] | null) => inLoop ?? (stage <= S_FRAME ? frameOps : stage === S_ROW ? rowOps : vecOps)
  const push = (out: number[], op: number, dst: number, a = 0, b = 0, c = 0, d = 0) => { out.push(op, dst, a, b, c, d) }

  const evalConstOp = (op: number, a: number, b: number, c: number, d: number): number => {
    switch (op) {
      case OP_NEG: return -a
      case OP_ADD: return a + b
      case OP_SUB: return a - b
      case OP_MUL: return a * b
      case OP_DIV: return a / b
      case OP_MOD: return a - b * Math.floor(a / b)
      case OP_POW: return Math.pow(Math.abs(a), b)
      case OP_SPOW: { let r = b ? a : 1; for (let j = 1; j < b; j++) r *= a; return r }
      case OP_LT: return a < b ? 1 : 0
      case OP_LE: return a <= b ? 1 : 0
      case OP_GT: return a > b ? 1 : 0
      case OP_GE: return a >= b ? 1 : 0
      case OP_EQ: return a === b ? 1 : 0
      case OP_NE: return a !== b ? 1 : 0
      case OP_COND: return a !== 0 ? b : c
      case OP_SIN: return Math.sin(a)
      case OP_COS: return Math.cos(a)
      case OP_ABS: return Math.abs(a)
      case OP_FLOOR: return Math.floor(a)
      case OP_FRACT: return a - Math.floor(a)
      case OP_SQRT: return Math.sqrt(a)
      case OP_EXP: return Math.exp(a)
      case OP_SIGN: return Math.sign(a)
      case OP_MIN: return b < a ? b : a
      case OP_MAX: return a < b ? b : a
      case OP_STEP: return b < a ? 0 : 1
      case OP_ATAN: return Math.atan2(a, b)
      case OP_LEN: return Math.sqrt(a * a + b * b)
      case OP_HASH: return hashScalar(a, b)
      case OP_CLAMP: { const m = a < b ? b : a; return c < m ? c : m }
      case OP_MIX: return a + (b - a) * c
      case OP_SMOOTH: { let t = (c - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t) }
      case OP_SDCIRCLE: return Math.sqrt(a * a + b * b) - c
      case OP_SDBOX: { const dx = Math.abs(a) - c, dy = Math.abs(b) - d, px = dx > 0 ? dx : 0, py = dy > 0 ? dy : 0; return Math.sqrt(px * px + py * py) + Math.min(dx > dy ? dx : dy, 0) }
      case OP_SDRING: return Math.abs(Math.sqrt(a * a + b * b) - c) - d
      default: return NaN
    }
  }

  const lower = (n: Node, scope: ReadonlyMap<string, number>, inLoop: number[] | null): number => {
    if (n.k === 'call' && FN_OP[n.fn] === undefined) {
      const rs = n.args.map(arg => lower(arg, scope, inLoop))
      let st = S_FRAME
      for (const r of rs) if (stages[r] > st) st = stages[r]
      const dst = alloc(st), ci = dynCalls.push({ fn: n.fn, args: rs }) - 1
      push(stream(st, inLoop), OP_CALL_DYN, dst, ci)
      return dst
    }
    switch (n.k) {
      case 'num': return konst(n.v)
      case 'in': return INPUT_SLOT[n.name]
      case 'data': return VEC_INPUTS + data.indexOf(n.key)
      case 'ref': return scope.get(n.name)!
      case 'neg': {
        const a = lower(n.a, scope, inLoop), st = stages[a]
        if (st === S_CONST) return konst(-constVal.get(a)!)
        const dst = alloc(st); push(stream(st, inLoop), OP_NEG, dst, a); return dst
      }
      case 'bin': {
        const a = lower(n.a, scope, inLoop)
        if (n.op === '^') {
          const sp = smallPow(n.b)
          if (sp >= 0) {
            if (sp === 0) return konst(1)
            if (sp === 1) return a
            const st = stages[a]
            if (st === S_CONST) return konst(evalConstOp(OP_SPOW, constVal.get(a)!, sp, 0, 0))
            const dst = alloc(st); push(stream(st, inLoop), OP_SPOW, dst, a, sp); return dst
          }
        }
        const b = lower(n.b, scope, inLoop), st = Math.max(stages[a], stages[b]), op = BIN_OP[n.op]
        if (st === S_CONST) return konst(evalConstOp(op, constVal.get(a)!, constVal.get(b)!, 0, 0))
        const dst = alloc(st); push(stream(st, inLoop), op, dst, a, b); return dst
      }
      case 'cond': {
        const c = lower(n.c, scope, inLoop), a = lower(n.a, scope, inLoop), b = lower(n.b, scope, inLoop)
        if (stages[c] === S_CONST) return constVal.get(c)! !== 0 ? a : b
        const st = Math.max(stages[c], stages[a], stages[b])
        const dst = alloc(st); push(stream(st, inLoop), OP_COND, dst, c, a, b); return dst
      }
      case 'call': {
        const rs = n.args.map(arg => lower(arg, scope, inLoop))
        let st = S_CONST
        for (const r of rs) if (stages[r] > st) st = stages[r]
        const op = FN_OP[n.fn]!
        if (st === S_CONST) return konst(evalConstOp(op, constVal.get(rs[0]) ?? 0, constVal.get(rs[1]) ?? 0, constVal.get(rs[2]) ?? 0, constVal.get(rs[3]) ?? 0))
        const dst = alloc(st); push(stream(st, inLoop), op, dst, rs[0] ?? 0, rs[1] ?? 0, rs[2] ?? 0, rs[3] ?? 0); return dst
      }
      case 'let': {
        const v = lower(n.value, scope, inLoop)
        return lower(n.body, new Map(scope).set(n.name, v), inLoop)
      }
      case 'for': {
        const vecVars = new Set<string>()
        for (const [name, reg] of scope) if (stages[reg] === S_VEC) vecVars.add(name)
        const initR = lower(n.init, scope, inLoop)
        const loopIsVec = stages[initR] === S_VEC || usesVec(n.body, vecVars)
        const loopStage = loopIsVec ? S_VEC : S_ROW
        const out = inLoop ?? (loopIsVec ? vecOps : rowOps)
        const accR = alloc(loopStage), idxR = alloc(S_ROW)
        if (loopIsVec && stages[initR] < S_VEC) push(out, OP_BCAST, accR, initR)
        else push(out, OP_COPY, accR, initR)
        push(out, OP_LOOP_INIT, idxR, n.from, n.to)
        const bodyStart = out.length
        const nextScope = new Map(scope).set(n.i, idxR).set(n.acc, accR)
        const bodyR = lower(n.body, nextScope, out)
        if (bodyR !== accR) {
          if (loopIsVec && stages[bodyR] < S_VEC) push(out, OP_BCAST, accR, bodyR)
          else push(out, OP_COPY, accR, bodyR)
        }
        push(out, OP_LOOP_END, idxR, n.to, bodyStart)
        return accR
      }
    }
  }

  const result = lower(ast, new Map(), null)
  const vSlot = new Int32Array(regs).fill(-1)
  let vecSlots = 0
  for (let r = 0; r < regs; r++) if (stages[r] === S_VEC) vSlot[r] = vecSlots++
  const initS = new Float64Array(regs)
  for (const [r, val] of constVal) initS[r] = val

  return {
    regs, vecSlots, vSlot, initS,
    frameOps: Int32Array.from(frameOps),
    rowOps: Int32Array.from(rowOps),
    vecOps: Int32Array.from(vecOps),
    dynFns: dynCalls as unknown as FnName[],
    result, resultVec: stages[result] === S_VEC, raw,
  }
}

interface DynCall { fn: FnName; args: number[] }

/** Execute a scalar-only instruction stream (`frameOps` or `rowOps`) into `S`. */
export function runScalarOps(ops: Int32Array, S: Float64Array, dynCalls: DynCall[]): void {
  const M = irMath
  for (let ip = 0, end = ops.length; ip < end; ip += 6) {
    const op = ops[ip], dst = ops[ip + 1], a = ops[ip + 2], b = ops[ip + 3], c = ops[ip + 4], d = ops[ip + 5]
    switch (op) {
      case OP_COPY: S[dst] = S[a]; break
      case OP_NEG: S[dst] = -S[a]; break
      case OP_ADD: S[dst] = S[a] + S[b]; break
      case OP_SUB: S[dst] = S[a] - S[b]; break
      case OP_MUL: S[dst] = S[a] * S[b]; break
      case OP_DIV: S[dst] = S[a] / S[b]; break
      case OP_MOD: { const va = S[a], vb = S[b]; S[dst] = va - vb * Math.floor(va / vb); break }
      case OP_POW: S[dst] = Math.pow(Math.abs(S[a]), S[b]); break
      case OP_SPOW: { const x = S[a]; let r = b ? x : 1; for (let j = 1; j < b; j++) r *= x; S[dst] = r; break }
      case OP_LT: S[dst] = S[a] < S[b] ? 1 : 0; break
      case OP_LE: S[dst] = S[a] <= S[b] ? 1 : 0; break
      case OP_GT: S[dst] = S[a] > S[b] ? 1 : 0; break
      case OP_GE: S[dst] = S[a] >= S[b] ? 1 : 0; break
      case OP_EQ: S[dst] = S[a] === S[b] ? 1 : 0; break
      case OP_NE: S[dst] = S[a] !== S[b] ? 1 : 0; break
      case OP_COND: S[dst] = S[a] !== 0 ? S[b] : S[c]; break
      case OP_SIN: S[dst] = Math.sin(S[a]); break
      case OP_COS: S[dst] = Math.cos(S[a]); break
      case OP_ABS: S[dst] = Math.abs(S[a]); break
      case OP_FLOOR: S[dst] = Math.floor(S[a]); break
      case OP_FRACT: { const x = S[a]; S[dst] = x - Math.floor(x); break }
      case OP_SQRT: S[dst] = Math.sqrt(S[a]); break
      case OP_EXP: S[dst] = Math.exp(S[a]); break
      case OP_SIGN: S[dst] = Math.sign(S[a]); break
      case OP_MIN: { const va = S[a], vb = S[b]; S[dst] = vb < va ? vb : va; break }
      case OP_MAX: { const va = S[a], vb = S[b]; S[dst] = va < vb ? vb : va; break }
      case OP_STEP: S[dst] = S[b] < S[a] ? 0 : 1; break
      case OP_ATAN: S[dst] = Math.atan2(S[a], S[b]); break
      case OP_LEN: { const x = S[a], y = S[b]; S[dst] = Math.sqrt(x * x + y * y); break }
      case OP_HASH: S[dst] = hashScalar(S[a], S[b]); break
      case OP_CLAMP: { const x = S[a], lo = S[b], hi = S[c], m = x < lo ? lo : x; S[dst] = hi < m ? hi : m; break }
      case OP_MIX: S[dst] = S[a] + (S[b] - S[a]) * S[c]; break
      case OP_SMOOTH: { let t = (S[c] - S[a]) / (S[b] - S[a]); t = t < 0 ? 0 : t > 1 ? 1 : t; S[dst] = t * t * (3 - 2 * t); break }
      case OP_SDCIRCLE: { const x = S[a], y = S[b]; S[dst] = Math.sqrt(x * x + y * y) - S[c]; break }
      case OP_SDBOX: { const dx = Math.abs(S[a]) - S[c], dy = Math.abs(S[b]) - S[d], px = dx > 0 ? dx : 0, py = dy > 0 ? dy : 0; S[dst] = Math.sqrt(px * px + py * py) + Math.min(dx > dy ? dx : dy, 0); break }
      case OP_SDRING: { const x = S[a], y = S[b]; S[dst] = Math.abs(Math.sqrt(x * x + y * y) - S[c]) - S[d]; break }
      case OP_CALL_DYN: {
        const dc = dynCalls[a], fn = M[dc.fn]!, rs = dc.args
        S[dst] = rs.length === 1 ? fn(S[rs[0]]) : rs.length === 2 ? fn(S[rs[0]], S[rs[1]]) : rs.length === 3 ? fn(S[rs[0]], S[rs[1]], S[rs[2]]) : fn(S[rs[0]], S[rs[1]], S[rs[2]], S[rs[3]])
        break
      }
      case OP_LOOP_INIT: S[dst] = a; break
      case OP_LOOP_END: { const next = S[dst] + 1; if (next < a) { S[dst] = next; ip = b - 6 } break }
    }
  }
}

/** Execute `vecOps` across `len` columns; scalar registers inside loops run 1 op/iter, vector registers run `len` ops. */
export function runVecOps(prog: VecProgram, S: Float64Array, V: Float64Array, len: number): void {
  const ops = prog.vecOps, vSlot = prog.vSlot, dynCalls = prog.dynFns as unknown as DynCall[], M = irMath
  for (let ip = 0, end = ops.length; ip < end; ip += 6) {
    const op = ops[ip], dst = ops[ip + 1], a = ops[ip + 2], b = ops[ip + 3], c = ops[ip + 4], d = ops[ip + 5]
    if (op === OP_LOOP_INIT) { S[dst] = a; continue }
    if (op === OP_LOOP_END) { const next = S[dst] + 1; if (next < a) { S[dst] = next; ip = b - 6 } continue }
    const sd = vSlot[dst]
    if (sd < 0) {
      // Scalar instruction inside a vector loop (e.g. `w`, `py`, `cy`, `size`, `k`, `r` in STARFIELD): 1 op per row!
      switch (op) {
        case OP_COPY: S[dst] = S[a]; break
        case OP_NEG: S[dst] = -S[a]; break
        case OP_ADD: S[dst] = S[a] + S[b]; break
        case OP_SUB: S[dst] = S[a] - S[b]; break
        case OP_MUL: S[dst] = S[a] * S[b]; break
        case OP_DIV: S[dst] = S[a] / S[b]; break
        case OP_MOD: { const va = S[a], vb = S[b]; S[dst] = va - vb * Math.floor(va / vb); break }
        case OP_POW: S[dst] = Math.pow(Math.abs(S[a]), S[b]); break
        case OP_SPOW: { const x = S[a]; let r = b ? x : 1; for (let j = 1; j < b; j++) r *= x; S[dst] = r; break }
        case OP_LT: S[dst] = S[a] < S[b] ? 1 : 0; break
        case OP_LE: S[dst] = S[a] <= S[b] ? 1 : 0; break
        case OP_GT: S[dst] = S[a] > S[b] ? 1 : 0; break
        case OP_GE: S[dst] = S[a] >= S[b] ? 1 : 0; break
        case OP_EQ: S[dst] = S[a] === S[b] ? 1 : 0; break
        case OP_NE: S[dst] = S[a] !== S[b] ? 1 : 0; break
        case OP_COND: S[dst] = S[a] !== 0 ? S[b] : S[c]; break
        case OP_SIN: S[dst] = Math.sin(S[a]); break
        case OP_COS: S[dst] = Math.cos(S[a]); break
        case OP_ABS: S[dst] = Math.abs(S[a]); break
        case OP_FLOOR: S[dst] = Math.floor(S[a]); break
        case OP_FRACT: { const x = S[a]; S[dst] = x - Math.floor(x); break }
        case OP_SQRT: S[dst] = Math.sqrt(S[a]); break
        case OP_EXP: S[dst] = Math.exp(S[a]); break
        case OP_SIGN: S[dst] = Math.sign(S[a]); break
        case OP_MIN: { const va = S[a], vb = S[b]; S[dst] = vb < va ? vb : va; break }
        case OP_MAX: { const va = S[a], vb = S[b]; S[dst] = va < vb ? vb : va; break }
        case OP_STEP: S[dst] = S[b] < S[a] ? 0 : 1; break
        case OP_ATAN: S[dst] = Math.atan2(S[a], S[b]); break
        case OP_LEN: { const x = S[a], y = S[b]; S[dst] = Math.sqrt(x * x + y * y); break }
        case OP_HASH: S[dst] = hashScalar(S[a], S[b]); break
        case OP_CLAMP: { const x = S[a], lo = S[b], hi = S[c], m = x < lo ? lo : x; S[dst] = hi < m ? hi : m; break }
        case OP_MIX: S[dst] = S[a] + (S[b] - S[a]) * S[c]; break
        case OP_SMOOTH: { let t = (S[c] - S[a]) / (S[b] - S[a]); t = t < 0 ? 0 : t > 1 ? 1 : t; S[dst] = t * t * (3 - 2 * t); break }
        case OP_SDCIRCLE: { const x = S[a], y = S[b]; S[dst] = Math.sqrt(x * x + y * y) - S[c]; break }
        case OP_SDBOX: { const dx = Math.abs(S[a]) - S[c], dy = Math.abs(S[b]) - S[d], px = dx > 0 ? dx : 0, py = dy > 0 ? dy : 0; S[dst] = Math.sqrt(px * px + py * py) + Math.min(dx > dy ? dx : dy, 0); break }
        case OP_SDRING: { const x = S[a], y = S[b]; S[dst] = Math.abs(Math.sqrt(x * x + y * y) - S[c]) - S[d]; break }
        case OP_CALL_DYN: {
          const dc = dynCalls[a], fn = M[dc.fn]!, rs = dc.args
          S[dst] = rs.length === 1 ? fn(S[rs[0]]) : rs.length === 2 ? fn(S[rs[0]], S[rs[1]]) : rs.length === 3 ? fn(S[rs[0]], S[rs[1]], S[rs[2]]) : fn(S[rs[0]], S[rs[1]], S[rs[2]], S[rs[3]])
          break
        }
      }
      continue
    }
    const od = sd * len
    switch (op) {
      case OP_BCAST: V.fill(S[a], od, od + len); break
      case OP_COPY: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i]; break }
      case OP_NEG: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = -V[oa + i]; break }
      case OP_ADD: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] + V[ob + i] }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] + k }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k + V[ob + i] }
        break
      }
      case OP_SUB: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] - V[ob + i] }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] - k }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k - V[ob + i] }
        break
      }
      case OP_MUL: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] * V[ob + i] }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] * k }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k * V[ob + i] }
        break
      }
      case OP_DIV: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] / V[ob + i] }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] / k }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k / V[ob + i] }
        break
      }
      case OP_MOD: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) { const va = V[oa + i], vb = V[ob + i]; V[od + i] = va - vb * Math.floor(va / vb) } }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) { const va = V[oa + i]; V[od + i] = va - k * Math.floor(va / k) } }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) { const vb = V[ob + i]; V[od + i] = k - vb * Math.floor(k / vb) } }
        break
      }
      case OP_POW: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = Math.pow(Math.abs(V[oa + i]), V[ob + i]) }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = Math.pow(Math.abs(V[oa + i]), k) }
        else { const ob = sb * len, k = Math.abs(S[a]); for (let i = 0; i < len; i++) V[od + i] = Math.pow(k, V[ob + i]) }
        break
      }
      case OP_SPOW: {
        const oa = vSlot[a] * len
        if (b === 2) { for (let i = 0; i < len; i++) { const x = V[oa + i]; V[od + i] = x * x } }
        else if (b === 3) { for (let i = 0; i < len; i++) { const x = V[oa + i]; V[od + i] = x * x * x } }
        else { for (let i = 0; i < len; i++) { const x = V[oa + i]; let r = b ? x : 1; for (let j = 1; j < b; j++) r *= x; V[od + i] = r } }
        break
      }
      case OP_LT: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] < V[ob + i] ? 1 : 0 }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] < k ? 1 : 0 }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k < V[ob + i] ? 1 : 0 }
        break
      }
      case OP_GT: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] > V[ob + i] ? 1 : 0 }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) V[od + i] = V[oa + i] > k ? 1 : 0 }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) V[od + i] = k > V[ob + i] ? 1 : 0 }
        break
      }
      case OP_LE: case OP_GE: case OP_EQ: case OP_NE: {
        const sa = vSlot[a], sb = vSlot[b], oa = sa * len, ob = sb * len, ka = S[a], kb = S[b]
        for (let i = 0; i < len; i++) {
          const va = sa >= 0 ? V[oa + i] : ka, vb = sb >= 0 ? V[ob + i] : kb
          V[od + i] = (op === OP_LE ? va <= vb : op === OP_GE ? va >= vb : op === OP_EQ ? va === vb : va !== vb) ? 1 : 0
        }
        break
      }
      case OP_COND: {
        const sc = vSlot[a], sa = vSlot[b], sb = vSlot[c]
        const oc = sc * len, oa = sa * len, ob = sb * len, kc = S[a], ka = S[b], kb = S[c]
        if (sc < 0) {
          if (kc !== 0) { if (sa >= 0) for (let i = 0; i < len; i++) V[od + i] = V[oa + i]; else V.fill(ka, od, od + len) }
          else { if (sb >= 0) for (let i = 0; i < len; i++) V[od + i] = V[ob + i]; else V.fill(kb, od, od + len) }
        } else {
          for (let i = 0; i < len; i++) V[od + i] = V[oc + i] !== 0 ? (sa >= 0 ? V[oa + i] : ka) : (sb >= 0 ? V[ob + i] : kb)
        }
        break
      }
      case OP_SIN: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.sin(V[oa + i]); break }
      case OP_COS: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.cos(V[oa + i]); break }
      case OP_ABS: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.abs(V[oa + i]); break }
      case OP_FLOOR: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.floor(V[oa + i]); break }
      case OP_FRACT: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) { const x = V[oa + i]; V[od + i] = x - Math.floor(x) } break }
      case OP_SQRT: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.sqrt(V[oa + i]); break }
      case OP_EXP: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.exp(V[oa + i]); break }
      case OP_SIGN: { const oa = vSlot[a] * len; for (let i = 0; i < len; i++) V[od + i] = Math.sign(V[oa + i]); break }
      case OP_MIN: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) { const va = V[oa + i], vb = V[ob + i]; V[od + i] = vb < va ? vb : va } }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) { const va = V[oa + i]; V[od + i] = k < va ? k : va } }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) { const vb = V[ob + i]; V[od + i] = vb < k ? vb : k } }
        break
      }
      case OP_MAX: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) { const va = V[oa + i], vb = V[ob + i]; V[od + i] = va < vb ? vb : va } }
        else if (sa >= 0) { const oa = sa * len, k = S[b]; for (let i = 0; i < len; i++) { const va = V[oa + i]; V[od + i] = va < k ? k : va } }
        else { const ob = sb * len, k = S[a]; for (let i = 0; i < len; i++) { const vb = V[ob + i]; V[od + i] = k < vb ? vb : k } }
        break
      }
      case OP_STEP: {
        const sa = vSlot[a], sb = vSlot[b], oa = sa * len, ob = sb * len, ka = S[a], kb = S[b]
        for (let i = 0; i < len; i++) V[od + i] = (sb >= 0 ? V[ob + i] : kb) < (sa >= 0 ? V[oa + i] : ka) ? 0 : 1
        break
      }
      case OP_ATAN: {
        const sa = vSlot[a], sb = vSlot[b], oa = sa * len, ob = sb * len, ka = S[a], kb = S[b]
        for (let i = 0; i < len; i++) V[od + i] = Math.atan2(sa >= 0 ? V[oa + i] : ka, sb >= 0 ? V[ob + i] : kb)
        break
      }
      case OP_LEN: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb >= 0) { const oa = sa * len, ob = sb * len; for (let i = 0; i < len; i++) { const x = V[oa + i], y = V[ob + i]; V[od + i] = Math.sqrt(x * x + y * y) } }
        else if (sa >= 0) { const oa = sa * len, y2 = S[b] * S[b]; for (let i = 0; i < len; i++) { const x = V[oa + i]; V[od + i] = Math.sqrt(x * x + y2) } }
        else { const ob = sb * len, x2 = S[a] * S[a]; for (let i = 0; i < len; i++) { const y = V[ob + i]; V[od + i] = Math.sqrt(x2 + y * y) } }
        break
      }
      case OP_HASH: {
        const sa = vSlot[a], sb = vSlot[b]
        if (sa >= 0 && sb < 0) {
          // row-invariant second argument + run-length dedup across constant integer runs (e.g. floor(px) in STARFIELD)
          const oa = sa * len, fb = fix(S[b])
          let px = NaN, ph = 0
          for (let i = 0; i < len; i++) {
            const x = V[oa + i]
            if (x === px) { V[od + i] = ph; continue }
            px = x
            const fa = Number.isFinite(x) ? Math.round(x * 256) | 0 : 0
            let h = (fa + 0x9e3779b9) | 0
            h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h = (h ^ (h >>> 16)) >>> 0
            h = ((h ^ fb) + 0x7f4a7c15) | 0
            h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h = (h ^ (h >>> 16)) >>> 0
            h = (h + 0x165667b1) | 0
            h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h = (h ^ (h >>> 16)) >>> 0
            V[od + i] = ph = (h >>> 8) * INV24
          }
        } else if (sa < 0 && sb >= 0) {
          // row-invariant first argument + run-length dedup
          const ob = sb * len, h0 = fmix((fix(S[a]) + 0x9e3779b9) | 0)
          let py = NaN, ph = 0
          for (let i = 0; i < len; i++) {
            const y = V[ob + i]
            if (y === py) { V[od + i] = ph; continue }
            py = y
            const fb = Number.isFinite(y) ? Math.round(y * 256) | 0 : 0
            let h = ((h0 ^ fb) + 0x7f4a7c15) | 0
            h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h = (h ^ (h >>> 16)) >>> 0
            h = (h + 0x165667b1) | 0
            h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h = (h ^ (h >>> 16)) >>> 0
            V[od + i] = ph = (h >>> 8) * INV24
          }
        } else {
          const oa = sa * len, ob = sb * len
          let px = NaN, py = NaN, ph = 0
          for (let i = 0; i < len; i++) {
            const x = V[oa + i], y = V[ob + i]
            if (x === px && y === py) { V[od + i] = ph; continue }
            px = x; py = y
            V[od + i] = ph = hashScalar(x, y)
          }
        }
        break
      }
      case OP_CLAMP: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c]
        if (sa >= 0 && sb < 0 && sc < 0) {
          const oa = sa * len, lo = S[b], hi = S[c]
          for (let i = 0; i < len; i++) { const x = V[oa + i], m = x < lo ? lo : x; V[od + i] = hi < m ? hi : m }
        } else {
          const oa = sa * len, ob = sb * len, oc = sc * len, ka = S[a], kb = S[b], kc = S[c]
          for (let i = 0; i < len; i++) { const x = sa >= 0 ? V[oa + i] : ka, lo = sb >= 0 ? V[ob + i] : kb, hi = sc >= 0 ? V[oc + i] : kc, m = x < lo ? lo : x; V[od + i] = hi < m ? hi : m }
        }
        break
      }
      case OP_MIX: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c], oa = sa * len, ob = sb * len, oc = sc * len, ka = S[a], kb = S[b], kc = S[c]
        for (let i = 0; i < len; i++) { const va = sa >= 0 ? V[oa + i] : ka; V[od + i] = va + ((sb >= 0 ? V[ob + i] : kb) - va) * (sc >= 0 ? V[oc + i] : kc) }
        break
      }
      case OP_SMOOTH: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c]
        if (sa < 0 && sb < 0 && sc >= 0) {
          const ea = S[a], span = S[b] - ea, oc = sc * len
          for (let i = 0; i < len; i++) { let t = (V[oc + i] - ea) / span; t = t < 0 ? 0 : t > 1 ? 1 : t; V[od + i] = t * t * (3 - 2 * t) }
        } else {
          const oa = sa * len, ob = sb * len, oc = sc * len, ka = S[a], kb = S[b], kc = S[c]
          for (let i = 0; i < len; i++) { const ea = sa >= 0 ? V[oa + i] : ka, eb = sb >= 0 ? V[ob + i] : kb; let t = ((sc >= 0 ? V[oc + i] : kc) - ea) / (eb - ea); t = t < 0 ? 0 : t > 1 ? 1 : t; V[od + i] = t * t * (3 - 2 * t) }
        }
        break
      }
      case OP_SDCIRCLE: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c], oa = sa * len, ob = sb * len, oc = sc * len, ka = S[a], kb = S[b], kc = S[c]
        for (let i = 0; i < len; i++) { const x = sa >= 0 ? V[oa + i] : ka, y = sb >= 0 ? V[ob + i] : kb; V[od + i] = Math.sqrt(x * x + y * y) - (sc >= 0 ? V[oc + i] : kc) }
        break
      }
      case OP_SDBOX: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c], sd2 = vSlot[d]
        const oa = sa * len, ob = sb * len, oc = sc * len, od2 = sd2 * len, ka = S[a], kb = S[b], kc = S[c], kd = S[d]
        for (let i = 0; i < len; i++) {
          const dx = Math.abs(sa >= 0 ? V[oa + i] : ka) - (sc >= 0 ? V[oc + i] : kc)
          const dy = Math.abs(sb >= 0 ? V[ob + i] : kb) - (sd2 >= 0 ? V[od2 + i] : kd)
          const px = dx > 0 ? dx : 0, py = dy > 0 ? dy : 0
          V[od + i] = Math.sqrt(px * px + py * py) + Math.min(dx > dy ? dx : dy, 0)
        }
        break
      }
      case OP_SDRING: {
        const sa = vSlot[a], sb = vSlot[b], sc = vSlot[c], sd2 = vSlot[d]
        const oa = sa * len, ob = sb * len, oc = sc * len, od2 = sd2 * len, ka = S[a], kb = S[b], kc = S[c], kd = S[d]
        for (let i = 0; i < len; i++) {
          const x = sa >= 0 ? V[oa + i] : ka, y = sb >= 0 ? V[ob + i] : kb
          V[od + i] = Math.abs(Math.sqrt(x * x + y * y) - (sc >= 0 ? V[oc + i] : kc)) - (sd2 >= 0 ? V[od2 + i] : kd)
        }
        break
      }
      case OP_CALL_DYN: {
        const dc = dynCalls[a], fn = M[dc.fn]!, rs = dc.args, n = rs.length
        const s0 = vSlot[rs[0]], s1 = n > 1 ? vSlot[rs[1]] : -1, s2 = n > 2 ? vSlot[rs[2]] : -1, s3 = n > 3 ? vSlot[rs[3]] : -1
        const o0 = s0 * len, o1 = s1 * len, o2 = s2 * len, o3 = s3 * len
        const k0 = S[rs[0]], k1 = n > 1 ? S[rs[1]] : 0, k2 = n > 2 ? S[rs[2]] : 0, k3 = n > 3 ? S[rs[3]] : 0
        if (n === 1) for (let i = 0; i < len; i++) V[od + i] = fn(s0 >= 0 ? V[o0 + i] : k0)
        else if (n === 2) for (let i = 0; i < len; i++) V[od + i] = fn(s0 >= 0 ? V[o0 + i] : k0, s1 >= 0 ? V[o1 + i] : k1)
        else if (n === 3) for (let i = 0; i < len; i++) V[od + i] = fn(s0 >= 0 ? V[o0 + i] : k0, s1 >= 0 ? V[o1 + i] : k1, s2 >= 0 ? V[o2 + i] : k2)
        else for (let i = 0; i < len; i++) V[od + i] = fn(s0 >= 0 ? V[o0 + i] : k0, s1 >= 0 ? V[o1 + i] : k1, s2 >= 0 ? V[o2 + i] : k2, s3 >= 0 ? V[o3 + i] : k3)
        break
      }
    }
  }
}

/** Build a row-vectorized + scalar evaluator for one frame's scalar state `S`. */
export function makeVecRunner(prog: VecProgram, S: Float64Array) {
  const dynCalls = prog.dynFns as unknown as DynCall[], raw = prog.raw
  const hasFrame = prog.frameOps.length > 0, hasRow = prog.rowOps.length > 0, hasVec = prog.vecOps.length > 0
  const resR = prog.result, resSlot = prog.vSlot[resR], uSlot = prog.vSlot[0]
  let frameDone = !hasFrame, lastV = NaN
  const singleV = prog.vecSlots > 0 ? new Float64Array(prog.vecSlots) : null

  const evalRow = (us: Float64Array, c0: number, c1: number, v: number, out: Float64Array): void => {
    if (!frameDone) { runScalarOps(prog.frameOps, S, dynCalls); frameDone = true }
    if (hasRow && v !== lastV) { S[1] = v; runScalarOps(prog.rowOps, S, dynCalls); lastV = v }
    else S[1] = v
    const len = c1 - c0 + 1
    if (!prog.resultVec) {
      const val = S[resR], y = raw ? val : (val > 0 ? (val < 1 ? val : 1) : 0)
      out.fill(y, 0, len)
      return
    }
    const V = acquireVec(prog.vecSlots * len)
    try {
      if (uSlot >= 0) { const ou = uSlot * len; for (let i = 0; i < len; i++) V[ou + i] = us[c0 + i] }
      if (hasVec) runVecOps(prog, S, V, len)
      const or = resSlot * len
      if (raw) { for (let i = 0; i < len; i++) out[i] = V[or + i] }
      else { for (let i = 0; i < len; i++) { const x = V[or + i]; out[i] = x > 0 ? (x < 1 ? x : 1) : 0 } }
    } finally { releaseVec() }
  }

  const evalOne = (u: number, v: number): number => {
    if (!frameDone) { runScalarOps(prog.frameOps, S, dynCalls); frameDone = true }
    if (hasRow && v !== lastV) { S[1] = v; runScalarOps(prog.rowOps, S, dynCalls); lastV = v }
    else S[1] = v
    if (!prog.resultVec) { const val = S[resR]; return raw ? val : (val > 0 ? (val < 1 ? val : 1) : 0) }
    const V = singleV!
    if (uSlot >= 0) V[uSlot] = u
    if (hasVec) runVecOps(prog, S, V, 1)
    const x = V[resSlot]
    return raw ? x : (x > 0 ? (x < 1 ? x : 1) : 0)
  }

  return { evalOne, evalRow }
}
