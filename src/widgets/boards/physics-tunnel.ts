/**
 * PHYSICS · WIND TUNNEL (#530): smoke lines flow past a wing that stalls.
 *
 * A rake of nozzles on the left lets out smoke lines; they march past a wing in the tunnel (`./physics-tunnel-flow.ts`:
 * a mapped potential flow, with the stall drawn on top). Below the stall angle the lines part at the nose and hug the
 * wing; past it the flow tears off the upper surface and the dead air behind it rolls up into soft, filled eddies that
 * grow and fade as they shed downstream. The wing is drawn along its own chord: a lit rim on the true outline, a filled
 * body and a sharp tail. Now and then the rake puffs: a bright smoke front that bends round the wing.
 * The one red: STALL and the angle readout, only while the wing is stalled.
 *
 * Nobody playing: a 24 s loop (a pure function of t, so goldens hold): stalled, the nose comes down and the flow
 * reattaches, then it pitches up and stalls again. Play: drag up or down to tilt the wing (or the arrow keys on the
 * angle), tap to puff (or Space / Enter on the rake). 12 s without input hands the wing back to the loop. Under
 * reduced motion the card holds one stalled still; a drag tilts that still, and a puff runs the host's clock until
 * its front has crossed (`playing`, #495).
 * The visitor's angle and puffs are card state on the main thread; the board's worker build has no physics cards.
 */
