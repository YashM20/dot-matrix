/**
 * FRAMES · the rain window (#457): the water on the glass.
 *
 * The loop is a schedule, not a simulation, so it wraps bit-equal: everything is a pure function of the loop time.
 * - Five runs a loop. Each starts as two drops that grow, drift together and merge, then the merged drop slides down
 *   in stick-slip steps along a path baked once (`slide`), clearing a streak in the fog and dropping a few beads. The
 *   streak heals over 9 s. The run's two drops form again a few seconds after it leaves.
 * - Medium drops and micro droplets sit still. Rain lands as new droplets through the loop (a short bright flash),
 *   each lives a while, and a run that passes over a drop takes it; it forms again a few seconds later.
 * - The fog is patchy, a little thicker low on the pane.
 *
 * The visitor's marks sit on top as timestamps (`V`): a wipe clears the fog and the drops under it and heals back
 * slowly, and a knock sends drops sliding on a path baked at that moment. They are card state on the main thread.
 */
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { H, P, W } from './frames-city'

const mod = (x: number, m: number) => ((x % m) + m) % m
/** A point of a baked run: seconds since it started sliding, centre (glass cells), radius. */
export interface PathPt { a: number; x: number; y: number; r: number }
export interface Run { path: PathPt[]; beads: PathPt[]; D: number }
/** A drop to draw this frame. `glow` lifts a fresh landing; `run` marks a sliding drop (drawn long, with a tail). */
export interface Drop { x: number; y: number; r: number; glow: number; run: boolean }

// ── a run's path: stick-slip down the pane ───────────────────────────────────
const DT = 1 / 60
export function slide(x0: number, y0: number, r0: number, seed: number): Run {
  const path: PathPt[] = [], beads: PathPt[] = []
  let x = x0, y = y0, v = 0, a = 0, stick = 0, drift = 0, last = -1, bead = 4 + 4 * hash01(seed, 9, 471)
  for (let n = 0; y < H + r0 * 2 && n < 7 / DT; n++, a += DT) {
    const bucket = Math.floor(a * 4)
    if (stick <= 0 && hash01(seed, bucket, 472) < .09 && a > .4 && (n & 15) === 0) stick = .2 + .3 * hash01(seed, bucket, 473)
    if (stick > 0) { stick -= DT; v *= .8 } else v = Math.min(26 + 22 * hash01(seed, 1, 474), v + 34 * DT)
    const dy = v * DT
    if (Math.floor(y + dy) > Math.floor(y)) drift = (hash01(seed, Math.floor(y), 475) - .5) * .9
    x += drift * dy * .35; y += dy
    const r = Math.min(r0 + .8, r0 + .006 * (y - y0))
    if (y - last >= .4) { path.push({ a, x, y, r }); last = y }
    if (y - y0 > bead && y < H - 2) { beads.push({ a, x: x + (hash01(seed, beads.length, 476) - .5) * 1.2, y: y - r, r: .55 + .35 * hash01(seed, beads.length, 477) }); bead += 6 + 5 * hash01(seed, beads.length, 478) }
  }
  return { path, beads, D: a }
}
/** Where a run is `a` seconds after it set off (the last point once it has left). */
export function runAt(run: Run, a: number): PathPt {
  const p = run.path
  let lo = 0, hi = p.length - 1
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (p[m].a <= a) lo = m; else hi = m - 1 }
  return p[lo]
}

// ── the scripted runs ─────────────────────────────────────────────────────────
/** Start (loop s), merge point (glass cells) and radius of each run. */
const RUNS: [number, number, number, number][] = [[.6, 40, 6, 3.1], [4.4, 152, 15, 3.3], [8.1, 93, 4, 3], [12.3, 19, 21, 3.2], [16.2, 121, 9, 3.4]]
export const runs = RUNS.map(([s, x, y, r], j) => ({ s, x, y, r, ...slide(x, y, r, 40 + j) }))
/** Seconds a run's pair takes to grow and merge, and when (before it slides) they merge. */
const PAIR = 4, MERGE = 1.5
/** The fog over a streak: clear for 1.2 s, back by 9 s. */
export const HEAL_END = 9
export const streakHeal = (tau: number) => smoothstep(1.2, HEAL_END, tau)
/** The fog over a wipe: clear for 2 s, back by 12 s. */
export const wipeHeal = (tau: number) => smoothstep(2, 12, tau)

