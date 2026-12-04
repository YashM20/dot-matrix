/**
 * PHYSICS · WIND TUNNEL (#530): smoke lines flow past a wing that stalls.
 *
 * A rake on the left lets out thirteen smoke lines; they march past a wing in the tunnel (`./physics-tunnel-flow.ts`:
 * a mapped potential flow, with the stall drawn on top). Below the stall angle the lines part at the nose and hug the
 * wing; past it the flow tears off the upper surface and the dead air behind it rolls into eddies that shed
 * downstream. Now and then the rake puffs: a bright smoke front that bends round the wing (the top of it runs ahead).
 * The one red: STALL and the angle readout, only while the wing is stalled.
 *
 * Nobody playing: a 24 s loop (a pure function of t, so goldens hold): stalled, the nose comes down and the flow
 * reattaches, then it pitches up and stalls again. Play: drag up or down to tilt the wing (or the arrow keys on the
 * angle), tap to puff (or Space / Enter on the rake). 12 s without input hands the wing back to the loop. Under
 * reduced motion the card holds one stalled still; a drag tilts that still, and a puff runs the host's clock until
 * its front has crossed (`playing`, #495).
 * The visitor's angle and puffs are card state on the main thread; the board's worker build has no physics cards.
 */
import type { Control } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { hash01, smoothstep } from '../../engine/math'
import { TILE, layer, layoutFor, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { caption } from '../captions'
import { marching, rr } from '../dot-controls'
import {
  A_MAX, A_MIN, DRIFT, PITCH, RAKE_BOT, RAKE_TOP, RAKE_X, SPEED, STEP, STALL_AT, along, beads, bubbleAt, eddiesAt, fieldAt, lift, linesOf, outline, stallOf, swirl, type Bubble, type Eddy,
} from './physics-tunnel-flow'

const T = layoutFor(TILE)
type Pt = [number, number]
const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
const mod = (x: number, m: number) => ((x % m) + m) % m

// ── the loop ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The attract loop (s), its angle program (s, degrees), the rake's puffs (loop s) and the reduced-motion still. */
export const LOOP = 24
const PROGRAM: [number, number][] = [[0, 17], [6, 17], [9.5, 4], [15, 4], [19, 17], [24, 17]]
const PUFFS = [1.2, 10.4, 16.6]
export const STILL_T = 4.2
/** A puff's length (s) and how long its front takes to leave the card (s). */
const PUFF = .34, CROSS = 8
export function loopAngle(t: number): number {
  const lt = mod(t, LOOP)
  for (let i = 1; i < PROGRAM.length; i++) {
    const [t0, a0] = PROGRAM[i - 1], [t1, a1] = PROGRAM[i]
    if (lt <= t1) return a0 + (a1 - a0) * smoothstep(t0, t1, lt)
  }
  return PROGRAM[0][1]
}

// ── input ─────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Touch { y0: number; t0: number; moved: number; ly: number; base: number | null; key: string }
/**
 * `own`: the visitor holds the angle (`drag` = it minus the keys' value). `puffs`: the visitor's puffs (board time).
 * `hist`: the angles drawn lately (board time, degrees), so an eddy keeps the stall it was shed in. `back`: the hand-back.
 */
const S = {
  lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [] as number[], wait: false, held: false, lastKeys: NaN, a: 0,
  touches: new Map<number | string, Touch>(), taps: new Set<string>(), hist: [] as [number, number][], back: null as null | { t: number; a: number },
}
export function resetTunnel() {
  Object.assign(S, { lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [], wait: false, held: false, lastKeys: NaN, a: 0, hist: [], back: null })
  S.touches.clear(); S.taps.clear()
}
const IDLE_S = 12, HAND_BACK = 2
/** Degrees per card cell of a vertical drag (up = nose up). */
const PER_CELL = .2
const keysOf = (ctx: WidgetContext) => ctx.data.aoa ?? 8
function own(t: number, a: number, keys: number) { if (!S.own) { S.own = true; S.drag = a - keys; S.back = null } S.inputT = t }
function puff(t: number, clocked: boolean) {
  if (!clocked) { S.wait = true; return }
  S.puffs = [...S.puffs.filter(p => t - p < CROSS), t].slice(-4)
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** Reads this frame's input and returns the wing's angle (degrees). */
function input(ctx: WidgetContext, still: boolean): number {
  if (IN_WORKER) throw new Error('the wind tunnel keeps its wing on the main thread')
  const rm = !!ctx.reducedMotion, clocked = !still, t = ctx.t, keys = keysOf(ctx)
  // t = 0 while the clock runs is a probe (a form switch): draw the wing where it is, change nothing
  if (clocked && t === 0 && S.lastT > .5) return S.a
  if (clocked) {
    if (!rm && t < S.lastT - .5) resetTunnel()
    if (S.wait) { S.wait = false; puff(t, true) }
    S.lastT = t
  }
  const lt = still ? STILL_T : t
  const auto = () => { const a = loopAngle(lt), b = S.back; if (!b || still) return a; const k = smoothstep(0, HAND_BACK, t - b.t); if (k >= 1) S.back = null; return b.a + (a - b.a) * k }
  let a = S.own ? clamp(keys + S.drag, A_MIN, A_MAX) : auto()
  // the arrow keys moved the angle: the visitor takes the wing from where it is
  if (!Number.isNaN(S.lastKeys) && keys !== S.lastKeys) { if (!S.own) own(t, a, S.lastKeys); else S.inputT = t; a = clamp(keys + S.drag, A_MIN, A_MAX) }
  S.lastKeys = keys
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { y0: p.y, t0: t, moved: 0, ly: p.y, base: null, key: `${p.id}:${p.tDown}` }))
      s.moved += Math.abs(p.y - s.ly)
      if (s.moved > 2) {
        own(t, a, keys)
        if (s.base === null) s.base = S.drag
        // past an end the drag rebases, so turning back tilts at once
        const want = s.base - (p.y - s.y0) * PER_CELL, lo = A_MIN - keys, hi = A_MAX - keys
        S.drag = clamp(want, lo, hi); s.base += S.drag - want
        a = keys + S.drag
      }
      s.ly = p.y
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && t - s.t0 < .5) { own(t, a, keys); puff(t, clocked) } S.touches.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key)) { own(t, a, keys); puff(t, clocked); S.taps.add(key) }
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.moved <= 2 && t - s.t0 < .5) { own(t, a, keys); puff(t, clocked) } S.touches.delete(id); S.taps.add(s.key) }
  if (S.taps.size > 32) S.taps.clear()
  // Space / Enter on the rake: a key press only (a pointer press already tapped)
  const on = (ctx.data.puff ?? 0) >= .5, mine = ctx.focus === 'puff' || ctx.pressed === 'puff'
  if (on && !S.held && mine && !(ctx.pointers ?? []).some(p => p.down || t - p.tDown < .35)) { own(t, a, keys); puff(t, clocked) }
  S.held = on
  // idle: back to the loop, easing from the visitor's angle
  if (S.own && clocked && t - S.inputT > IDLE_S) { S.own = false; S.back = { t, a }; S.drag = 0 }
  if (clocked) {
    S.hist.push([t, a])
    while (S.hist.length > 2 && S.hist[0][0] < t - 20) S.hist.shift()
  }
  S.a = a
  return a
}
/** Under reduced motion the host runs the clock while a visitor's puff crosses (#495). */
export const tunnelPlaying = () => S.wait || S.puffs.some(p => S.lastT - p < CROSS)
/** The stall an eddy shed at board time tb was born in: the loop's, or the visitor's from the history. */
function stallAt(tb: number, still: boolean): number {
  const h = S.hist
  if (still || (!S.own && !S.back && !S.puffs.length) || !h.length || tb < h[0][0]) return stallOf(loopAngle(tb))
  let lo = 0, hi = h.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (h[m][0] > tb) hi = m; else lo = m }
  return stallOf(h[lo][1])
}

