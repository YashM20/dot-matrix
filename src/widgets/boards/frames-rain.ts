/**
 * FRAMES · the rain window (#457): the water on the glass.
 *
 * The loop is a schedule, not a simulation, so it wraps bit-equal: everything is a pure function of the loop time.
 * - Five runs a loop. Each starts as two drops that grow, drift together and merge, then the merged drop slides down
 *   in stick-slip steps along a path baked once (`slide`), clearing a streak in the fog and dropping a few beads. The
 *   streak heals over 9 s. The run's two drops form again a few seconds after it leaves.
 * - Big, medium and small drops sit still, the small ones mostly in old trails. Rain lands as new drops through the loop,
 *   each lives a while, and a run that passes over a drop takes it; it forms again a few seconds later.
 * - The fog is patchy, a little thicker low on the pane.
 *
 * The visitor's marks sit on top as timestamps (`V`): a wipe clears the fog and the drops under it and heals back
 * slowly, and a knock sends drops sliding on a path baked at that moment. They are card state on the main thread.
 */
import { clamp, hash01, smoothstep } from '../../engine/math'
import { valueNoise2 } from '../../engine/noise/value'
import { H, P, RED_LIGHT, SILL, W, onPane } from './frames-city'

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
  for (let n = 0; y < SILL + r0 && n < 7 / DT; n++, a += DT) {
    const bucket = Math.floor(a * 4)
    if (stick <= 0 && hash01(seed, bucket, 472) < .09 && a > .4 && (n & 15) === 0) stick = .2 + .3 * hash01(seed, bucket, 473)
    if (stick > 0) { stick -= DT; v *= .8 } else v = Math.min(26 + 22 * hash01(seed, 1, 474), v + 34 * DT)
    const dy = v * DT
    if (Math.floor(y + dy) > Math.floor(y)) drift = (hash01(seed, Math.floor(y), 475) - .5) * .9
    x += drift * dy * .35; y += dy
    const r = Math.min(r0 + .8, r0 + .006 * (y - y0))
    if (y - last >= .4) { path.push({ a, x, y, r }); last = y }
    if (y - y0 > bead && y < SILL - 4) { beads.push({ a, x: x + (hash01(seed, beads.length, 476) - .5) * 1.2, y: y - r, r: 1.1 + .3 * hash01(seed, beads.length, 477) }); bead += 6 + 5 * hash01(seed, beads.length, 478) }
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
const RUNS: [number, number, number, number][] = [[.6, 40, 6, 4.2], [4.4, 158, 14, 4.6], [8.1, 92, 4, 4], [12.3, 18, 20, 4.4], [16.2, 110, 9, 4.8]]
export const runs = RUNS.map(([s, x, y, r], j) => ({ s, x, y, r, ...slide(x, y, r, 40 + j) }))
/** Seconds a run's pair takes to grow and merge, and when (before it slides) they merge. */
const PAIR = 4, MERGE = 1.5
/** The fog over a streak: clear for 1.2 s, back by 9 s. */
export const HEAL_END = 9
export const streakHeal = (tau: number) => smoothstep(1.2, HEAL_END, tau)
/** The fog over a wipe: clear for 2 s, back by 12 s. */
export const wipeHeal = (tau: number) => smoothstep(2, 12, tau)

// ── still drops ───────────────────────────────────────────────────────────────
/**
 * Still drops, every one round: six big ones (8 to 11 cells), medium ones on a jittered 12 × 5 grid (5 to 7 cells),
 * then many small ones (3 cells), some of which land through the loop. None overlaps another, and none sits on the
 * mullion or the sill.
 */
interface Slot { x: number; y: number; r: number; born: number; life: number; regrow: number }
export const slots: Slot[] = []
const RING = [[1, 0], [.7, .7], [0, 1], [-.7, .7], [-1, 0], [-.7, -.7], [0, -1], [.7, -.7]]
/** Drops of 4 cells and up keep off the traffic light, so its red disc stays whole (the drops round it show it flipped). */
const fits = (x: number, y: number, r: number) => RING.every(([a, b]) => onPane(Math.round(x + a * r), Math.round(y + b * r)))
  && (r < 1.95 || (x - RED_LIGHT.x) ** 2 + (y - RED_LIGHT.y) ** 2 > (RED_LIGHT.r + r + 4) ** 2)
  && slots.every(q => (q.x - x) ** 2 + (q.y - y) ** 2 > (q.r + r + 1.5) ** 2)
const add = (x: number, y: number, r: number, k: number, lands: boolean) => {
  if (fits(x, y, r)) slots.push({ x, y, r, born: lands ? hash01(k, 3, 482) * P : 0, life: lands ? 8 + 9 * hash01(k, 4, 482) : P, regrow: 3 + 4 * hash01(k, 6, 482) })
}
for (let k = 0; k < 6; k++) add(12 + k * 31 + 12 * hash01(k, 0, 480), 10 + 52 * hash01(k, 1, 480), 4 + 1.5 * hash01(k, 2, 480), k, false)
for (let j = 0; j < 5; j++) for (let i = 0; i < 12; i++) {
  const k = 10 + j * 12 + i
  if (hash01(k, 7, 481) < .35) continue
  add(i * 16 + 3 + 10 * hash01(k, 0, 481), j * 17 + 3 + 11 * hash01(k, 1, 481), 2.6 + 1 * hash01(k, 2, 481), k, false)
}
export const MEDIUM = slots.length
// small drops: most along old trails (lines of beads a run left down the pane earlier), a few on their own
for (let tr = 0; tr < 16; tr++) {
  let x = 6 + tr * 11.6 + 6 * hash01(tr, 0, 483), y = 4 + 20 * hash01(tr, 1, 483)
  for (let n = 0; y < SILL - 3; n++) {
    add(x, y, 1.15 + .45 * hash01(tr, n, 484), 300 + tr * 40 + n, hash01(tr, n, 485) < .3)
    y += 4 + 6 * hash01(tr, n, 486); x += (hash01(tr, n, 487) - .5) * 1.6
  }
}
for (let k = 0; k < 50; k++) add(hash01(k, 0, 482) * W, hash01(k, 1, 482) * (SILL - 2), 1.2 + .5 * hash01(k, 2, 482), 100 + k, hash01(k, 5, 482) < .4)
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
  const from = near.length ? near.map(o => ({ x: slots[o.i].x, y: slots[o.i].y, r: Math.min(5, slots[o.i].r * 1.25 + .6), i: o.i })) : [{ x, y, r: 2.6, i: -1 }]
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
let baseFog: Float32Array | undefined
function getBase(): Float32Array {
  if (!baseFog) {
    baseFog = new Float32Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) baseFog[y * W + x] = clamp(.74 + .2 * valueNoise2(x / 15, y / 9, 483) + .12 * smoothstep(50, H, y))
  }
  return baseFog
}
export const rainBaseReady = (): boolean => baseFog !== undefined
export const warmRainBase = (): void => { getBase() }
/** Clear a disc of the fog at (x, y) to `k` (0 clear .. 1 fogged), with a one-cell soft edge. */
function clearDisc(fog: Float32Array, x: number, y: number, r: number, k: number) {
  const r2 = r * r, r1 = r + 1, r12 = r1 * r1, y0 = Math.max(0, Math.floor(y - r1)), y1 = Math.min(H - 1, Math.floor(y + r1))
  const x0 = Math.max(0, Math.floor(x - r1)), x1 = Math.min(W - 1, Math.floor(x + r1)), k1 = 1 - k
  for (let gy = y0; gy <= y1; gy++) {
    const dy = gy - y, dy2 = dy * dy, row = gy * W
    for (let gx = x0; gx <= x1; gx++) {
      const dx = gx - x, d2 = dx * dx + dy2
      if (d2 >= r12) continue
      const e = d2 <= r2 ? k : k + k1 * (Math.sqrt(d2) - r)
      if (e < fog[row + gx]) fog[row + gx] = e
    }
  }
}
export interface Wet { fog: Float32Array; drops: Drop[] }
const fog = new Float32Array(W * H)
/** The glass at loop time lt (board time t, for the visitor's marks). `still`: reduced motion. */
export function wetAt(lt: number, t: number, prune = true): Wet {
  fog.set(getBase())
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
    const r = (2.2 + .9 * grow) * born, o = 3.6 - 1.6 * grow
    drops.push({ x: run.x - o, y: run.y + .5, r, glow: 0, run: false }, { x: run.x + o * .9, y: run.y - .4, r: r * .92, glow: 0, run: false })
  }
  for (const k of V.knocks) {
    const a = t - k.t0
    for (const p of k.path) { const tau = a - p.a; if (tau >= 0 && tau < HEAL_END) clearDisc(fog, p.x, p.y, p.r * 1.1 + .8, streakHeal(tau)) }
    for (const b of k.beads) { const tau = a - b.a; if (tau >= 0 && tau < HEAL_END) drops.push({ x: b.x, y: b.y, r: b.r * (1 - smoothstep(6, HEAL_END, tau)), glow: 0, run: false }) }
    if (a >= 0 && a < k.D) { const p = runAt(k, a); drops.push({ x: p.x, y: p.y, r: p.r, glow: 0, run: true }) }
  }
  // knocks done healing go, on a live frame only: a pure draw (#565) changes nothing
  if (prune) V.knocks = V.knocks.filter(k => t - k.t0 < k.D + HEAL_END)
  if (V.wiped) for (let i = 0; i < fog.length; i++) { const w = wipeHeal(t - V.wipedAt[i]); if (w < fog[i]) fog[i] = fog[i] * w }
  for (let i = 0; i < slots.length; i++) {
    const [k, glow] = slotAt(i, lt, t), q = slots[i]
    if (k > 0) drops.push({ x: q.x, y: q.y, r: q.r * k, glow, run: false })
  }
  return { fog, drops }
}
/** The mean fog over the pane, 0..1. */
export const fogLevel = (f: Float32Array) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i]; return s / f.length }