import type { Control, Pointer } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { hash01, smoothstep } from '../../engine/math'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { caption } from '../captions'
import { clear, marching, rr } from '../dot-controls'
import { warmSlices, type WarmRunner } from '../slices'
import {
  A_MAX, A_MIN, DRIFT, PITCH, RAKE_BOT, RAKE_TOP, RAKE_X, SHED, SPEED, STEP, STALL_AT, WING, along, angle, beads, bubbleAt, eddiesAt, fieldAt, halfThickness, hasField, lift, linesOf, outline, stallOf, swirl,
  warmField, wingPt,
  type Bubble, type Eddy,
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
interface Touch { y0: number; t0: number; moved: number; ly: number; base: number | null }
/**
 * `own`: the visitor holds the angle (`drag` = it minus the keys' value). `puffs`: the visitor's puffs (board time).
 * `hist`: the angles drawn lately (board time, degrees), so an eddy keeps the stall it was shed in. `back`: the hand-back.
 * `touched`: the visitor has acted since the last reset, so the eddies read their stall from `hist`, not the loop.
 * `pressed`: each pointer's last press handled (its tDown), so a press seen only by its release counts once.
 */
const S = {
  lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [] as number[], wait: false, held: false, lastKeys: NaN, a: 0, touched: false,
  touches: new Map<number | string, Touch>(), pressed: new Map<number | string, number>(), hist: [] as [number, number][], back: null as null | { t: number; a: number },
}
export function resetTunnel() {
  Object.assign(S, { lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [], wait: false, held: false, lastKeys: NaN, a: 0, touched: false, hist: [], back: null })
  S.touches.clear(); S.pressed.clear()
}
const IDLE_S = 12, HAND_BACK = 2
/** Degrees per card cell of a vertical drag (up = nose up). */
const PER_CELL = .2
/** The angle slider's value (a bad value reads as the default). */
const keysOf = (ctx: WidgetContext) => { const v = ctx.data.aoa; return Number.isFinite(v) ? v : 8 }
/**
 * The slider's range sits ±KEY_SPAN round its value (`recentre`), so it is never at an end and every key changes the
 * value: the arrows by 1, Page Up / Down by a tenth of the range (5), Home / End by KEY_SPAN. The card reads the change
 * as degrees from where the wing is drawn, so Home and End (25°, more than the wing's whole range) take it to 0° and 20°
 * from anywhere, again after a drag or the loop moved it. A slider on the wing's 0-20 would stick at an end: End after
 * End sends the same value, and the card never hears it.
 */
const KEY_SPAN = 25
function recentre(v: number) { const c = tunnelControls[0]; c.min = v - KEY_SPAN; c.max = v + KEY_SPAN }
/** The angle the wing takes when the slider's value becomes v: the change in degrees from where it is drawn. */
export function keyAngle(v: number): number {
  if (Number.isNaN(S.lastKeys) || v === S.lastKeys || !Number.isFinite(v)) return S.a
  return clamp(S.a + v - S.lastKeys, A_MIN, A_MAX)
}
function own(t: number, a: number, keys: number) { if (!S.own) { S.own = true; S.drag = a - keys; S.back = null } S.inputT = t; S.touched = true }
/** Two puffs closer than this (s) are one (a key and a pointer, or a press seen twice). */
const PUFF_GAP = .3
function puff(t: number, clocked: boolean) {
  if (!clocked) { S.wait = true; return }
  const last = S.puffs[S.puffs.length - 1]
  if (last !== undefined && Math.abs(t - last) < PUFF_GAP) return
  S.puffs = [...S.puffs.filter(p => t - p < CROSS), t].slice(-4)
}
/**
 * A press this card never saw held: a click that came and went between two frames, or a touch seen first by its
 * release. Pointer times are the board clock, which a reduced-motion still (drawn at t = 0) does not share, so this
 * compares a pointer only with itself: a new press since the last one handled. A mouse seen for the first time
 * brings no click with it (that press was somewhere else).
 */
function quickTap(p: Pointer): boolean {
  const last = S.pressed.get(p.id)
  S.pressed.set(p.id, p.tDown)
  // a pointer the host has just made (a mouse back over the card) has tDown = tUp = 0: no press at all
  if (p.tDown === 0 && p.tUp === 0) return false
  return (last === undefined ? !!p.up : p.tDown !== last) && p.tUp >= p.tDown && p.tUp - p.tDown < .5
}

/** When this thread last drew a live frame (performance.now() ms): the warm-up leaves a card that is drawing alone. */
let drewAt = -Infinity
const LIVE_MS = 1000
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** Reads this frame's input and returns the wing's angle (degrees). */
function input(ctx: WidgetContext, still: boolean): number {
  if (IN_WORKER) throw new Error('the wind tunnel keeps its wing on the main thread')
  const rm = !!ctx.reducedMotion, clocked = !still, t = ctx.t, keys = keysOf(ctx)
  // a pure draw is not the live card (the label's describe() in an idle callback, the wallpaper export, X-ray): it
  // draws the wing as it is and leaves the input alone, so it never lifts a held press, puffs or moves the wing
  if (pureDraw(ctx)) return S.own || S.back ? S.a : loopAngle(still ? STILL_T : t)
  drewAt = performance.now()
  // t = 0 while the clock runs is a probe (a form switch): change nothing; a visitor's wing stays where it is, else the loop's
  if (clocked && t === 0 && S.lastT > .5) return S.own || S.back ? S.a : loopAngle(0)
  if (clocked) {
    if (!rm && t < S.lastT - .5) resetTunnel()
    // a puff made on the still: the clock starts now, and so does the idle count (the still's t is not the clock's)
    if (S.wait) { S.wait = false; puff(t, true); S.inputT = t }
    S.lastT = t
  }
  const lt = still ? STILL_T : t
  const auto = () => { const a = loopAngle(lt), b = S.back; if (!b || still) return a; const k = smoothstep(0, HAND_BACK, t - b.t); if (k >= 1) S.back = null; return b.a + (a - b.a) * k }
  let a = S.own ? clamp(keys + S.drag, A_MIN, A_MAX) : auto()
  // a key moved the slider: the visitor takes the wing from where it is drawn, and the drag rebases on the new angle
  if (!Number.isNaN(S.lastKeys) && keys !== S.lastKeys) { S.a = S.own ? clamp(S.lastKeys + S.drag, A_MIN, A_MAX) : a; a = keyAngle(keys); own(t, a, keys); S.drag = a - keys }
  S.lastKeys = keys
  recentre(keys)
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) { S.touches.set(p.id, (s = { y0: p.y, t0: t, moved: 0, ly: p.y, base: null })); S.pressed.set(p.id, p.tDown) }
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
    const s = S.touches.get(p.id)
    if (s) { if (s.moved <= 2 && t - s.t0 < .5) { own(t, a, keys); puff(t, clocked) } S.touches.delete(p.id); S.pressed.set(p.id, p.tDown) }
    else if (quickTap(p)) { own(t, a, keys); puff(t, clocked) }
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.moved <= 2 && t - s.t0 < .5) { own(t, a, keys); puff(t, clocked) } S.touches.delete(id) }
  // forget the pointers that left: a hovering mouse is in every frame, and one that comes back is a new pointer
  for (const id of [...S.pressed.keys()]) if (!seen.has(id)) S.pressed.delete(id)
  // Space / Enter on the rake: a key press (a held pointer is the pointer's tap; a click and a key at once are one puff)
  const on = (ctx.data.puff ?? 0) >= .5, mine = ctx.focus === 'puff' || ctx.pressed === 'puff'
  if (on && !S.held && mine && !(ctx.pointers ?? []).some(p => p.down)) { own(t, a, keys); puff(t, clocked) }
  S.held = on
  // idle: back to the loop, easing from the visitor's angle
  if (S.own && clocked && t - S.inputT > IDLE_S) { S.own = false; S.back = { t, a }; S.drag = 0 }
  if (clocked) {
    S.hist.push([t, a])
    while (S.hist.length > 2 && S.hist[0][0] < t - 20) S.hist.shift()
  }
  // nothing the input does may leave the wing at a bad angle
  if (!Number.isFinite(a)) { S.drag = 0; a = auto() }
  S.a = a
  return a
}
/** Under reduced motion the host runs the clock while a visitor's puff crosses (#495). */
export const tunnelPlaying = () => S.wait || S.puffs.some(p => S.lastT - p < CROSS)
/** The stall an eddy shed at board time tb was born in: the loop's, or the visitor's from the history. */
function stallAt(tb: number, still: boolean): number {
  const h = S.hist
  if (still || !S.touched || !h.length || tb < h[0][0]) return stallOf(loopAngle(tb))
  let lo = 0, hi = h.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (h[m][0] > tb) hi = m; else lo = m }
  return stallOf(h[lo][1])
}

