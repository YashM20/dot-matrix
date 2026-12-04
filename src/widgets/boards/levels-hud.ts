/**
 * LEVELS · LOCK-ON (#462): a pilot's eye looking straight down on a halftone city, with a targeting HUD.
 *
 * The machine hovers and looks down through its round camera eye. The city drifts and turns under it (the compass on
 * the ring turns with it, the radar beam sweeps the rim) and drones cross the view. The corners hold the readouts:
 * the heading (top left), the selected target's type, range and bitmap (top right), the energy steps (bottom left),
 * and the lock word, its three clicks and how long the lock has held (bottom right). The one red: the locked
 * target's brackets, only while the lock holds.
 *
 * Nobody playing: an attract loop (`LOOP` s, a pure function of t, so goldens hold): every 6 s the autopilot swings the
 * reticle onto the next drone, the brackets close in three clicks, LOCK holds, then it fires a dot burst.
 * Play: the pointer steers the reticle on a spring (a hover too, once playing); hold on a drone to lock and release to
 * fire; a quick tap marks the drone nearest the tap and the lock runs by itself, then the next tap fires. Keys: on
 * the board the aim pad takes the arrows and LOCK takes Space or Enter; the card page adds held keys (W A S D, Up and
 * Down steer, Space holds the lock). A shot costs two energy steps; they charge back over time. 15 s without input
 * hands the card back to the attract loop. Under reduced motion the card holds one locked still until a press starts
 * play, and then declares `playing` so the host runs its clock (#495), like CREST.
 * The live game is card state on the main thread with the input: in the sampling worker the card throws, so the host
 * samples it on the main thread (like CREST).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { smoothstep } from '../../engine/math'
import { TILE, layer, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { reducedMotion } from '../../site/motion'
import type { CityView } from './levels-hud-city'
import { EYE, SHADOW, brackets, burst, energyCorner, eyeLayer, headingCorner, lockCorner, reticle, ringLayers, targetCorner, targetLayers, type Target } from './levels-hud-draw'

/** The attract loop (s), one target's cycle in it, and the reduced-motion still (mid-lock in the first cycle). */
export const LOOP = 24, CYCLE = 6, STILL_T = 3.8
/** Attract timing inside a cycle (s): the reticle swings in, three clicks, LOCK, fire, burst. */
const SWING = 1.4, CLICK0 = 1.6, AT_CLICK = .5, FIRE = 4.6, BURST = .6
/** Play timing (s): one click, the lock after three, how long a marked lock waits, and when a shot drone returns. */
const CLICK = .3, LOCK_AT = 4 * CLICK, MARK_WAIT = 5, RESPAWN = 2.5, IDLE_S = 15, TAP_S = .3
/** Bracket half-sizes per click (0 = acquired, 3 = locked). */
const HALF = [24, 20, 16, 13]
const W = (TAU: number, t: number, p: number) => Math.sin((Math.PI * 2 * t) / TAU + p)

/** The eye's height and texels per card cell. North stays up, so the blocks sit square on the lattice. */
const SCALE = 1, ALT = 150
/** Where the eye is at t: a slow circle over the map (seamless over the loop), stepped to whole lattice sites. */
export function viewAt(t: number): CityView {
  const a = (Math.PI * 2 * t) / LOOP, step = 2 * SCALE
  const x = 100 + 36 * Math.sin(a), y = 140 + 36 * Math.cos(a)
  return { x: Math.round(x / step) * step, y: Math.round(y / step) * step, yaw: 0, scale: SCALE, alt: ALT }
}
/** The heading the machine flies at t (degrees, 0 = north): along its circle. */
export const headingAt = (t: number) => ((((-360 * t) / LOOP + 90) % 360) + 360) % 360
/** The three drones' paths in card cells (all periods divide the loop). */
export function targetAt(i: number, t: number): Target {
  if (i === 1) { const a = (Math.PI * 2 * t) / 12 + 2; return { kind: 'wing', x: EYE.x + 30 * Math.sin(a), y: EYE.y - 30 * Math.cos(a), a: a + Math.PI / 2 } }
  if (i === 0) return { kind: 'quad', x: EYE.x + 22 * W(12, t, 0) - 6, y: EYE.y + 16 * W(8, t, 1) - 8, a: 0 }
  return { kind: 'quad', x: EYE.x + 18 * W(24, t, 3) + 8, y: EYE.y + 20 * W(6, t, .5) + 10, a: 0 }
}
const ORDER = [0, 1, 2, 1]
/** The radar beam's angle at t: one turn every 3 s. */
const sweepAt = (t: number) => ((Math.PI * 2 * t) / 3) % (Math.PI * 2)

