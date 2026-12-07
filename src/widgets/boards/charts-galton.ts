/**
 * CHARTS · GALTON (#531): a Galton board, a chart that draws itself from falling balls. Geometry and motion are
 * `./charts-galton-model.ts`, a run and its scene `./charts-galton-run.ts`, the drawing `./charts-galton-draw.ts`.
 *
 * Nobody playing: the attract loop (`PERIOD` s, a pure function of t, so goldens hold) drops a ball every 150 ms, 260
 * in a run, holds the full bell, then the bins tip out and it starts again. Every 40th ball is the red one. The loop
 * starts 26 s in, so the first look is a bell well on its way.
 * Play: a tap drops a red ball (its path lights the pegs it touches, then its bin's count flashes); a hold pours; a
 * sideways drag tilts the board, so the odds of a right turn move and the bell's curve moves with them. Hover or tap a
 * bin to read its count. Keys: Enter on the board drops, a held Space pours, the arrows on the tilt control tilt,
 * the arrows on the bins pick one. The drip keeps going while you play; 15 s after the last input, the run in progress
 * finishes and the attract loop takes over from an empty board.
 * Reduced motion: the finished bell as a still. A drop runs the host's clock (`playing`, #495) until its ball lands.
 * A pure draw (`pureDraw`: `describe()` for the card's name, an export, X-ray, a bench, the goldens) is not the card
 * on screen: it draws the attract loop as a pure function of t and the data, and leaves the visitor's game alone.
 * The live game is card state on the main thread: in the sampling worker the card throws, so the host samples it on
 * the main thread (like LOCK-ON).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { nearestIndex } from '../../engine/charts/readout'
import { TILE, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { ui } from '../dot-controls'
import { style } from './charts-kit'
import { BINS, DRIP, HOLD, RUN, TIP, binX, oddsOf, pathOf } from './charts-galton-model'
import { FLASH, PERIOD, TIP_AT, addDrop, attractRun, emptyRun, landsAt, runFull, sceneAt, settledAt, type Run, type Scene } from './charts-galton-run'
import { LOWER, UPPER, drawGalton } from './charts-galton-draw'

/** Where the attract loop starts (s into a run), the reduced-motion still (the bell complete), and the seeds it cycles. */
export const START = 26, STILL = TIP_AT - .4, SEEDS = [74, 479, 529, 35]
/** A press held this long pours (s), balls a second while pouring, cells of drag per full tilt, idle until hand-back (s). */
const POUR_AFTER = .35, POUR = .04, DRAG = 60, IDLE_S = 15
const BIN_XS = Array.from({ length: BINS }, (_, k) => binX(k))
const p2 = (tilt: number) => Math.round(oddsOf(tilt) * 100) / 100
const clampTilt = (x: number) => Math.max(-1, Math.min(1, x))

/** The attract loop at board time t, odds p: its run and the run's clock. */
export function attractAt(t: number, p: number, base = -START): { run: Run; now: number } {
  const ph = t - base, r = Math.floor(ph / PERIOD), now = ph - r * PERIOD
  return { run: attractRun(SEEDS[((r % SEEDS.length) + SEEDS.length) % SEEDS.length], p), now }
}

// ── the live game ───────────────────────────────────────────────────────────────────────────────────────────────────
interface Touch { x0: number; t0: number; tDown: number; seen: number; moved: number; lx: number; base: number; pour: boolean }
type Mode = 'attract' | 'play'
const S = {
  mode: 'attract' as Mode, base: -START, lastT: 0, inputT: 0, wait: 0, run: emptyRun(), seed: 100, n: 0, drip: 0, pourNext: 0, busy: -Infinity,
  drag: 0, touches: new Map<number | string, Touch>(), taps: new Set<string>(), key: null as null | { t0: number; pour: boolean }, held: false,
  p: .5, tilt: 0, bin: 6, pickT: -Infinity, behind: false,
}
/** Back to the attract loop (tests, a restarted clock). */
export function resetGalton() {
  Object.assign(S, { mode: 'attract', base: -START, lastT: 0, inputT: 0, wait: 0, run: emptyRun(), seed: 100, n: 0, drip: 0, pourNext: 0, busy: -Infinity, drag: 0, key: null, held: false, p: .5, tilt: 0, bin: 6, pickT: -Infinity, behind: false })
  S.touches.clear(); S.taps.clear()
}
export const galtonMode = (): Mode => S.mode
export const galtonState = () => ({ mode: S.mode, drops: S.run.drops.length, red: S.run.drops.filter(d => d.red).length, tipAt: S.run.tipAt, drag: S.drag, p: S.p })
/** Under reduced motion the host runs the clock while a dropped ball is under way (#495). */
export const galtonPlaying = () => S.mode === 'play' && (S.wait > 0 || S.lastT < S.busy || S.touches.size > 0 || !!S.key)