// ── the wing, drawn in its own frame ───────────────────────────────────────────────────────────────────────────────
const inWing = new Uint8Array(TILE.cols * TILE.rows)
/** This frame's wing outline (card cells). */
let edge: Pt[] = []
/** The rim's spacing and the body's (cells along the chord), and where the two rims close into one row (half thickness). */
const RIM = 2.2, BODY = 2.1, CLOSE = .5
export interface WingDots { lit: Pt[]; shade: Pt[]; body: Pt[]; tip: [Pt[], Pt[], Pt[]] }
/**
 * The wing at angle a. Its card cells (`inWing`, which keeps the smoke off it), and its dots laid out along the chord
 * rather than on the card's rows, so a pitched wing keeps a clean edge: a rim on the true outline (the top and the
 * round nose lit, the underside in shade), the body filled inside it, and past the point where the rims would touch,
 * one row down the middle that thins to the sharp tail.
 */
let wingA = NaN, wingLast: WingDots | null = null
export function wingDots(a: number): WingDots {
  // the loop holds its angle for seconds at a time: the wing (and its cells) only change with it
  if (a === wingA && wingLast) return wingLast
  const poly = outline(a, 120), xs: number[] = [], A = angle(a), out: WingDots = { lit: [], shade: [], body: [], tip: [[], [], []] }
  inWing.fill(0); edge = poly
  let y0 = Infinity, y1 = -Infinity
  for (const [, y] of poly) { y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  for (let r = Math.max(0, Math.floor(y0)); r <= Math.min(TILE.rows - 1, Math.ceil(y1)); r++) {
    xs.length = 0
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > r) !== (yj > r)) xs.push(xi + ((r - yi) * (xj - xi)) / (yj - yi))
    }
    xs.sort((p, q) => p - q)
    for (let q = 0; q + 1 < xs.length; q += 2) for (let c = Math.max(0, Math.ceil(xs[q])); c <= Math.min(TILE.cols - 1, Math.floor(xs[q + 1])); c++) inWing[r * TILE.cols + c] = 1
  }
  wingA = a; wingLast = out
  // the rim: from the nose back along each side, a dot every RIM of arc, until the sides close
  out.lit.push(wingPt(A, 0, 0))
  let uClose = WING.chord
  for (const side of [1, -1]) {
    let s = 0, pu = 0, ph = 0, next = RIM
    for (let u = .05; u < WING.chord; u += .05) {
      const h = halfThickness(u)
      if (u > WING.chord * .4 && h < CLOSE) { uClose = Math.min(uClose, u); break }
      s += Math.sqrt((u - pu) ** 2 + (h - ph) ** 2); pu = u; ph = h
      if (s >= next) { (side > 0 ? out.lit : out.shade).push(wingPt(A, u, side * h)); next += RIM }
    }
  }
  // the body: rows along the chord, staggered, each dot a rim's width inside the outline
  for (let j = -3; j <= 3; j++) {
    const v = j * BODY * .87
    for (let u = RIM * .9 + (j & 1) * BODY * .5; u < uClose; u += BODY) if (Math.abs(v) + RIM * .92 <= halfThickness(u)) out.body.push(wingPt(A, u, v))
  }
  // the tail: one row down the middle, thinning to the tip
  for (let u = uClose + RIM * .6; u <= WING.chord + .3; u += RIM * .7) {
    const k = (u - uClose) / (WING.chord - uClose)
    out.tip[k < .35 ? 0 : k < .7 ? 1 : 2].push(wingPt(A, Math.min(u, WING.chord), 0))
  }
  return out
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
      // a line squeezed down onto the dead air runs along the shear layer (it becomes it) rather than breaking off
      if (dead(b, x, y)) { y = b.shear(x) - 3.2; if (dead(b, x, y)) return false }
      swirl(es, x, y, sw, .05, 2); x = sw[0]; y = sw[1]
      // the eddies own their smoke: no rake dot inside one
      if (es.some(e => blobF(e) >= .08 && (x - e.x) ** 2 + (y - e.y) ** 2 < blobR(e) ** 2)) return false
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
/** An eddy's smoke: how far it reaches (cells) and how strong it still is (it fades as it drifts off). */
const blobR = (e: Eddy) => e.r * 1.25
const blobF = (e: Eddy) => e.strength * (1 - .4 * smoothstep(3, 9, e.age))
/** The eddies' smoke lattice (cells), and the hashes of an eddy's lattice repeat with the loop (20 eddies a loop). */
const EP = 2.5, PER_SHED = Math.round((2 * LOOP) / SHED)
/**
 * The torn-off smoke: each eddy a soft rolled blob, not a traced line. Its dots sit on a small lattice that turns with
 * the eddy, so the smoke visibly rolls; a dense core, a spiral arm wound into it, and density and tone falling off to
 * a ragged rim. Eddies grow as they drift and fade, and they stay dimmer than the rake's lines (torn smoke is diffuse).
 * The shear layer, from the separation point, feeds them: a dim line that bends into the newest eddy.
 */