interface Frame { view: CityView; heading: number; sweep: number; targets: (Target | null)[]; rx: number; ry: number; sel: number; clicks: number; locked: boolean; held: number | null; word: string; energy: number; burst: { x: number; y: number; u: number } | null }

/** The attract frame at t: a pure function of t mod the loop. */
export function attractFrame(t: number): Frame {
  const lt = ((t % LOOP) + LOOP) % LOOP, c = Math.floor(lt / CYCLE), p = lt - c * CYCLE, cur = ORDER[c], prev = ORDER[(c + 3) % 4]
  const targets = [0, 1, 2].map(i => (i === cur && p >= FIRE ? null : targetAt(i, t)))
  const from = targetAt(prev, t - p), to = targetAt(cur, t), k = smoothstep(0, SWING, p)
  const g = p < FIRE ? to : targetAt(cur, t - (p - FIRE))
  const rx = from.x + (g.x - from.x) * k, ry = from.y + (g.y - from.y) * k
  const clicks = p < CLICK0 ? 0 : Math.min(3, 1 + Math.floor((p - CLICK0) / AT_CLICK)), lockAt = CLICK0 + 3 * AT_CLICK
  const locked = p >= lockAt && p < FIRE
  const bu = p >= FIRE && p < FIRE + BURST ? { x: g.x, y: g.y, u: (p - FIRE) / BURST } : null
  return {
    view: viewAt(t), heading: headingAt(t), sweep: sweepAt(t), targets, rx, ry, sel: p >= SWING && p < FIRE ? cur : -1, clicks: p >= SWING && p < FIRE ? clicks : 0, locked,
    held: locked ? p - lockAt : null, word: locked ? 'LOCK' : bu ? 'FIRE' : p >= SWING ? 'AIM' : 'SCAN',
    energy: p >= FIRE ? 3 + Math.min(2, Math.floor((p - FIRE) / .6)) : 5, burst: bu,
  }
}

// ── the live game ───────────────────────────────────────────────────────────────────────────────────────────────────
type Mode = 'attract' | 'play'
const S = {
  mode: 'attract' as Mode, lastT: 0, inputT: 0, wait: false, rx: EYE.x as number, ry: EYE.y as number, vx: 0, vy: 0, ax: EYE.x as number, ay: EYE.y as number,
  sel: -1, prog: 0, marked: false, lockT: -1, holding: false, holdT: 0, dead: [-1, -1, -1], bu: null as null | { x: number; y: number; t: number },
  energy: 5, charge: 0, low: 0, lastAim: [NaN, NaN] as [number, number], pressedStill: false,
}
/** Back to the attract loop (tests, a restarted clock). */
export function resetLock() {
  Object.assign(S, { mode: 'attract', lastT: 0, inputT: 0, wait: false, vx: 0, vy: 0, sel: -1, prog: 0, marked: false, lockT: -1, holding: false, holdT: 0, dead: [-1, -1, -1], bu: null, energy: 5, charge: 0, low: 0, lastAim: [NaN, NaN], pressedStill: false })
}
export const lockMode = (): Mode => S.mode
export const lockPlaying = () => S.mode === 'play'
export const lockState = () => ({ sel: S.sel, prog: S.prog, energy: S.energy, rx: S.rx, ry: S.ry, marked: S.marked, dead: [...S.dead] })

/** The aim pad's box (the eye) and the LOCK button's box (the bottom right corner), card cells. */
const PAD: [number, number, number, number] = [22, 22, 100, 96], BTN: [number, number, number, number] = [112, 118, 32, 26]
const on = (d: Record<string, number>, k: string) => (d[k] ?? 0) >= .5
const live = (t: number) => [0, 1, 2].map(i => (S.dead[i] > t ? null : targetAt(i, t)))
function nearest(ts: (Target | null)[], x: number, y: number, within: number) {
  let best = -1, bd = within
  ts.forEach((g, i) => { if (g) { const d = Math.hypot(g.x - x, g.y - y); if (d < bd) { bd = d; best = i } } })
  return best
}

/** What the visitor does this frame: where the aim is, and whether the lock is held. */
function read(ctx: WidgetContext, dt: number) {
  const d = ctx.data, ptrs = (ctx.pointers ?? []).filter(p => !p.up && p.inside && Math.hypot(p.x - EYE.x, p.y - EYE.y) < EYE.outer)
  const down = ptrs.find(p => p.down), hover = ptrs[0]
  const aim: [number, number] = [d.aim ?? .5, d.aimY ?? .5], moved = aim[0] !== S.lastAim[0] || aim[1] !== S.lastAim[1]
  const first = Number.isNaN(S.lastAim[0])
  S.lastAim = aim
  const kx = (on(d, 'kright') ? 1 : 0) - (on(d, 'kleft') ? 1 : 0), ky = (on(d, 'kdown') ? 1 : 0) - (on(d, 'kup') ? 1 : 0)
  const hold = !!down || ctx.pressed === 'aim' || on(d, 'lock') || on(d, 'klock')
  const acted = hold || kx !== 0 || ky !== 0 || (moved && !first)
  return { down, hover, aim, moved: moved && !first, kx, ky, hold, acted, dt }
}