// ── the wing as 2-cell dots ─────────────────────────────────────────────────────────────────────────────────────────
const WL = 2, WC = TILE.cols / WL
const inWing = new Uint8Array(TILE.cols * TILE.rows), wingOn = new Uint8Array(WC * WC)
/** This frame's wing outline (card cells). */
let edge: Pt[] = []
/**
 * Fills the wing at angle a: the card cells inside (`inWing`, for keeping smoke off it) and its dots on a 2-cell
 * lattice, a dot where half its cells are inside: the body in `mid`, the rim (a dot with a side open) in `value`.
 */
function wingDots(a: number): { body: Pt[]; rim: Pt[] } {
  const poly = outline(a, 96), xs: number[] = [], body: Pt[] = [], rim: Pt[] = []
  inWing.fill(0); wingOn.fill(0); edge = poly
  let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity
  for (const [x, y] of poly) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x) }
  const r0 = Math.max(0, Math.floor(y0)), r1 = Math.min(TILE.rows - 1, Math.ceil(y1))
  for (let r = r0; r <= r1; r++) {
    xs.length = 0
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > r) !== (yj > r)) xs.push(xi + ((r - yi) * (xj - xi)) / (yj - yi))
    }
    xs.sort((p, q) => p - q)
    for (let q = 0; q + 1 < xs.length; q += 2) for (let c = Math.max(0, Math.ceil(xs[q])); c <= Math.min(TILE.cols - 1, Math.floor(xs[q + 1])); c++) inWing[r * TILE.cols + c] = 1
  }
  const lc0 = Math.max(1, Math.floor(x0 / WL)), lc1 = Math.min(WC - 2, Math.ceil(x1 / WL)), lr0 = Math.max(1, Math.floor(r0 / WL)), lr1 = Math.min(WC - 2, Math.ceil(r1 / WL))
  for (let r = lr0; r <= lr1; r++) for (let c = lc0; c <= lc1; c++) {
    let n = 0
    for (let dy = 0; dy < WL; dy++) for (let dx = 0; dx < WL; dx++) n += inWing[(r * WL + dy) * TILE.cols + c * WL + dx]
    if (n >= 2) wingOn[r * WC + c] = 1
  }
  for (let r = lr0; r <= lr1; r++) for (let c = lc0; c <= lc1; c++) {
    const i = r * WC + c
    if (!wingOn[i]) continue
    ;(wingOn[i - 1] && wingOn[i + 1] && wingOn[i - WC] && wingOn[i + WC] ? body : rim).push([c * WL + .5, r * WL + .5])
  }
  return { body, rim }
}
/** True when a dot of radius r at (x, y) would touch the wing. */
function nearWing(x: number, y: number, r: number): boolean {
  const c0 = Math.max(0, Math.floor(x - r)), c1 = Math.min(TILE.cols - 1, Math.ceil(x + r)), r0 = Math.max(0, Math.floor(y - r)), r1 = Math.min(TILE.rows - 1, Math.ceil(y + r))
  for (let row = r0; row <= r1; row++) for (let c = c0; c <= c1; c++) if (inWing[row * TILE.cols + c] && (c - x) ** 2 + (row - y) ** 2 <= r * r) return true
  return false
}