/** Take over from the attract loop at board time t: the balls it has dropped so far stay, on the same schedule. */
function start(t: number, at: { run: Run; now: number }) {
  const run = emptyRun(), off = t - at.now
  if (at.now < TIP_AT) for (const d of at.run.drops) if (d.t0 <= at.now) addDrop(run, d.t0 + off, d.bits, d.red)
  Object.assign(S, { mode: 'play', run, lastT: t, inputT: t, seed: 100, n: run.drops.length, drip: off + run.drops.length * DRIP, busy: -Infinity })
  if (at.now >= TIP_AT) S.drip = t + .3
}
function drop(t: number, red: boolean, rm: boolean) {
  const run = S.run
  if (!rm && (runFull(run) || t >= run.tipAt)) return
  let d = addDrop(run, t, pathOf(S.p, S.seed, S.n++), red)
  // reduced motion has no tip: a ball bound for a full bin starts a fresh board
  if (!d && rm) { S.run = emptyRun(); S.seed++; d = addDrop(S.run, t, pathOf(S.p, S.seed, S.n++), red) }
  if (d) S.busy = Math.max(S.busy, landsAt(d) + FLASH)
}
const inside = (b: number[], x: number, y: number) => x >= b[0] && x < b[0] + b[2] && y >= b[1] && y < b[1] + b[3]

/** Pointers and keys this frame: drops, pours and the drag's tilt. Returns whether the visitor did anything. */
function input(ctx: WidgetContext, t: number, clocked: boolean): { acted: boolean; drops: number; pour: boolean } {
  let drops = 0, acted = false, pour = false
  const seen = new Set<number | string>(), keyTilt = ctx.data.tilt ?? 0
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    const s = S.touches.get(p.id)
    if (p.down && !p.up && (s || inside(UPPER, p.x, p.y))) {
      const q = s ?? { x0: p.x, t0: t, tDown: p.tDown, seen: t, moved: 0, lx: p.x, base: S.drag, pour: false }
      if (!s) { S.touches.set(p.id, q); acted = true }
      q.seen = t
      q.moved += Math.abs(p.x - q.lx); q.lx = p.x
      // a sideways drag tilts the board; past an end it rebases, so turning back tilts at once
      if (q.moved > 2) { const want = q.base + (p.x - q.x0) / DRAG; S.drag = clampTilt(keyTilt + want) - keyTilt; q.base += S.drag - want; acted = true }
      else if (clocked && t - q.t0 >= POUR_AFTER) q.pour = true
      pour ||= q.pour
      continue
    }
    const key = `${p.id}:${p.tDown}`
    if (s) { if (s.moved <= 2 && !s.pour) drops++; S.touches.delete(p.id); S.taps.add(key); acted = true }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && inside(UPPER, p.x, p.y)) { drops++; S.taps.add(key); acted = true }
  }
  // A touch missing from a frame. On a clocked frame it is no lift (a real lift arrives as `up`); a frame drawn without
  // pointers (the X-ray overlay) leaves it, and only one unseen for a second (the card unmounted mid-press) goes,
  // without a drop. On a still, which samples only on a change, a touch gone without a frame of its lift is a tap, once
  for (const [id, s] of S.touches) {
    if (seen.has(id)) continue
    const fresh = t - s.seen <= 1 && t >= s.seen
    if (clocked && fresh) continue
    if (!clocked && fresh && s.moved <= 2 && !s.pour) { drops++; acted = true }
    S.touches.delete(id); S.taps.add(`${id}:${s.tDown}`)
  }
  if (S.taps.size > 32) S.taps.clear()
  // Enter (a short press) drops, a held Space pours. A pointer's press sets the same value, so only a key counts here
  const on = (ctx.data.drop ?? 0) >= .5, byKey = !(ctx.pointers ?? []).some(p => p.down && !p.up)
  if (on && !S.held && byKey && (!clocked || ctx.focus === 'drop')) { S.key = { t0: t, pour: false }; acted = true }
  if (S.key) {
    if (on && clocked && t - S.key.t0 >= POUR_AFTER) S.key.pour = true
    if (!on || !clocked) { if (!S.key.pour) drops++; S.key = null }
    else pour ||= S.key.pour
  }
  S.held = on
  if (keyTilt !== S.tilt) { S.tilt = keyTilt; acted = true }
  return { acted, drops, pour }
}

