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
import { minGap } from '../sites'
import {
  A_MAX, A_MIN, RAKE_X, SEEDS, SPEED, STEP, STALL_AT, along, bubbleAt, eddiesAt, fieldAt, lift, outline, stallOf, swirl, type Eddy,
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
  lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [] as number[], wait: false, held: false, lastKeys: NaN,
  touches: new Map<number | string, Touch>(), taps: new Set<string>(), hist: [] as [number, number][], back: null as null | { t: number; a: number },
}
export function resetTunnel() {
  Object.assign(S, { lastT: -Infinity, own: false, drag: 0, inputT: 0, puffs: [], wait: false, held: false, lastKeys: NaN, hist: [], back: null })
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
  if (clocked) {
    // t = 0 while the clock runs is a probe (a form switch): leave the visitor's state alone
    if (!(t === 0 && S.lastT > .5)) {
      if (!rm && t < S.lastT - .5) resetTunnel()
      if (S.wait) { S.wait = false; puff(t, true) }
      S.lastT = t
    }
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
        if (s.base === null) s.base = S.drag + (p.y - s.y0) * PER_CELL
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

// ── the wing on a 2-cell lattice ────────────────────────────────────────────────────────────────────────────────────
const WL = 2, WC = TILE.cols / WL, WR = TILE.rows / WL
const wingVal = new Float32Array(WC * WR), wingTone = new Uint8Array(WC * WR), inWing = new Uint8Array(TILE.cols * TILE.rows)
/** Fills the wing at angle a: card cells inside (`inWing`), lattice dots lit by coverage, the rim brighter. */
function wingRaster(a: number): void {
  const poly = outline(a, 96)
  inWing.fill(0); wingVal.fill(0); wingTone.fill(0)
  let y0 = Infinity, y1 = -Infinity
  for (const [, y] of poly) { y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  const xs: number[] = []
  for (let r = Math.max(0, Math.floor(y0)); r <= Math.min(TILE.rows - 1, Math.ceil(y1)); r++) {
    xs.length = 0
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j]
      if ((yi > r) !== (yj > r)) xs.push(xi + ((r - yi) * (xj - xi)) / (yj - yi))
    }
    xs.sort((p, q) => p - q)
    for (let q = 0; q + 1 < xs.length; q += 2) for (let c = Math.max(0, Math.ceil(xs[q])); c <= Math.min(TILE.cols - 1, Math.floor(xs[q + 1])); c++) inWing[r * TILE.cols + c] = 1
  }
  for (let r = 0; r < WR; r++) for (let c = 0; c < WC; c++) {
    let n = 0
    for (let dy = 0; dy < WL; dy++) for (let dx = 0; dx < WL; dx++) n += inWing[(r * WL + dy) * TILE.cols + c * WL + dx]
    if (n >= 2) wingVal[r * WC + c] = 1
  }
  for (let r = 1; r < WR - 1; r++) for (let c = 1; c < WC - 1; c++) {
    const i = r * WC + c
    if (wingVal[i] && (!wingVal[i - 1] || !wingVal[i + 1] || !wingVal[i - WC] || !wingVal[i + WC])) wingTone[i] = 1
  }
}
/** True when a dot of radius r at (x, y) would touch the wing. */
function nearWing(x: number, y: number, r: number): boolean {
  const c0 = Math.max(0, Math.floor(x - r)), c1 = Math.min(TILE.cols - 1, Math.ceil(x + r)), r0 = Math.max(0, Math.floor(y - r)), r1 = Math.min(TILE.rows - 1, Math.ceil(y + r))
  for (let row = r0; row <= r1; row++) for (let c = c0; c <= c1; c++) if (inWing[row * TILE.cols + c] && (c - x) ** 2 + (row - y) ** 2 <= r * r) return true
  return false
}
const wingField: Field = (u, v) => wingVal[Math.round(v * (WR - 1)) * WC + Math.round(u * (WC - 1))]
const WING_TONES: Tone[] = ['mid', 'idle']
const wingToneOf = (_: number, u: number, v: number): Tone => WING_TONES[wingTone[Math.round(v * (WR - 1)) * WC + Math.round(u * (WC - 1))]]

// ── smoke ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A smoke dot every `GAP` cells of free stream; sizes in card dots. */
const GAP = 3.5, DT = GAP / SPEED, SIZE = 2.6, PUFF_SIZE = 3.2
interface Dot { x: number; y: number; size: number; tone: Tone }
const p0 = new Float64Array(2), p1 = new Float64Array(2), sw = new Float64Array(2)
function inPuff(e: number, t: number, visitor: number[]): boolean {
  const le = mod(e, LOOP)
  for (const p of PUFFS) if (le >= p && le < p + PUFF) return true
  for (const p of visitor) if (e >= p && e < p + PUFF && t - p < CROSS) return true
  return false
}
function smoke(a: number, t: number, still: boolean, es: Eddy[], out: Dot[]) {
  const i0 = Math.floor(a / STEP), k = a / STEP - i0, F0 = fieldAt(i0), F1 = fieldAt(Math.min(i0 + 1, Math.round(A_MAX / STEP))), b = bubbleAt(a, F0.tail)
  const ph = mod(t, DT), n0 = Math.round((t - ph) / DT)
  SEEDS.forEach((_, li) => {
    const L0 = F0.lines[li], L1 = F1.lines[li]
    let h0 = 0, h1 = 0
    for (let j = 0; ; j++) {
      const age = ph + j * DT
      if (age > L0.t[L0.n - 1] && age > L1.t[L1.n - 1]) break
      h0 = along(L0, age, p0, h0); h1 = along(L1, age, p1, h1)
      let x: number, y: number
      if (Number.isNaN(p0[0])) { if (Number.isNaN(p1[0])) continue; x = p1[0]; y = p1[1] }
      else if (Number.isNaN(p1[0])) { x = p0[0]; y = p0[1] }
      else { x = p0[0] + (p1[0] - p0[0]) * k; y = p0[1] + (p1[1] - p0[1]) * k }
      if (x > 146) continue
      y = lift(b, x, y)
      swirl(es, x, y, sw); x = sw[0]; y = sw[1]
      if (x < RAKE_X - .5 || x > 146 || y < 11 || y > 131) continue
      const n = n0 - j, puffed = inPuff(t - age, t, still ? [] : S.puffs)
      // smoke thins as it goes: a little smaller downstream, and grainy (each dot its own size)
      const size = puffed ? PUFF_SIZE : SIZE + (hash01(n, li, 3) - .5) * .5 - .4 * smoothstep(60, 140, x)
      if (nearWing(x, y, size * .5 + 1)) continue
      out.push({ x, y, size, tone: puffed ? 'value' : 'idle' })
    }
  })
  return b
}
/** An eddy's rolled-up smoke: a spiral of dots turning with the eddy. */
function eddyDots(e: Eddy, out: Dot[]) {
  const turns = 1.25 * Math.min(1, .4 + e.age), TH = turns * Math.PI * 2, spin = e.spin * e.age * 4.2
  let th = .9, last: Pt | null = null
  while (th < TH) {
    const r = e.r * (.22 + .78 * (th / TH)), ang = spin + e.spin * th
    const x = e.x + r * Math.cos(ang), y = e.y + r * Math.sin(ang)
    if (!last || Math.hypot(x - last[0], y - last[1]) >= 3.3) {
      if (x < 146 && y > 11 && y < 131 && !nearWing(x, y, 2.2)) out.push({ x, y, size: 2.6 * Math.min(1, .5 + e.strength), tone: th > TH * .55 ? 'idle' : 'value' })
      last = [x, y]
    }
    th += .08
  }
}
/** Dots as site layers grouped by tone and snapped size; no two closer than 2.4 cells (earlier ones kept). */
function dotLayers(dots: Dot[]): Layer[] {
  const pts = dots.map((d): Pt => [d.x, d.y]), kept = new Set(minGap(pts, 2.4)), groups = new Map<string, { pts: Pt[]; size: number; tone: Tone }>()
  dots.forEach((d, i) => {
    if (!kept.has(pts[i])) return
    const size = Math.round(d.size / .2) * .2, key = `${d.tone}|${size}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { pts: [], size, tone: d.tone }))
    g.pts.push(pts[i])
  })
  return [...groups.values()].map(g => ({ field: () => 1, sites: g.pts, size: +g.size.toFixed(2), tone: g.tone }))
}

// ── the tunnel ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The walls (rows), the rake's nozzles and its manifold. */
const WALL_TOP = 11, WALL_BOT = 131, FOOT = 136
const WALLS: Pt[] = [], NOZZLES: Pt[] = SEEDS.map((y): Pt => [RAKE_X - 3, y]), MANIFOLD: Pt[] = []
for (let x = 1; x <= 143; x += 3) WALLS.push([x, WALL_TOP], [x, WALL_BOT])
for (let y = SEEDS[0]; y <= SEEDS[SEEDS.length - 1]; y += 3) MANIFOLD.push([1, y])
const deg = (a: number) => `${Math.round(a)}°`

export function tunnelLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, a = input(ctx, still), t = still ? STILL_T : ctx.t
  wingRaster(a)
  const i0 = Math.floor(a / STEP), b0 = bubbleAt(a, fieldAt(i0).tail)
  const es = eddiesAt(b0, t, tb => stallAt(tb, still))
  const dots: Dot[] = []
  for (const e of es) eddyDots(e, dots)
  smoke(a, t, still, es, dots)
  const stalled = a >= STALL_AT, clock = ctx.reducedMotion ? 0 : ctx.t
  return [
    layer(T.dots(WALLS, 1.1), 'faint'),
    layer(T.dots(MANIFOLD, 1.2), 'mid'), layer(T.dots(NOZZLES, 2.2), 'idle'),
    { field: wingField, lattice: WL, origin: [0, 0], toneOf: wingToneOf },
    ...dotLayers(dots),
    layer(T.text(`AOA ${deg(a)}`, 0, FOOT), stalled ? 'active' : 'idle'),
    ...(stalled ? [layer(T.text('STALL', 50, FOOT), 'active')] : []),
    ...(S.own ? [] : [caption('TILT', TILE.cols - 1, FOOT)]),
    // focus: the angle's ring round its readout, the rake's round the nozzles
    ...(ctx.focus === 'aoa' ? [marching(rr(-1, FOOT - 2, 44, 11, 4), clock, 0)] : []),
    ...(ctx.focus === 'puff' ? [marching(rr(-1, SEEDS[0] - 4, 8, SEEDS[SEEDS.length - 1] - SEEDS[0] + 8, 3), clock, 0)] : []),
  ]
}

const BOX: [number, number, number, number] = [0, WALL_TOP, TILE.cols, WALL_BOT - WALL_TOP + 1]
export const tunnelControls: Control[] = [
  { key: 'aoa', kind: 'slider', orientation: 'vertical', min: A_MIN, max: A_MAX, step: 1, box: BOX, label: 'Wing angle: the arrow keys tilt the wing', valueText: v => `${Math.round(v)} degrees` },
  { key: 'puff', kind: 'button', gesture: 'surface', box: BOX, label: 'Wind tunnel: drag up or down to tilt the wing, tap or press Space to puff smoke' },
]
/** The visitor's state, for the checks. */
export const tunnelState = () => ({ own: S.own, drag: S.drag, puffs: [...S.puffs], wait: S.wait })

export const physicsTunnel: WidgetPreset = {
  id: 'phys-tunnel', name: 'Wind Tunnel', label: 'WIND TUNNEL', numbered: true, group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true, fps: 30,
  controls: tunnelControls, defaults: { aoa: 8, puff: 0 }, playing: tunnelPlaying, layers: tunnelLayers,
}