// ── smoke ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A smoke dot every `GAP` cells of free stream; sizes in card dots. */
const GAP = 3, DT = GAP / SPEED, SIZE = 3, PUFF_SIZE = 3.4
interface Dot { x: number; y: number; size: number; tone: Tone }
const p0 = new Float64Array(2), p1 = new Float64Array(2), sw = new Float64Array(2), pt = new Float64Array(2)
/** Smoke dots per loop (the loop is a whole number of them, so a dot's grain repeats with the loop). */
const PER_LOOP = Math.round(LOOP / DT)
/**
 * Adds a smoke dot. One that would touch the wing (a line hugging it) moves out from the nearest point of the outline
 * to clear it, so the line stays whole along the surface instead of breaking into dashes.
 */
function push(out: Dot[], x: number, y: number, size: number, puffed: boolean) {
  const clear = size * .5 + 1
  if (nearWing(x, y, clear)) {
    let bx = 0, by = 0, bd = Infinity
    for (const [px, py] of edge) { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; bx = px; by = py } }
    const d = Math.sqrt(bd)
    if (!(d > .3)) return
    x = bx + ((x - bx) / d) * (clear + 1); y = by + ((y - by) / d) * (clear + 1)
    if (nearWing(x, y, clear)) return
  }
  out.push({ x, y, size, tone: puffed ? 'value' : 'idle' })
}
function inPuff(e: number, t: number, visitor: number[]): boolean {
  const le = mod(e, LOOP)
  for (const p of PUFFS) if (le >= p && le < p + PUFF) return true
  for (const p of visitor) if (e >= p && e < p + PUFF && t - p < CROSS) return true
  return false
}
/** True when a point sits in the dead air (between the shear layer and the top), where no line from the rake goes. */
const dead = (b: Bubble, x: number, y: number) => b.depth(x) > 1.5 && y > b.shear(x) - 3 && y < b.top(x) + .5
/** The rake's lines: a dot `age` s down each line, lifted over the dead air and waved by the eddies. */
function smoke(a: number, t: number, still: boolean, b: Bubble, es: Eddy[], out: Dot[]): Pt[] {
  const i0 = Math.floor(a / STEP), k = a / STEP - i0, F0 = fieldAt(i0), F1 = fieldAt(Math.min(i0 + 1, Math.round(A_MAX / STEP)))
  const ph = mod(t, DT), n0 = Math.round((t - ph) / DT)
  const split = F0.split + (F1.split - F0.split) * k, [ma, mb] = linesOf(split), nozzles: Pt[] = []
  for (let li = ma; li <= mb; li++) {
    nozzles.push([RAKE_X - 3, split + (li + .5) * PITCH])
    const L0 = F0.lines[li - F0.m0] ?? F1.lines[li - F1.m0], L1 = F1.lines[li - F1.m0] ?? L0, end = Math.max(L0.t[L0.n - 1], L1.t[L1.n - 1])
    let h0 = 0, h1 = 0
    /** Where the line's smoke `age` s old is drawn (false: off the card, in the dead air or in an eddy). */
    const place = (age: number): boolean => {
      h0 = along(L0, age, p0, h0); h1 = along(L1, age, p1, h1)
      let x: number, y: number
      if (Number.isNaN(p0[0])) { if (Number.isNaN(p1[0])) return false; x = p1[0]; y = p1[1] }
      else if (Number.isNaN(p1[0])) { x = p0[0]; y = p0[1] }
      // a line that parts the other way round the nose at the next angle is not blended (the blend would cut the wing)
      else if ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2 > 16) { x = k < .5 ? p0[0] : p1[0]; y = k < .5 ? p0[1] : p1[1] }
      else { x = p0[0] + (p1[0] - p0[0]) * k; y = p0[1] + (p1[1] - p0[1]) * k }
      if (x > 146) return false
      y = lift(b, x, y)
      if (dead(b, x, y)) return false
      swirl(es, x, y, sw, .05, 2); x = sw[0]; y = sw[1]
      // the rolled lines own the eddies: no rake dot inside one
      if (es.some(e => e.strength > .25 && (x - e.x) ** 2 + (y - e.y) ** 2 < (e.r * 1.2) ** 2)) return false
      if (x < RAKE_X - .5 || x > 146) return false
      // a line pushed onto a wall runs along it
      y = clamp(y, 14, 128)
      pt[0] = x; pt[1] = y
      return true
    }
    let lx = NaN, ly = NaN
    for (let j = 0; ; j++) {
      const age = ph + j * DT
      if (age > end) break
      if (!place(age)) { lx = NaN; continue }
      const x = pt[0], y = pt[1], n = mod(n0 - j, PER_LOOP), puffed = inPuff(t - age, t, still ? [] : S.puffs)
      // smoke thins as it goes: a little smaller downstream, and grainy (each dot its own size)
      const size = puffed ? PUFF_SIZE : SIZE + (hash01(n, li, 3) - .5) * .5 - .5 * smoothstep(70, 140, x)
      // where the flow speeds up (over the nose) the dots spread: fill the gap from the line itself, so it stays a stream
      const gap = Math.hypot(x - lx, y - ly), m = gap > GAP * 1.45 ? Math.min(4, Math.round(gap / GAP)) : 1
      for (let q = 1; q < m; q++) if (place(age - (DT * q) / m)) push(out, pt[0], pt[1], size, puffed)
      push(out, x, y, size, puffed)
      lx = x; ly = y
    }
  }
  return nozzles
}
/**
 * The stall's two rolled lines: the shear layer from the separation point and the line off the tail, each wound into
 * spirals by its own eddies. The torn-off smoke is the brightest thing on the card (the eye goes to the stall); its
 * dots crawl downstream at the eddies' pace. A dot cut off from both neighbours (an arm clipped at the edge) is dropped.
 */