function step(t: number, r: { drops: number; pour: boolean }, rm: boolean) {
  for (let i = 0; i < r.drops; i++) drop(t, true, rm)
  // a pour takes over from the drip (two schedules at once would put balls on top of each other)
  if (r.pour) {
    if (S.pourNext < t - .2) S.pourNext = t
    for (; S.pourNext <= t; S.pourNext += POUR) drop(S.pourNext, false, rm)
    S.drip = S.pourNext + DRIP; S.busy = Math.max(S.busy, t + 2)
  }
  if (rm) return
  for (; S.drip <= t && !runFull(S.run); S.drip += DRIP) drop(S.drip, false, false)
  if (runFull(S.run) && S.run.tipAt === Infinity) S.run.tipAt = Math.max(t, settledAt(S.run)) + HOLD
  if (t >= S.run.tipAt + TIP + .4) {
    // the run is over: an idle board goes back to the attract loop from its start, else a fresh run
    if (t - S.inputT > IDLE_S) { Object.assign(S, { mode: 'attract', base: t, drag: 0 }); return }
    Object.assign(S, { run: emptyRun(), seed: S.seed + 1, n: 0, drip: t + .2 })
  }
}

// ── a frame ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function frame(ctx: WidgetContext): Layer[] {
  if (IN_WORKER) throw new Error('the GALTON card keeps its live board on the main thread')
  const t = ctx.t, rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing
  // a probe: the attract loop from its start at the data's tilt, nothing read from or written to the live game
  if (pureDraw(ctx)) { const p = p2(clampTilt(ctx.data.tilt ?? 0)); return paint(ctx, sceneOf(clocked ? attractAt(t, p) : attractAt(STILL, p, 0)), clocked ? t : 0, !clocked, true) }
  const tilt = clampTilt((ctx.data.tilt ?? 0) + S.drag), p = p2(tilt)
  if (!clocked) {
    // a still: no clock. A drop waits for the host's clock, which `playing` starts
    const r = input(ctx, t, false)
    if (r.drops > 0) {
      if (S.mode !== 'play') start(S.lastT, attractAt(STILL, S.p, 0))
      S.wait += r.drops; S.inputT = S.lastT
    }
    S.p = p2(clampTilt((ctx.data.tilt ?? 0) + S.drag))
    return paint(ctx, S.mode === 'play' ? sceneAt(S.run, S.lastT) : sceneOf(attractAt(STILL, S.p, 0)), S.lastT, true)
  }
  // t = 0 while the clock runs is a probe (a form switch): draw, change nothing
  if (t === 0 && S.lastT > .5) return paint(ctx, S.mode === 'play' ? sceneAt(S.run, S.lastT) : sceneOf(attractAt(0, S.p, S.base)), 0, rm)
  // a frame behind the board's clock (the X-ray inspector draws at a time it refreshes once a second) only draws; two in a
  // row well behind mean the clock went back (a scrub, a restart), and the board starts over
  if (t < S.lastT) {
    if (!S.behind || t >= S.lastT - .5) { S.behind = true; return S.mode === 'play' ? paint(ctx, sceneAt(S.run, S.lastT), S.lastT, rm) : paint(ctx, sceneOf(attractAt(t, S.p, S.base)), t, rm) }
    resetGalton()
  }
  S.behind = false
  if (S.wait > 0) {
    // the first clocked frame after a drop from a still: the run's clock moves to the host's, and the balls fall now
    const off = t - S.lastT
    for (const d of S.run.drops) d.t0 += off
    const n = S.wait
    S.wait = 0; S.lastT = t
    for (let i = 0; i < n; i++) drop(t, true, rm)
  }
  if (S.mode === 'attract') {
    const at = attractAt(t, S.p, S.base), r = input(ctx, t, true)
    if (!r.acted) { S.lastT = t; S.p = p; return paint(ctx, sceneOf(at), t, rm) }
    start(t, at)
    S.p = p
    step(t, r, rm)
    return paint(ctx, sceneAt(S.run, t), t, rm)
  }
  const r = input(ctx, t, true)
  S.lastT = t; S.p = p
  if (r.acted || r.pour) S.inputT = t
  step(t, r, rm)
  // step() may have handed the board back to the attract loop
  if (galtonMode() === 'attract') return paint(ctx, sceneOf(attractAt(t, S.p, S.base)), t, rm)
  return paint(ctx, sceneAt(S.run, t), t, rm)
}
const sceneOf = (a: { run: Run; now: number }) => sceneAt(a.run, a.now)

