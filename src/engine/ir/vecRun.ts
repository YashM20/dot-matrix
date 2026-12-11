/**
 * The row runner for a `compileVec` program (`vec.ts`): frame ops once a frame, row ops once a row, vector ops across
 * a whole row of columns in plain `Float64Array` loops. `makeVecRunner` gives the field its `evalRow` and `evalOne`.
 */
import { irMath } from './runtime'
import {
  OP_ABS, OP_ADD, OP_ATAN, OP_BCAST, OP_CALL_DYN, OP_CLAMP, OP_COND, OP_COPY, OP_COS, OP_DIV, OP_EQ, OP_EXP, OP_FLOOR, OP_FRACT,
  OP_GE, OP_GT, OP_HASH, OP_LE, OP_LEN, OP_LOOP_END, OP_LOOP_INIT, OP_LT, OP_MAX, OP_MIN, OP_MIX, OP_MOD, OP_MUL, OP_NE, OP_NEG,
  OP_POW, OP_SDBOX, OP_SDCIRCLE, OP_SDRING, OP_SIGN, OP_SIN, OP_SMOOTH, OP_SPOW, OP_SQRT, OP_STEP, OP_SUB,
  INV24, fix, fmix, hashScalar, runScalarOps, scalarOp, type DynCall, type VecProgram,
} from './vec'

/** Shared vector register scratch (grown as needed, never reallocated per frame; re-entrancy depth-guarded). */
let vPool: Float64Array | undefined, vDepth = 0
function acquireVec(need: number): Float64Array {
  vDepth++
  if (vDepth !== 1) return new Float64Array(need)
  if (!vPool || vPool.length < need) vPool = new Float64Array(Math.max(need, (vPool?.length ?? 0) * 2, 4096))
  return vPool
}
function releaseVec() { vDepth-- }

/** Execute `vecOps` across `len` columns; scalar registers inside loops run 1 op/iter, vector registers run `len` ops. */
export function runVecOps(prog: VecProgram, S: Float64Array, V: Float64Array, len: number): void {
  const ops = prog.vecOps, vSlot = prog.vSlot, dynCalls = prog.dynFns as unknown as DynCall[], M = irMath
  for (let ip = 0, end = ops.length; ip < end; ip += 6) {
    const op = ops[ip], dst = ops[ip + 1], a = ops[ip + 2], b = ops[ip + 3], c = ops[ip + 4], d = ops[ip + 5]
    if (op === OP_LOOP_INIT) { S[dst] = a; continue }
    if (op === OP_LOOP_END) { const next = S[dst] + 1; if (next < a) { S[dst] = next; ip = b - 6 } continue }
    const sd = vSlot[dst]
    // a scalar op inside a vector loop (a per-row value such as STARFIELD's `w`, `py`, `size`): once per call, not per column
    if (sd < 0) { scalarOp(op, dst, a, b, c, d, S, dynCalls); continue }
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
      default: throw new Error(`IR: unknown vector op ${op}`)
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
