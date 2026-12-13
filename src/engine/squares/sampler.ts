/**
 * The sampler's join pass (`samplerExt.join`, docs/living-matter/Q-squares.md §1.3, §2.3): keys, then masks, for
 * one composite. Two neighbouring cells merge only when both winning layers have `join`, they share the resolved
 * group, tone index and quantized step, each is at least `at`, and neither is hidden by a lattice or site dot. The
 * accent (`active`, `activeDim`) joins only with `join.accent`; unquantized (photo) styles never join (one warning).
 * Merged cells therefore share colour and opacity, so they land in one Canvas `Path2D`: no conflation seam.
 * Bars and line screens (`sizeAxis` 'x' / 'y', squares Q2) are solid and keep their run side full, so their cells join
 * across levels, and only along that side: a line is one stroke whose weight steps with the value.
 */
import { TONE, toneIndex } from '../buffer/dotBuffer'
import { cornerFraction, squircleExponent } from '../renderer/shapePath'
import type { JoinArgs, JoinFrame } from '../sampler/ext'
import type { DotStyle, JoinSpec, JointGeom } from '../types'
import { joinMasks, NO_JOIN } from './mask'
import { formCode as formOf } from './form'

const DEFAULT: JoinSpec = {}
/** Convex corner of a joined blob when `join.outer` is unset: the style's own corner (0 for 'square', 1 for circles). */
export function defaultOuter(style: DotStyle): number {
  return style.shape === 'square' ? 0 : style.shape === 'squircle' ? cornerFraction(squircleExponent(style.cornerRoundness ?? 0)) : 1
}
/** Slot of `g` in the frame's joint table (an equal one is shared), or -1 when the table (15 slots) is full. */
function slotOf(joints: JointGeom[], g: JointGeom): number {
  for (let i = 0; i < joints.length; i++) {
    const o = joints[i]
    if (o.hx === g.hx && o.hy === g.hy && o.ro === g.ro && o.ri === g.ri && o.seam === g.seam && o.ox === g.ox && o.oy === g.oy) return i
  }
  if (joints.length >= 15) return -1
  return joints.push(g) - 1
}

let key = new Uint16Array(0), mask = new Uint16Array(0), join = new Uint16Array(0), tone = new Uint8Array(0), slot = new Uint8Array(0), forms = new Uint8Array(0)
/** Per quadrant code: what a bar / line cell keeps when it may join only along x (`ALONG[1]`) or only along y (`ALONG[2]`). */
const ALONG = [[0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 0, 1, 1, 0, 0, 0], [0, 0, 2, 2, 2, 0, 0, 0]]
const along = (m: number, a: number) => { const t = ALONG[a]; return t[m & 7] | t[(m >> 3) & 7] << 3 | t[(m >> 6) & 7] << 6 | t[(m >> 9) & 7] << 9 }
let warned = false
/**
 * One composite's pass over its join and form (`shapeOf`, `rotation`, `motif`) layers: per window cell the packed join
 * value (mask | slot << 12, or NO_JOIN), the tone index, and the form code (src/engine/squares/form.ts; 15 = plain).
 */