/** The picked bin: under a hovering pointer, or the bins control's own while it has focus or was just set. */
function pick(ctx: WidgetContext, t: number, probe: boolean): number {
  const h = (ctx.pointers ?? []).find(p => !p.up && p.inside && inside(LOWER, p.x, p.y))
  if (h) return nearestIndex(BIN_XS, h.x)
  const b = Math.max(0, Math.min(BINS - 1, Math.round(ctx.data.bin ?? 6)))
  if (probe) return ctx.focus === 'bin' ? b : -1
  if (b !== S.bin) { S.bin = b; S.pickT = t }
  return ctx.focus === 'bin' || ctx.pressed === 'bin' || t - S.pickT < 4 ? b : -1
}
function paint(ctx: WidgetContext, s: Scene, t: number, still: boolean, probe = false): Layer[] {
  const tilt = clampTilt((ctx.data.tilt ?? 0) + (probe ? 0 : S.drag))
  return drawGalton({
    ...s, p: p2(tilt), tilt, pick: pick(ctx, t, probe), clock: still ? 0 : t,
    focus: { drop: ui(ctx, 'drop').focus, tilt: ui(ctx, 'tilt').focus, bin: ui(ctx, 'bin').focus },
  })
}

const pct = (v: number) => `${Math.round(p2(v) * 100)}% right`
const controls: Control[] = [
  { key: 'tilt', kind: 'slider', min: -1, max: 1, step: .1, box: UPPER, label: 'Tilt: the arrow keys lean the board left or right', valueText: v => pct(v) },
  { key: 'bin', kind: 'slider', min: 0, max: BINS - 1, step: 1, box: LOWER, map: x => nearestIndex(BIN_XS, x), label: 'Bins: read a bin’s count', valueText: v => `bin ${Math.round(v) + 1}` },
  { key: 'drop', kind: 'button', gesture: 'surface', box: UPPER, label: 'Galton board: tap or press Enter to drop a ball, hold or hold Space to pour, drag sideways to tilt' },
]

export const chartGalton: WidgetPreset = {
  id: 'chart-galton', name: 'Galton Board', label: 'GALTON', group: 'chart', chrome: 'dots', grid: TILE, style, animated: true, fps: 30,
  defaults: { tilt: 0, bin: 6, drop: 0 }, controls,
  layers: frame,
  playing: galtonPlaying,
  credit: { by: ['Francis Galton'], title: 'Quincunx diagram (1889)', source: 'https://commons.wikimedia.org/wiki/File:Quincunx_(Galton_Box)_-_Galton_1889_diagram.png', note: 'the mechanics: a funnel, rows of pins and bins that build a bell' },
}
export { RUN }