// ── still drops ───────────────────────────────────────────────────────────────
/** Medium drops (4 to 8 cells wide) on a jittered 10 × 5 grid, two in five left dry, then the micro droplets. */
interface Slot { x: number; y: number; r: number; born: number; life: number; regrow: number }
export const slots: Slot[] = []
for (let j = 0; j < 5; j++) for (let i = 0; i < 10; i++) {
  const k = j * 10 + i, h = hash01(k, 2, 481)
  if (hash01(k, 7, 481) < .4) continue
  slots.push({ x: i * 19.2 + 4 + 11 * hash01(k, 0, 481), y: j * 19.6 + 4 + 11 * hash01(k, 1, 481), r: 1.9 + 1.9 * h * h, born: 0, life: P, regrow: 3 + 4 * hash01(k, 3, 481) })
}
export const MEDIUM = slots.length
for (let k = 0; k < 760; k++) {
  const lands = hash01(k, 5, 482) < .4
  slots.push({ x: hash01(k, 0, 482) * W, y: hash01(k, 1, 482) * H, r: .45 + .6 * hash01(k, 2, 482), born: lands ? hash01(k, 3, 482) * P : 0, life: lands ? 7 + 10 * hash01(k, 4, 482) : P, regrow: 2 + 5 * hash01(k, 6, 482) })
}
/** Loop times at which a scripted run passes over each slot. */
const passes: number[][] = slots.map(() => [])
for (const run of runs) slots.forEach((q, i) => {
  const hit = run.path.find(p => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < (p.r + q.r * .5) ** 2)
  if (hit) passes[i].push(mod(run.s + hit.a, P))
})
/** A slot's size at loop time lt (0 = gone), and its landing flash. */
function slotAt(i: number, lt: number, t: number): [number, number] {
  const q = slots[i]
  let k = 1, glow = 0
  if (q.life < P) {
    const age = mod(lt - q.born, P)
    if (age >= q.life) return [0, 0]
    glow = age < .2 ? 1 - age / .2 : 0
  }
  for (const p of passes[i]) { const tau = mod(lt - p, P); k = Math.min(k, smoothstep(q.regrow, q.regrow + 1.5, tau)) }
  const c = t - V.clearAt[i]
  if (c >= 0) k = Math.min(k, smoothstep(q.regrow + 2, q.regrow + 3.5, c))
  return [k, glow]
}

// ── the visitor: wipes and knocks ─────────────────────────────────────────────
interface Knock extends Run { t0: number }
export const V = { knocks: [] as Knock[], wipedAt: new Float64Array(W * H).fill(-Infinity), clearAt: new Float64Array(slots.length).fill(-Infinity), wiped: false, n: 0 }
/** Forget every mark (a fresh board clock, and the checks). */
export function resetRain() { V.knocks = []; V.wipedAt.fill(-Infinity); V.clearAt.fill(-Infinity); V.wiped = false; V.n = 0 }
export const MAX_KNOCKS = 8, WIPE_R = 5
/** Wipe a disc at glass point (x, y) at time t: fog and drops under it go. */
export function wipe(x: number, y: number, t: number, r = WIPE_R) {
  for (let gy = Math.max(0, Math.floor(y - r)); gy <= Math.min(H - 1, y + r); gy++) for (let gx = Math.max(0, Math.floor(x - r)); gx <= Math.min(W - 1, x + r); gx++) {
    if ((gx - x) ** 2 + (gy - y) ** 2 <= r * r) V.wipedAt[gy * W + gx] = t
  }
  slots.forEach((q, i) => { if ((q.x - x) ** 2 + (q.y - y) ** 2 <= (r + q.r) ** 2) V.clearAt[i] = t })
  V.wiped = true
}
/** Knock drops loose near (x, y): the two nearest medium drops slide (or one new drop where the glass is bare). */
export function knock(x: number, y: number, t: number, lt: number, still: boolean) {
  const near = slots.slice(0, MEDIUM).map((q, i) => ({ i, d: (q.x - x) ** 2 + (q.y - y) ** 2 })).filter(o => o.d < 144 && slotAt(o.i, lt, t)[0] > .5).sort((a, b) => a.d - b.d).slice(0, 2)
  const from = near.length ? near.map(o => ({ x: slots[o.i].x, y: slots[o.i].y, r: slots[o.i].r * 1.25 + .6, i: o.i })) : [{ x, y, r: 2.6, i: -1 }]
  for (const f of from) {
    if (f.i >= 0) V.clearAt[f.i] = t
    const run = slide(f.x, f.y, f.r, 900 + V.n++), k: Knock = { ...run, t0: t }
    if (still) { for (const p of k.path) p.a = 0; for (const b of k.beads) b.a = 0; k.D = 0 }
    slots.forEach((q, i) => { const hit = k.path.find(p => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < (p.r + q.r * .5) ** 2); if (hit) V.clearAt[i] = Math.max(V.clearAt[i], t + hit.a) })
    V.knocks.push(k)
  }
  while (V.knocks.length > MAX_KNOCKS) V.knocks.shift()
}

