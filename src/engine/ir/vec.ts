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
 * Matches `irMath` / `reference.ts` bit-for-bit in IEEE-754 float64. The row runner is `vecRun.ts`.
 */
import type { BinOp, FnName, Node } from './ast'
import { irMath, smallPow } from './runtime'

// Register stages (ordered by variability)
export const S_CONST = 0, S_FRAME = 1, S_ROW = 2, S_VEC = 3

// Opcodes (packed 6 ints per instruction: [op, dst, a, b, c, d])
export const OP_COPY = 0, OP_BCAST = 1, OP_NEG = 2
export const OP_ADD = 3, OP_SUB = 4, OP_MUL = 5, OP_DIV = 6, OP_MOD = 7, OP_POW = 8, OP_SPOW = 9
export const OP_LT = 10, OP_LE = 11, OP_GT = 12, OP_GE = 13, OP_EQ = 14, OP_NE = 15
export const OP_COND = 16
export const OP_SIN = 17, OP_COS = 18, OP_ABS = 19, OP_FLOOR = 20, OP_FRACT = 21, OP_SQRT = 22, OP_EXP = 23, OP_SIGN = 24
export const OP_MIN = 25, OP_MAX = 26, OP_STEP = 27, OP_ATAN = 28, OP_LEN = 29, OP_HASH = 30
export const OP_CLAMP = 31, OP_MIX = 32, OP_SMOOTH = 33, OP_SDCIRCLE = 34, OP_SDBOX = 35, OP_SDRING = 36
export const OP_CALL_DYN = 37
export const OP_LOOP_INIT = 38, OP_LOOP_END = 39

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

// Inline murmur3 hash matching `src/engine/math.ts` `hash32(a, b, 0) >>> 8 / 16777216` bit-for-bit
export const INV24 = 1 / 16777216
export function fmix(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
export const fix = (x: number) => (Number.isFinite(x) ? Math.round(x * 256) | 0 : 0)
export const hashScalar = (a: number, b: number) => {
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

  // fold a constant op with the same arithmetic the runtime uses (`b` is the literal exponent for OP_SPOW)
  const K = new Float64Array(5)
  const evalConstOp = (op: number, a: number, b: number, c: number, d: number): number => {
    K[0] = a; K[1] = b; K[2] = c; K[3] = d
    scalarOp(op, 4, 0, op === OP_SPOW ? b : 1, 2, 3, K, [])
    return K[4]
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

export interface DynCall { fn: FnName; args: number[] }

/** One scalar op into `S` (registers `a`..`d`; `b` is the literal exponent for OP_SPOW). Loop ops are the caller's. */
export function scalarOp(op: number, dst: number, a: number, b: number, c: number, d: number, S: Float64Array, dynCalls: DynCall[]): void {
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
      const dc = dynCalls[a], fn = irMath[dc.fn]!, rs = dc.args
      S[dst] = rs.length === 1 ? fn(S[rs[0]]) : rs.length === 2 ? fn(S[rs[0]], S[rs[1]]) : rs.length === 3 ? fn(S[rs[0]], S[rs[1]], S[rs[2]]) : fn(S[rs[0]], S[rs[1]], S[rs[2]], S[rs[3]])
      break
    }
    default: throw new Error(`IR: unknown scalar op ${op}`)
  }
}

/** Execute a scalar-only instruction stream (`frameOps` or `rowOps`) into `S`. */
export function runScalarOps(ops: Int32Array, S: Float64Array, dynCalls: DynCall[]): void {
  for (let ip = 0, end = ops.length; ip < end; ip += 6) {
    const op = ops[ip], dst = ops[ip + 1], a = ops[ip + 2]
    if (op === OP_LOOP_INIT) S[dst] = a
    else if (op === OP_LOOP_END) { const next = S[dst] + 1; if (next < a) { S[dst] = next; ip = ops[ip + 3] - 6 } }
    else scalarOp(op, dst, a, ops[ip + 3], ops[ip + 4], ops[ip + 5], S, dynCalls)
  }
}