function step(ctx: WidgetContext, t: number, dt: number) {
  const r = read(ctx, dt)
  if (r.acted) S.inputT = t
  // the aim point: a pointer (pressed or hovering), the pad's value from the board's arrows, or the held keys
  if (r.down || r.hover) { const p = r.down ?? r.hover!; S.ax = p.x; S.ay = p.y }
  else if (r.moved) { S.ax = PAD[0] + r.aim[0] * PAD[2]; S.ay = PAD[1] + (1 - r.aim[1]) * PAD[3] }
  S.ax += r.kx * 70 * dt; S.ay += r.ky * 70 * dt
  const da = Math.hypot(S.ax - EYE.x, S.ay - EYE.y), lim = EYE.r - 4
  if (da > lim) { S.ax = EYE.x + ((S.ax - EYE.x) * lim) / da; S.ay = EYE.y + ((S.ay - EYE.y) * lim) / da }
  const ts = live(t)
  // a marked drone pulls the reticle onto itself
  if (S.marked && S.sel >= 0 && ts[S.sel]) { S.ax = ts[S.sel]!.x; S.ay = ts[S.sel]!.y }
  // the reticle follows on a critically damped spring
  for (let left = dt; left > 1e-6; left -= .01) {
    const h = Math.min(.01, left), w = 16
    S.vx += (w * w * (S.ax - S.rx) - 2 * w * S.vx) * h; S.vy += (w * w * (S.ay - S.ry) - 2 * w * S.vy) * h
    S.rx += S.vx * h; S.ry += S.vy * h
  }
  if (S.sel >= 0 && !ts[S.sel]) { S.sel = -1; S.prog = 0; S.marked = false }
  const press = r.hold && !S.holding, release = !r.hold && S.holding
  if (press) { S.holdT = t; if (S.marked && S.prog < LOCK_AT) S.marked = false }
  if (r.hold) {
    const near = nearest(ts, S.rx, S.ry, 22)
    if (!S.marked && near !== S.sel) { S.sel = near; S.prog = 0 }
    const g = S.sel >= 0 ? ts[S.sel] : null
    if (g && Math.hypot(g.x - S.rx, g.y - S.ry) < 14) S.prog += dt
    else if (!S.marked) S.prog = 0
  } else if (S.marked) S.prog += dt
  else if (!release) { S.sel = nearest(ts, S.rx, S.ry, 22); S.prog = 0 }
  if (release) {
    if (S.sel >= 0 && S.prog >= LOCK_AT) fire(t, ts)
    else if (t - S.holdT < TAP_S) { const m = nearest(ts, S.ax, S.ay, 200); if (m >= 0) { S.sel = m; S.marked = true; S.prog = 0 } }
    else { S.prog = 0 }
  }
  if (S.marked && S.prog > LOCK_AT + MARK_WAIT) { S.marked = false; S.prog = 0 }
  S.holding = r.hold
  // energy charges back a step every 1.5 s
  S.charge += dt
  if (S.energy >= 5) S.charge = 0
  else if (S.charge >= 1.5) { S.energy++; S.charge = 0 }
}
function fire(t: number, ts: (Target | null)[]) {
  const g = ts[S.sel]
  if (!g) return
  if (S.energy < 2) { S.low = t; S.prog = 0; S.marked = false; return }
  S.energy -= 2; S.charge = 0
  S.bu = { x: g.x, y: g.y, t }; S.dead[S.sel] = t + RESPAWN; S.sel = -1; S.prog = 0; S.marked = false
}
function playFrame(t: number): Frame {
  const clicks = S.sel < 0 ? 0 : Math.min(3, Math.floor(S.prog / CLICK)), locked = S.sel >= 0 && S.prog >= LOCK_AT
  const bu = S.bu && t - S.bu.t < BURST && t >= S.bu.t ? { x: S.bu.x, y: S.bu.y, u: (t - S.bu.t) / BURST } : null
  const word = locked ? 'LOCK' : bu ? 'FIRE' : t - S.low < 1.2 ? 'LOW' : S.sel >= 0 && (S.holding || S.marked) ? 'AIM' : 'SCAN'
  return { view: viewAt(t), heading: headingAt(t), sweep: sweepAt(t), targets: live(t), rx: S.rx, ry: S.ry, sel: S.sel, clicks, locked, held: locked ? S.prog - LOCK_AT : null, word, energy: S.energy, burst: bu }
}
function start(t: number, from: Frame) {
  resetLock()
  Object.assign(S, { mode: 'play', lastT: t, inputT: t, rx: from.rx, ry: from.ry, ax: from.rx, ay: from.ry, energy: from.energy })
}