function blobs(b: Bubble, es: Eddy[], t: number, out: Dot[]): number {
  if (b.s < .2) return 0
  const n0 = out.length
  for (const e of es) {
    const F = blobF(e)
    if (F < .08) continue
    const R = blobR(e), rot = e.spin * e.age * 1.3, c = Math.cos(rot), s = Math.sin(rot), kk = mod(e.k, PER_SHED), m = Math.ceil((R * 1.15) / EP)
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
      const lx = (i + (j & 1) * .5) * EP, ly = j * EP * .87, rho = Math.hypot(lx, ly) / R, th = Math.atan2(ly, lx)
      // a ragged rim: the edge's reach wanders round the eddy
      const sec = ((th + Math.PI) / (2 * Math.PI)) * 9, s0 = Math.floor(sec), f = sec - s0
      if (rho > 1 + .26 * (hash01(s0 % 9, kk, 7) * (1 - f) + hash01((s0 + 1) % 9, kk, 7) * f - .5)) continue
      // the core, and one arm wound a turn and a half into it
      // filled to a ragged rim (sparser toward it); the spiral is in the tone only, the arm a step brighter than between
      if (hash01(i + 40, j + 40, kk) < smoothstep(.5, 1.05, rho) * .85) continue
      const arm = .5 + .5 * Math.cos(th - e.spin * rho * 2.2 * Math.PI), v = F * (1.1 * Math.exp(-((rho / .24) ** 2)) + .55 * arm * (1 - rho * .5) + .1)
      const x = e.x + lx * c - ly * s, y = e.y + lx * s + ly * c
      if (x > 146 || y < 13 || y > 129 || nearWing(x, y, 1.8)) continue
      out.push(v > .72 ? { x, y, size: 2.6, tone: 'idle' } : v > .36 ? { x, y, size: 2.4, tone: 'mid' } : { x, y, size: 2.2, tone: 'faint' })
    }
  }
  const blobDots = out.length - n0
  // the shear layer: dim beads from the separation point to the leading eddy, bent into the eddies, none inside one
  const ups = es.filter(e => e.spin > 0), reach = Math.max(b.x0 + 16, ...ups.map(e => e.x)), phase = mod(t * DRIFT, GAP), xs: number[] = [], ys: number[] = []
  for (let x = b.x0; x <= reach; x += .3) { swirl(ups, x, b.shear(x), sw, .35); xs.push(sw[0]); ys.push(sw[1]) }
  const pts = beads(xs, ys, GAP, phase).filter(([x, y]) => x <= 146 && y >= 13 && !nearWing(x, y, 2.4) && !es.some(e => blobF(e) >= .08 && (x - e.x) ** 2 + (y - e.y) ** 2 < (blobR(e) * .9) ** 2))
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i], prev = pts[i - 1], next = pts[i + 1]
    const joined = (p?: Pt) => !!p && (p[0] - x) ** 2 + (p[1] - y) ** 2 < (GAP * 1.6) ** 2
    if (joined(prev) || joined(next)) out.push({ x, y, size: 2.5, tone: 'mid' })
  }
  return blobDots
}
/** Thinning grid: buckets `THIN` cells wide, a few kept dots each. */
const EDGE = 143.5, THIN = 2.4, BW = Math.ceil(150 / THIN) + 2, PER = 6, bucketN = new Uint8Array(BW * BW), bucketX = new Float32Array(BW * BW * PER), bucketY = new Float32Array(BW * BW * PER)
/** A kept dot with no other within `ALONE` cells reads as a stray speck (its neighbours clipped off the card or thinned). */
const ALONE = 5.5, kept: Dot[] = [], TONES: Tone[] = ['faint', 'mid', 'idle', 'value']
/** Dots as site layers grouped by tone and snapped size; no two closer than `THIN` cells (earlier ones kept), no specks. */
function dotLayers(dots: Dot[]): Layer[] {
  bucketN.fill(0)
  kept.length = 0
  const groups = new Map<number, { pts: Pt[]; size: number; tone: Tone }>(), g2 = THIN * THIN, a2 = ALONE * ALONE, reach = Math.ceil(ALONE / THIN)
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
    kept.push(d)
  }
  for (const d of kept) {
    const bx = Math.floor(d.x / THIN) + 1, by = Math.floor(d.y / THIN) + 1
    let near = false
    // the buckets next to it first (a dot in a line or a cloud has a neighbour there), then the rest of the reach
    for (let pass = 1; pass <= 2 && !near; pass++) for (let j = -reach; j <= reach && !near; j++) for (let k = -reach; k <= reach && !near; k++) {
      if ((Math.abs(j) <= 1 && Math.abs(k) <= 1) !== (pass === 1)) continue
      const r = by + j, c = bx + k
      if (r < 0 || c < 0 || r >= BW || c >= BW) continue
      const b = r * BW + c
      for (let q = 0; q < bucketN[b]; q++) { const e = (bucketX[b * PER + q] - d.x) ** 2 + (bucketY[b * PER + q] - d.y) ** 2; if (e > 1e-6 && e < a2) { near = true; break } }
    }
    if (!near) continue
    const step = Math.round(d.size / .2), size = step * .2, key = step * 8 + TONES.indexOf(d.tone)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { pts: [], size, tone: d.tone }))
    g.pts.push([d.x, d.y])
  }
  return [...groups.values()].map(g => ({ field: one, sites: g.pts, size: +g.size.toFixed(2), tone: g.tone }))
}
const one: Field = () => 1