export function joinPass(a: JoinArgs): JoinFrame {
  const { layers, best, owner, win, us, vs, covered, style } = a, steps = style.quantizeSteps ?? 0, joins = steps >= 2
  if (!joins && !warned && layers.some(l => l.join)) { warned = true; console.warn('squares: `join` needs a quantized style (quantizeSteps ≥ 2); drawing plain dots') }
  const [c0, r0, c1, r1] = win, width = c1 - c0 + 1, height = r1 - r0 + 1, n = Math.max(0, width * height)
  // scratch reused across calls; the frame keeps only `join` / `tone` / `form` until the composite is emitted
  if (key.length < n) { key = new Uint16Array(n); mask = new Uint16Array(n); join = new Uint16Array(n); tone = new Uint8Array(n); slot = new Uint8Array(n); forms = new Uint8Array(n) }
  const specs = layers.map(l => (!joins ? undefined : l.join === true ? DEFAULT : l.join)), F = forms, hy = a.hy ?? a.h, hm = Math.min(a.h, hy)
  const slots = specs.map(J => (J ? slotOf(a.joints, { hx: a.h, hy, ro: J.outer ?? defaultOuter(style), ri: (J.inner ?? 0) * hm, seam: (J.seam ?? 0) * 2 * hm, ox: a.ox, oy: a.oy }) : -1))
  // bars / lines: 1 = joins along x only ('y' ramps the height), 2 = along y only; their key ignores the level
  const axes = layers.map(l => (l.sizeAxis === 'y' ? 1 : l.sizeAxis === 'x' ? 2 : 0))
  // imported bindings read once (module-interop getters are not free per cell)
  const K = key, T = tone, S = slot, q = Math.max(1, steps - 1), ti = toneIndex, ACTIVE = TONE.active, DIM = TONE.activeDim
  // most cells of a window hold 0 (no layer lit them): their tone is one constant
  const EMPTY = ti(undefined, 0)
  // per layer, resolved once: the spec's fields, and whether tone, form and group vary per cell
  const n0 = layers.length, at = new Float64Array(n0), accent = new Uint8Array(n0), groupFn: (((u: number, v: number) => number) | null)[] = [], group0 = new Int32Array(n0)
  const gCols = us.length, gRows = vs.length
  const tKind = new Int8Array(n0), hasForm = new Uint8Array(n0)
  const cellTones: (ArrayLike<number> | undefined)[] = new Array(n0)
  const cellGroups: (ArrayLike<number> | undefined)[] = new Array(n0)
  const cellForms: (ArrayLike<number> | undefined)[] = new Array(n0)
  let singleSlot = -2, anyAxis = 0
  for (let l = 0; l < n0; l++) {
    const L = layers[l], cells = L.field.cells, match = !!(cells && cells.cols === gCols && cells.rows === gRows)
    if (match && cells!.forms) { hasForm[l] = 2; cellForms[l] = cells!.forms }
    else hasForm[l] = L.shapeOf || L.rotation || L.motif ? 1 : 0
    if (match && cells!.tones) { tKind[l] = -3; cellTones[l] = cells!.tones }
    else if (L.toneOf) tKind[l] = -2
    else if (!L.tone || L.tone === 'auto') tKind[l] = -1
    else tKind[l] = ti(L.tone, 0)
    if (axes[l]) anyAxis = 1
    const J = specs[l]
    if (!J) continue
    const sl = slots[l]
    if (sl >= 0) singleSlot = singleSlot === -2 || singleSlot === sl ? sl : -1
    at[l] = J.at ?? 0; accent[l] = J.accent ? 1 : 0
    if (match && cells!.groups) { cellGroups[l] = cells!.groups; groupFn[l] = null }
    else { groupFn[l] = typeof J.group === 'function' ? J.group : null; group0[l] = typeof J.group === 'number' ? J.group & 255 : 0 }
  }
  const hasCov = covered !== null
  // a run of equal cells (same owner and value) shares tone and step: only per-cell callbacks are re-read
  let lastO = -1, lastV = -1, lastT = 0, lastStep = 0
  let jr0 = height, jr1 = -1, jc0 = width, jc1 = -1
  for (let r = r0; r <= r1; r++) {
    const covRow = r * gCols, vr = vs[r], ry = r - r0
    for (let c = c0, i = ry * width; c <= c1; c++, i++) {
      const v = best[i], o = owner[i]
      K[i] = 0; F[i] = 15
      if (!o || (hasCov && covered![covRow + c])) { T[i] = v === 0 ? EMPTY : ti(undefined, v); continue }
      const l = o - 1, L = layers[l], tk = tKind[l], hf = hasForm[l]
      if (hf === 2) F[i] = cellForms[l]![covRow + c]
      else if (hf === 1) F[i] = formOf(L, v, us[c], vr)
      let t: number, step: number
      if (tk === -3) {
        const ct = cellTones[l]![covRow + c]
        t = ct >= 0 ? ct : (v <= 0.34 ? 0 : v <= 0.67 ? 1 : 2)
        step = o === lastO && v === lastV ? lastStep : Math.round(Math.min(1, v) * q)
        lastO = o; lastV = v; lastT = t; lastStep = step
      } else if (o === lastO && v === lastV && tk !== -2) {
        t = lastT; step = lastStep
      } else {
        t = tk >= 0 ? tk : tk === -1 ? (v <= 0.34 ? 0 : v <= 0.67 ? 1 : 2) : ti(L.toneOf!(v, us[c], vr), v)
        step = Math.round(Math.min(1, v) * q)
        lastO = o; lastV = v; lastT = t; lastStep = step
      }
      T[i] = t
      // rotated and motif dots never join (form bits 4–7)
      if (slots[l] < 0 || step <= 0 || step / q < at[l] || ((t === ACTIVE || t === DIM) && !accent[l]) || F[i] > 15) continue
      const cg = cellGroups[l], fn = groupFn[l]
      const g = cg ? cg[covRow + c] & 255 : fn ? fn(us[c], vr) & 255 : group0[l], ax = axes[l]
      K[i] = ((g << 7) | (t << 4) | (ax ? 0 : step & 15)) + 1
      if (singleSlot < 0 || anyAxis) S[i] = slots[l] | ax << 4
      const cx = c - c0
      if (ry < jr0) jr0 = ry; if (ry > jr1) jr1 = ry
      if (cx < jc0) jc0 = cx; if (cx > jc1) jc1 = cx
    }
  }
  const out = join
  if (jr1 < jr0) {
    out.fill(NO_JOIN, 0, n)
    return { join: out, tone: T, form: F }
  }
  const jw = jc1 - jc0 + 1, jh = jr1 - jr0 + 1
  if (jw * jh * 2 < n) {
    // sparse join region (e.g. sq-ascii's 5×7 cursor out of 144×144): run joinMasks only on the joinable sub-box
    out.fill(NO_JOIN, 0, n)
    const subK = subKey.length >= jw * jh ? subKey : (subKey = new Uint16Array(jw * jh))
    for (let y = 0; y < jh; y++) subK.set(K.subarray((jr0 + y) * width + jc0, (jr0 + y) * width + jc0 + jw), y * jw)
    const M = joinMasks(subK, jw, jh, mask)
    if (singleSlot >= 0 && !anyAxis) {
      const sh = singleSlot << 12
      for (let y = 0; y < jh; y++) {
        const dstRow = (jr0 + y) * width + jc0, srcRow = y * jw
        for (let x = 0; x < jw; x++) { const i = dstRow + x; if (K[i]) out[i] = M[srcRow + x] | sh }
      }
    } else {
      for (let y = 0; y < jh; y++) {
        const dstRow = (jr0 + y) * width + jc0, srcRow = y * jw
        for (let x = 0; x < jw; x++) {
          const i = dstRow + x, si = srcRow + x
          if (K[i]) out[i] = (S[i] >> 4 ? along(M[si], S[i] >> 4) : M[si]) | ((S[i] & 15) << 12)
        }
      }
    }
    return { join: out, tone: T, form: F }
  }
  const M = joinMasks(K.subarray(0, n), width, height, mask)
  if (singleSlot >= 0 && !anyAxis) {
    const sh = singleSlot << 12
    for (let i = 0; i < n; i++) out[i] = K[i] ? M[i] | sh : NO_JOIN
  } else {
    for (let i = 0; i < n; i++) out[i] = K[i] ? (S[i] >> 4 ? along(M[i], S[i] >> 4) : M[i]) | ((S[i] & 15) << 12) : NO_JOIN
  }
  return { join: out, tone: T, form: F }
}
let subKey = new Uint16Array(0)
