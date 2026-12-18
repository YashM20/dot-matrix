/**
 * A frame of the suminagashi scene (src/engine/life/marble.ts): the live operations (koi tine segments, the visitor's
 * strokes and drops, newest first) walked over the basin cells, the rest looked up in the bake, then the koi on top.
 */
import { TAU } from '../noise/dmath'
import { bodyRaster, createBodyRaster, PART_BODY, profileAt } from './body'
import { clearTiles, matchTile, putBig, putGlyph, rampGlyph, RAMP3, SHAPE3, T_ACTIVE, T_FAINT, T_IDLE, T_MID, T_VALUE, type TileRaster } from './glyphTiles'
import type { Marble } from './marble'
import { D0, DROP_F, H0, M_DROPS, M_STROKE, S0, STROKE_F, STROKE_LIFE } from './marble-ink'
import { koiPathAt, SURGE_W, tauOf } from './marble-koi'
import { marbleBake } from './marble-ops'

/** Koi tine segments: Δ seconds apart over a TAU_TINE window. */
export const SEG_DT = .6, TAU_TINE = 9.6
const SEGS = Math.round(TAU_TINE / SEG_DT)
/** Ink dragged per cell of swim path (× the segment's age fade). */
export const KOI_DRAG = .3, FINGER_DRAG = .45

// ── per-frame scratch ───────────────────────────────────────────────────────────────────────────────
const MAX_OPS = 8 * (SEGS + 1) + M_STROKE + M_DROPS
const opAge = new Float64Array(MAX_OPS), opIdx = new Int32Array(MAX_OPS)
/** Live ops: [kind (1 seg, 0 drop), ax, ay, bx, by, α, λ | x, y, r, core, tone]. */
const LIVE_F = 8
const live = new Float64Array(MAX_OPS * LIVE_F)
let px = new Float32Array(0), py = new Float32Array(0), done = new Int8Array(0)
const pt = new Float64Array(3), pq = new Float64Array(3)
const body = createBodyRaster()
const sub16 = new Float32Array(16)
const KL = [-.45 / .99373035, -.55 / .99373035, .70 / .99373035] as const

/** Ages of the koi path samples behind the head, for the spine (δ seconds apart). */
const SPINE_DT = .04

function spineFromPath(m: Marble, k: number, t: number): void {
  const c = m.chains[k], st = m.spines[k], seg = c.seg
  koiPathAt(m, k, t, pt)
  st[c.X] = pt[0]; st[c.Y] = pt[1]
  let lx = pt[0], ly = pt[1], acc = 0, node = 1, back = 0
  while (node < c.n && back < 400) {
    back++
    koiPathAt(m, k, t - back * SPINE_DT, pq)
    const dx = pq[0] - lx, dy = pq[1] - ly, l = Math.sqrt(dx * dx + dy * dy)
    if (l < 1e-9) continue
    // place nodes every `seg` of arc length along the path
    let rem = l, fx = lx, fy = ly
    while (acc + rem >= seg && node < c.n) {
      const f = (seg - acc) / rem
      fx += (pq[0] - fx) * f; fy += (pq[1] - fy) * f
      st[c.X + node] = fx; st[c.Y + node] = fy; node++
      rem -= seg - acc; acc = 0
    }
    acc += rem; lx = pq[0]; ly = pq[1]
  }
  for (; node < c.n; node++) { st[c.X + node] = lx; st[c.Y + node] = ly }
}

/**
 * Draw the marble at t, with the visitor's state `s`, into `r` (the basin's tile grid): the ink as 3 × 3 cell glyphs
 * sampled straight from the marbling, the basin's rim faint, then the koi (style B: lattice-4 interiors, SHAPE3
 * edges, fins) in `value`/`idle`. The one accent is the newest drop's ring (`active`).
 */