// ── a frame ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function frame(ctx: WidgetContext): Layer[] {
  if (IN_WORKER) throw new Error('the LOCK-ON card keeps its live game on the main thread')
  const t = ctx.t, rm = !!ctx.reducedMotion || reducedMotion()
  if (ctx.reducedMotion && !ctx.playing) {
    // a still (also every describe()): no clock. A press starts play, which waits for the host's clock
    const r = read(ctx, 0), press = r.hold && !S.pressedStill
    S.pressedStill = r.hold
    if (press && S.mode !== 'play') { start(t, attractFrame(STILL_T)); S.wait = true }
    return draw(S.mode === 'play' ? playFrame(S.lastT) : attractFrame(STILL_T), true)
  }
  if (S.wait) { S.wait = false; S.lastT = S.inputT = t }
  // t = 0 while the clock runs is a probe (a form switch): draw, change nothing
  if (t === 0 && S.lastT > .5) return draw(S.mode === 'play' ? playFrame(S.lastT) : attractFrame(0), rm)
  if (t < S.lastT - .5) resetLock()
  if (S.mode === 'attract') {
    const a = attractFrame(t), r = read(ctx, 0)
    S.lastT = t
    if (!r.acted) return draw(a, rm)
    start(t, a)
  }
  const dt = Math.min(.1, Math.max(0, t - S.lastT))
  S.lastT = t
  step(ctx, t, dt)
  if (t - S.inputT > IDLE_S) { resetLock(); S.lastT = t; return draw(attractFrame(t), rm) }
  return draw(playFrame(t), rm)
}

function draw(f: Frame, still: boolean): Layer[] {
  const deg = f.heading, sweep = still ? 1.1 : f.sweep
  const shadows = f.targets.filter((g): g is Target => !!g).map(g => [g.x + SHADOW.dx, g.y + SHADOW.dy] as const)
  // each drone flies in clear air (the city dims under it) and drops a shadow down-sun
  const air = f.targets.filter((g): g is Target => !!g).map(g => [g.x, g.y] as const)
  const shade = (x: number, y: number) => (air.some(([ax, ay]) => (x - ax) ** 2 + (y - ay) ** 2 < 50) ? .4 : shadows.some(([sx, sy]) => (x - sx) ** 2 + (y - sy) ** 2 < SHADOW.r ** 2) ? .5 : 1)
  const g = f.sel >= 0 ? f.targets[f.sel] : null
  const out: Layer[] = [eyeLayer(f.view, shade), ...ringLayers(sweep)]
  for (const t of f.targets) if (t) out.push(...targetLayers(t))
  if (f.burst) out.push(...burst(f.burst.x, f.burst.y, f.burst.u))
  if (g) out.push(layer(brackets(g.x, g.y, HALF[f.locked ? 3 : f.clicks], 6), f.locked ? 'active' : f.clicks ? 'value' : 'idle'))
  out.push(...reticle(f.rx, f.ry))
  out.push(
    ...headingCorner(deg),
    ...targetCorner(g ? g.kind : null, g ? 140 + 9 * Math.hypot(g.x - EYE.x, g.y - EYE.y) : 0),
    ...energyCorner(f.energy),
    ...lockCorner(f.word, f.locked ? 3 : f.clicks, f.held),
  )
  return out
}

const controls: Control[] = [
  { key: 'aim', keyY: 'aimY', kind: 'xy', box: PAD, step: .02, label: 'Aim', valueText: (v, _d, k) => `${Math.round(v * 100)}% ${k === 'aim' ? 'across' : 'up'}` },
  { key: 'lock', kind: 'button', box: BTN, label: 'Lock and fire' },
]
const KEYS: Record<string, string> = { KeyW: 'kup', ArrowUp: 'kup', KeyS: 'kdown', ArrowDown: 'kdown', KeyA: 'kleft', KeyD: 'kright', Space: 'klock' }

export const lvLock: WidgetPreset = {
  id: 'lv-lock', name: 'Lock-On', group: 'composite', chrome: 'dots', label: '', bleed: true, animated: true, fps: 30,
  grid: TILE, style: { ...tileStyle, sizeMin: 0, sizeMax: 1, quantizeSteps: 0 },
  concept: false, controls, defaults: { aim: .5, aimY: .5, lock: 0 }, keys: KEYS,
  layers: frame,
  playing: lockPlaying,
}