// ── the tunnel ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The tunnel's span (rows; the card's top and bottom are its walls) and the footer row. */
const WALL_TOP = 11, WALL_BOT = 131, FOOT = 136
/** The rake: a short tube at each line's row, its smoke leaving the tip (a manifold behind them read as a frame). */
const rake = (nozzles: Pt[]): Pt[] => nozzles.flatMap(([, y]): Pt[] => [[2.2, y], [3.6, y], [5, y]])
/** The rake's focus bracket: its arms above and below the rake reach RING_ARM; its side stops short of RING_R, the
 *  nozzles' tips, so nothing runs down between them and the smoke. */
const RING_R = 6.5, RING_ARM = 12
const deg = (a: number) => `${Math.round(a)}°`
const sitesOf = (sites: Pt[], size: number, tone: Tone): Layer => ({ field: one, sites, size, tone })
/** Dots in this frame's eddies (for the checks). */
let eddyDots = 0

export function tunnelLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, a = input(ctx, still), t = still ? STILL_T : ctx.t
  const wing = wingDots(a)
  const b = bubbleAt(a, fieldAt(Math.floor(a / STEP)).tail), es = eddiesAt(b, t, tb => stallAt(tb, still)), dots: Dot[] = []
  eddyDots = blobs(b, es, t, dots)
  const nozzles = rake(smoke(a, t, still, b, es, dots))
  const stalled = a >= STALL_AT, clock = ctx.reducedMotion ? 0 : ctx.t
  return [
    sitesOf(nozzles, 1.6, 'mid'),
    sitesOf(wing.body, 2, 'mid'), sitesOf(wing.shade, 2, 'idle'), sitesOf(wing.lit, 2, 'value'),
    sitesOf(wing.tip[0], 1.8, 'idle'), sitesOf(wing.tip[1], 1.5, 'idle'), sitesOf(wing.tip[2], 1.2, 'idle'),
    ...dotLayers(dots),
    layer(T.text(`AOA ${deg(a)}`, 0, FOOT), stalled ? 'active' : 'idle'),
    ...(stalled ? [layer(T.text('STALL', 50, FOOT), 'active')] : []),
    ...(S.own ? [] : [caption('TILT', TILE.cols - 1, FOOT)]),
    // focus, inside the card: the angle's ring round the tunnel it tilts the wing in; the rake's a bracket round the
    // nozzles, open to the smoke (a right side would run down between the nozzles and the lines and read as a rule)
    ...(ctx.focus === 'aoa' ? [marching(rr(0, RAKE_TOP - 5, TILE.cols - 1, RAKE_BOT - RAKE_TOP + 10, 6), clock, 0)] : []),
    ...(ctx.focus === 'puff' ? [marching(clear(rr(0, RAKE_TOP - 5, RING_ARM, RAKE_BOT - RAKE_TOP + 10, 1), ([x, y]) => x < RING_R || y < RAKE_TOP - 3 || y > RAKE_BOT + 3), clock, 0)] : []),
  ]
}