function rolled(b: Bubble, es: Eddy[], t: number, out: Dot[]) {
  if (b.s < .2) return
  const ups = es.filter(e => e.spin > 0), tails = es.filter(e => e.spin < 0), phase = mod(t * DRIFT, GAP), size = 2.8 * (.6 + .4 * b.s)
  const reach = Math.max(b.x0 + 16, ...ups.map(e => e.x + e.r * 1.6))
  for (const [ys, own, x0] of [[b.shear, ups, b.x0], [b.top, tails, b.xTail + .5]] as const) {
    const xs: number[] = [], yy: number[] = []
    for (let x = x0; x <= 150; x += .3) { swirl(own, x, ys(x), sw, 1); xs.push(sw[0]); yy.push(sw[1]) }
    const pts = beads(xs, yy, GAP, phase), keep = pts.map(([x, y]) => {
      if (x > 146 || y < 13 || y > 129 || nearWing(x, y, 2.6)) return false
      // the tail line shows only where its eddies roll it up (elsewhere the rake's lowest line over it is the wake's edge);
      // the shear layer reaches no further than its leading eddy, so at the stall's start it grows downstream with it
      return own !== tails ? x < reach : own.some(e => (x - e.x) ** 2 + (y - e.y) ** 2 < (e.r * 2) ** 2)
    })
    pts.forEach(([x, y], i) => { if (keep[i] && (keep[i - 1] || keep[i + 1])) out.push({ x, y, size, tone: 'value' }) })
  }
}
/** Thinning grid: buckets `THIN` cells wide, a few kept dots each. */
const EDGE = 143.5, THIN = 2.4, BW = Math.ceil(150 / THIN) + 2, PER = 6, bucketN = new Uint8Array(BW * BW), bucketX = new Float32Array(BW * BW * PER), bucketY = new Float32Array(BW * BW * PER)
/** Dots as site layers grouped by tone and snapped size; no two closer than `THIN` cells (earlier ones kept). */
function dotLayers(dots: Dot[]): Layer[] {
  bucketN.fill(0)
  const groups = new Map<string, { pts: Pt[]; size: number; tone: Tone }>(), g2 = THIN * THIN
  for (const d of dots) {
    if (!(d.x >= 0 && d.x <= EDGE && d.y >= 0 && d.y <= EDGE)) continue // smoke runs off the card; the sampler wants every dot on it
    const bx = Math.floor(d.x / THIN) + 1, by = Math.floor(d.y / THIN) + 1
    if (bx < 1 || by < 1 || bx >= BW - 1 || by >= BW - 1) continue
    let near = false
    for (let j = -1; j <= 1 && !near; j++) for (let k = -1; k <= 1 && !near; k++) {
      const b = (by + j) * BW + bx + k
      for (let q = 0; q < bucketN[b]; q++) if ((bucketX[b * PER + q] - d.x) ** 2 + (bucketY[b * PER + q] - d.y) ** 2 < g2) { near = true; break }
    }
    if (near) continue
    const b = by * BW + bx
    if (bucketN[b] < PER) { bucketX[b * PER + bucketN[b]] = d.x; bucketY[b * PER + bucketN[b]] = d.y; bucketN[b]++ }
    const size = Math.round(d.size / .2) * .2, key = `${d.tone}|${size}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { pts: [], size, tone: d.tone }))
    g.pts.push([d.x, d.y])
  }
  return [...groups.values()].map(g => ({ field: one, sites: g.pts, size: +g.size.toFixed(2), tone: g.tone }))
}
const one: Field = () => 1

// ── the tunnel ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The walls (rows), the rake's nozzles and its manifold. */
const WALL_TOP = 11, WALL_BOT = 131, FOOT = 136
const WALLS: Pt[] = [], MANIFOLD: Pt[] = []
for (let x = 1; x <= 143; x += 3) WALLS.push([x, WALL_TOP], [x, WALL_BOT])
for (let y = RAKE_TOP; y <= RAKE_BOT; y += 3) MANIFOLD.push([1, y])
const deg = (a: number) => `${Math.round(a)}°`

export function tunnelLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, a = input(ctx, still), t = still ? STILL_T : ctx.t
  const wing = wingDots(a)
  const b = bubbleAt(a, fieldAt(Math.floor(a / STEP)).tail), es = eddiesAt(b, t, tb => stallAt(tb, still)), dots: Dot[] = []
  rolled(b, es, t, dots)
  const nozzles = smoke(a, t, still, b, es, dots)
  const stalled = a >= STALL_AT, clock = ctx.reducedMotion ? 0 : ctx.t
  return [
    layer(T.dots(WALLS, 1.1), 'faint'),
    layer(T.dots(MANIFOLD, 1.2), 'mid'), layer(T.dots(nozzles, 2.2), 'idle'),
    { field: one, sites: wing.body, size: WL, tone: 'mid' }, { field: one, sites: wing.rim, size: WL, tone: 'value' },
    ...dotLayers(dots),
    layer(T.text(`AOA ${deg(a)}`, 0, FOOT), stalled ? 'active' : 'idle'),
    ...(stalled ? [layer(T.text('STALL', 50, FOOT), 'active')] : []),
    ...(S.own ? [] : [caption('TILT', TILE.cols - 1, FOOT)]),
    // focus: the angle's ring round its readout, the rake's round the nozzles
    ...(ctx.focus === 'aoa' ? [marching(rr(-1, FOOT - 2, 44, 11, 4), clock, 0)] : []),
    ...(ctx.focus === 'puff' ? [marching(rr(-1, RAKE_TOP - 4, 8, RAKE_BOT - RAKE_TOP + 8, 3), clock, 0)] : []),
  ]
}

const BOX: [number, number, number, number] = [0, WALL_TOP, TILE.cols, WALL_BOT - WALL_TOP + 1]
export const tunnelControls: Control[] = [
  { key: 'aoa', kind: 'slider', orientation: 'vertical', min: A_MIN, max: A_MAX, step: 1, box: BOX, label: 'Wing angle: the arrow keys tilt the wing', valueText: v => `${Math.round(v)} degrees` },
  { key: 'puff', kind: 'button', gesture: 'surface', box: BOX, label: 'Wind tunnel: drag up or down to tilt the wing, tap or press Space to puff smoke' },
]
/** The visitor's state, for the checks. */
export const tunnelState = () => ({ own: S.own, drag: S.drag, puffs: [...S.puffs], wait: S.wait, angle: S.a })

export const physicsTunnel: WidgetPreset = {
  id: 'phys-tunnel', name: 'Wind Tunnel', label: 'WIND TUNNEL', numbered: true, group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, fps: 30,
  controls: tunnelControls, defaults: { aoa: 8, puff: 0 }, playing: tunnelPlaying, layers: tunnelLayers,
  credit: [
    { by: ['NACA'], title: 'Smoke lines over a symmetric airfoil in a smoke tunnel, about 1938 (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Anim_ProfilSym,_smokes.gif', note: 'mechanics: a rake of smoke lines parting at the nose' },
    { by: ['NASA Langley Research Center'], title: 'Wake vortex study with coloured smoke, Wallops Island, 1990 (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Airplane_vortex_edit.jpg', note: 'mood: smoke rolling up into vortices' },
  ],
}