export function drawMarble(m: Marble, s: Float32Array, t: number, r: TileRaster): void {
  const { card } = m.spec, W = card.cols, H = card.rows
  m.bake ??= marbleBake(m.ops, card, m.spec.sdf)
  const bake = m.bake, N = m.cells.length
  if (px.length < N) { px = new Float32Array(N); py = new Float32Array(N); done = new Int8Array(N) }
  px.set(m.cx); py.set(m.cy)
  done.fill(0, 0, N)
  clearTiles(r)
  // live ops: koi segments, stroke segments, visitor drops; newest first
  let n = 0
  const K = m.spec.koi.length
  for (let k = 0; k < K; k++) {
    const lam = .13 * m.spec.koi[k].length
    koiPathAt(m, k, t, pt)
    let ax = pt[0], ay = pt[1]
    for (let j = 1; j <= SEGS; j++) {
      koiPathAt(m, k, t - j * SEG_DT, pq)
      const age = (j - .5) * SEG_DT, fade = 1 - age / TAU_TINE, len = Math.sqrt((ax - pq[0]) * (ax - pq[0]) + (ay - pq[1]) * (ay - pq[1]))
      const o = n * LIVE_F
      live[o] = 1; live[o + 1] = pq[0]; live[o + 2] = pq[1]; live[o + 3] = ax; live[o + 4] = ay; live[o + 5] = KOI_DRAG * len * fade * fade; live[o + 6] = lam
      opAge[n] = age; opIdx[n] = n; n++
      ax = pq[0]; ay = pq[1]
    }
  }
  // the stroke: consecutive points of the ring buffer (oldest → newest) make segments
  const head = s[H0]
  let prev = -1
  for (let q = 0; q < M_STROKE; q++) {
    const qi = (head + q) % M_STROKE, o = S0 + qi * STROKE_F
    if (s[o + 3] <= 0) { prev = -1; continue }
    if (prev >= 0 && s[o + 3] > .01) {
      const p0 = S0 + prev * STROKE_F, w = s[o + 3] * (1 - s[o + 2] / STROKE_LIFE), dx = s[o] - s[p0], dy = s[o + 1] - s[p0 + 1], len = Math.sqrt(dx * dx + dy * dy)
      if (len < 12) {
        const l = n * LIVE_F
        live[l] = 1; live[l + 1] = s[p0]; live[l + 2] = s[p0 + 1]; live[l + 3] = s[o]; live[l + 4] = s[o + 1]; live[l + 5] = FINGER_DRAG * len * w; live[l + 6] = 5
        opAge[n] = s[o + 2]; opIdx[n] = n; n++
      }
    }
    prev = qi
  }
  let newest = -1, newestAge = Infinity
  for (let d = 0; d < M_DROPS; d++) {
    const o = D0 + d * DROP_F
    if (s[o + 4] <= 0 || s[o + 2] < .05) continue
    if (s[o + 5] < newestAge) { newestAge = s[o + 5]; newest = n }
    const l = n * LIVE_F
    live[l] = 0; live[l + 1] = s[o]; live[l + 2] = s[o + 1]; live[l + 3] = s[o + 2]; live[l + 4] = s[o + 3]; live[l + 5] = T_VALUE
    opAge[n] = s[o + 5]; opIdx[n] = n; n++
  }
  if (newest >= 0) live[newest * LIVE_F + 5] = T_ACTIVE
  // newest first (insertion sort: ≤ 140 ops, mostly in order already)
  for (let i = 1; i < n; i++) { const a = opAge[opIdx[i]], v = opIdx[i]; let j = i - 1; while (j >= 0 && opAge[opIdx[j]] > a) { opIdx[j + 1] = opIdx[j]; j-- } opIdx[j + 1] = v }
  const lut = m.lut
  for (let q = 0; q < n; q++) {
    const o = opIdx[q] * LIVE_F
    if (live[o] === 1) {
      const ax = live[o + 1], ay = live[o + 2], bx = live[o + 3], by = live[o + 4], a = live[o + 5], R = 3 * live[o + 6]
      if (a < 1e-3) continue
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
      if (l2 < 1e-9) continue
      const l = Math.sqrt(l2), mx = dx / l, my = dy / l, R2 = R * R, M = R + 2
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - M)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + M))
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - M)), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + M))
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = lut[y * W + x]
        if (c < 0 || done[c]) continue
        const qx = px[c] - ax, qy = py[c] - ay
        let u = (qx * dx + qy * dy) / l2
        if (u < 0) u = 0; else if (u > 1) u = 1
        const rx = qx - dx * u, ry = qy - dy * u, d2 = rx * rx + ry * ry
        if (d2 >= R2) continue
        const b = 1 - d2 / R2, w = a * b * b
        px[c] -= w * mx; py[c] -= w * my
      }
    } else {
      const cx = live[o + 1], cy = live[o + 2], ri = live[o + 3], rc = live[o + 4], tone = live[o + 5]
      const rc2 = rc * rc, rt2 = ri * ri + rc2
      for (let c = 0; c < N; c++) {
        if (done[c]) continue
        const dx = px[c] - cx, dy = py[c] - cy, q2 = dx * dx + dy * dy
        if (q2 < rt2) { done[c] = q2 < rc2 ? 2 : 1; if (done[c] === 1) { px[c] = tone; py[c] = 0 } continue }
        const f = Math.sqrt(1 - rt2 / q2)
        px[c] = cx + dx * f; py[c] = cy + dy * f
      }
    }
  }
  // write the cells
  const tone = r.tone, value = r.value
  for (let c = 0; c < N; c++) {
    let tn: number
    if (done[c] === 2) continue
    if (done[c] === 1) tn = px[c]
    else {
      const x = (px[c] + .5) | 0, y = (py[c] + .5) | 0
      if (px[c] < 0 || py[c] < 0 || x >= W || y >= H) continue
      tn = bake[y * W + x]
    }
    if (tn < 0) continue
    const i = m.cells[c]
    tone[i] = tn; value[i] = tn === T_MID ? .8 : 1
  }
  for (let i = 0; i < m.rim.length; i++) { tone[m.rim[i]] = T_FAINT; value[m.rim[i]] = .6 }
  // the koi, over the ink
  for (let k = 0; k < K; k++) drawKoi(m, k, t, r)
}