// ── one frame: the fog and the drops ──────────────────────────────────────────
const base = new Float32Array(W * H)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) base[y * W + x] = clamp(.74 + .2 * valueNoise2(x / 15, y / 9, 483) + .12 * smoothstep(50, H, y))
/** Clear a disc of the fog at (x, y) to `k` (0 clear .. 1 fogged), with a one-cell soft edge. */
function clearDisc(fog: Float32Array, x: number, y: number, r: number, k: number) {
  for (let gy = Math.max(0, Math.floor(y - r - 1)); gy <= Math.min(H - 1, y + r + 1); gy++) for (let gx = Math.max(0, Math.floor(x - r - 1)); gx <= Math.min(W - 1, x + r + 1); gx++) {
    const d = Math.sqrt((gx - x) ** 2 + (gy - y) ** 2), e = k + (1 - k) * clamp(d - r)
    if (e < fog[gy * W + gx]) fog[gy * W + gx] = e
  }
}
export interface Wet { fog: Float32Array; drops: Drop[] }
const fog = new Float32Array(W * H)
/** The glass at loop time lt (board time t, for the visitor's marks). `still`: reduced motion. */
export function wetAt(lt: number, t: number): Wet {
  fog.set(base)
  const drops: Drop[] = []
  for (const run of runs) {
    const a = mod(lt - run.s, P)
    for (const p of run.path) { const tau = mod(a - p.a, P); if (tau < HEAL_END) clearDisc(fog, p.x, p.y, p.r * 1.1 + .8, streakHeal(tau)) }
    for (const b of run.beads) { const tau = mod(a - b.a, P); if (tau < HEAL_END) drops.push({ x: b.x, y: b.y, r: b.r * (1 - smoothstep(6, HEAL_END, tau)), glow: 0, run: false }) }
    if (a < run.D) { const p = runAt(run, a); drops.push({ x: p.x, y: p.y, r: p.r, glow: 0, run: true }); continue }
    const b = a - (P - PAIR)
    if (b >= PAIR - MERGE) { drops.push({ x: run.x, y: run.y, r: run.r * (1 + .1 * (1 - (b - PAIR + MERGE) / MERGE)), glow: 0, run: false }); continue }
    const grow = b >= 0 ? b / (PAIR - MERGE) : 0, born = smoothstep(run.D + 6, run.D + 8, a)
    if (born <= 0) continue
    const r = (1.6 + .7 * grow) * born, o = 2.6 - 1.2 * grow
    drops.push({ x: run.x - o, y: run.y + .5, r, glow: 0, run: false }, { x: run.x + o * .9, y: run.y - .4, r: r * .92, glow: 0, run: false })
  }
  for (const k of V.knocks) {
    const a = t - k.t0
    for (const p of k.path) { const tau = a - p.a; if (tau >= 0 && tau < HEAL_END) clearDisc(fog, p.x, p.y, p.r * 1.1 + .8, streakHeal(tau)) }
    for (const b of k.beads) { const tau = a - b.a; if (tau >= 0 && tau < HEAL_END) drops.push({ x: b.x, y: b.y, r: b.r * (1 - smoothstep(6, HEAL_END, tau)), glow: 0, run: false }) }
    if (a >= 0 && a < k.D) { const p = runAt(k, a); drops.push({ x: p.x, y: p.y, r: p.r, glow: 0, run: true }) }
  }
  V.knocks = V.knocks.filter(k => t - k.t0 < k.D + HEAL_END)
  if (V.wiped) for (let i = 0; i < fog.length; i++) { const w = wipeHeal(t - V.wipedAt[i]); if (w < fog[i]) fog[i] = fog[i] * w }
  for (let i = 0; i < slots.length; i++) {
    const [k, glow] = slotAt(i, lt, t), q = slots[i]
    if (k > 0) drops.push({ x: q.x, y: q.y, r: q.r * k, glow, run: false })
  }
  return { fog, drops }
}
/** The mean fog over the pane, 0..1. */
export const fogLevel = (f: Float32Array) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i]; return s / f.length }