/** The two traced fields a frame at angle a blends (`smoke`); the first also gives the wake (`bubbleAt`). */
const fieldsOf = (a: number): [number, number] => { const i = Math.floor(a / STEP); return [i, Math.min(i + 1, Math.round(A_MAX / STEP))] }
/**
 * The warm-up (#794): the first draw traced its two fields' streamlines (about 28 RK4 lines) in one task, most of the
 * card page's long task. This traces them a line a slice for the angle the first live frame draws at (`at`; the
 * reduced-motion still's angle under reduced motion; the visitor's while they hold the wing), then lays out the wing.
 * Pure: the fields and the wing are the ones that frame would make, cached as it would cache them.
 * Not while the card is drawing: the host calls this on every render and holds the frames while a runner runs, so a
 * drag into angles not traced yet would stall the wing. A live frame traces the few lines a new angle needs itself.
 */
export function prepareTunnel(_data: Record<string, number>, reducedMotion: boolean, at?: () => number): WarmRunner | undefined {
  if (performance.now() - drewAt < LIVE_MS) return undefined
  const firstAngle = () => (S.own || S.back ? S.a : loopAngle(reducedMotion ? STILL_T : at?.() ?? 0))
  const step = () => {
    const a = firstAngle(), [i0, i1] = fieldsOf(a)
    if (warmField(i0) || warmField(i1)) return true
    wingDots(a)
    return false
  }
  const a = firstAngle(), [i0, i1] = fieldsOf(a)
  return hasField(i0) && hasField(i1) && a === wingA && wingLast ? undefined : warmSlices(step)
}