function drawKoi(m: Marble, k: number, t: number, r: TileRaster): void {
  spineFromPath(m, k, t)
  koiPathAt(m, k, t, pt)
  const b = m.bodies[k], path = m.paths[k], P = m.spec.period
  const phase = TAU * path.nb * tauOf(m, k, t) / P, beat = .55 + .5 * (pt[2] - 1 + SURGE_W) / (2 * SURGE_W)
  bodyRaster(b, m.chains[k], m.spines[k], phase, beat, body)
  if (!body.w) return
  const { cols, rows, pitch, ox, oy } = m.spec.tiles, hw = .13 * b.length
  const tx0 = Math.max(0, Math.floor((body.x0 - ox) / pitch)), tx1 = Math.min(cols - 1, Math.floor((body.x0 + body.w - 1 - ox) / pitch))
  const ty0 = Math.max(0, Math.floor((body.y0 - oy) / pitch)), ty1 = Math.min(rows - 1, Math.floor((body.y0 + body.h - 1 - oy) / pitch))
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    let cov = 0, sh = 0, nb = 0, nf = 0
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const bx = ox + tx * pitch + i - body.x0, by = oy + ty * pitch + j - body.y0
      let c = 0
      if (bx >= 0 && by >= 0 && bx < body.w && by < body.h) {
        const bi = by * body.w + bx
        c = body.cover[bi]
        if (c > 0) {
          const B = hw * profileAt(Math.min(.999, body.s[bi]))
          let vn = B > 1e-6 ? body.v[bi] / B : 0
          if (vn > 1) vn = 1; else if (vn < -1) vn = -1
          const nz = Math.sqrt(1 - vn * vn), dot = vn * (body.nx[bi] * KL[0] + body.ny[bi] * KL[1]) + nz * KL[2]
          sh += .35 + .65 * (dot > 0 ? dot : 0)
          if (body.part[bi] === PART_BODY) nb++; else nf++
        }
      }
      sub16[j * 4 + i] = c; cov += c
    }
    if (cov < 3.2) continue
    const fin = nf > nb, shade = sh / (nb + nf)
    if (cov < 9.6) { putGlyph(r, tx, ty, matchTile(SHAPE3, sub16), fin ? T_IDLE : T_VALUE, .8); continue }
    if (fin) { putGlyph(r, tx, ty, rampGlyph(RAMP3, .5), T_IDLE, .8); continue }
    putBig(r, tx, ty, T_VALUE, shade >= .75 ? 1 : shade >= .5 ? .8 : .6)
  }
}