const BOX: [number, number, number, number] = [0, WALL_TOP, TILE.cols, WALL_BOT - WALL_TOP + 1]
export const tunnelControls: Control[] = [
  // min and max follow the value (`recentre`), so every key changes it
  { key: 'aoa', kind: 'slider', orientation: 'vertical', min: 8 - KEY_SPAN, max: 8 + KEY_SPAN, step: 1, box: BOX, label: 'Wing angle: the arrow keys tilt the wing', valueText: v => `${Math.round(keyAngle(v))} degrees` },
  { key: 'puff', kind: 'button', gesture: 'surface', box: BOX, label: 'Wind tunnel: drag up or down to tilt the wing, tap or press Space to puff smoke' },
]
/** The visitor's state, for the checks. */
/** Forget the last live frame (a check's fresh mount). */
export const forgetTunnelDrawn = () => { drewAt = -Infinity }
export const tunnelState = () => ({ own: S.own, drag: S.drag, puffs: [...S.puffs], wait: S.wait, angle: S.a, back: S.back !== null, eddies: eddyDots })

export const physicsTunnel: WidgetPreset = {
  id: 'phys-tunnel', name: 'Wind Tunnel', label: 'WIND TUNNEL', numbered: true, group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, fps: 30,
  controls: tunnelControls, defaults: { aoa: 8, puff: 0 }, playing: tunnelPlaying, prepare: prepareTunnel, layers: tunnelLayers,
  credit: [
    { by: ['NACA'], title: 'Smoke lines over a symmetric airfoil in a smoke tunnel, about 1938 (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Anim_ProfilSym,_smokes.gif', note: 'mechanics: a rake of smoke lines parting at the nose' },
    { by: ['NASA Langley Research Center'], title: 'Wake vortex study with coloured smoke, Wallops Island, 1990 (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Airplane_vortex_edit.jpg', note: 'mood: smoke rolling up into vortices' },
  ],
}
