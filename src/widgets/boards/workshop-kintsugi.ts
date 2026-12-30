/**
 * WORKSHOP, the kintsugi plate (docs/living-matter/X-advanced.md #3): a glazed plate that breaks where it is struck
 * and is mended along its cracks. A break (`engine/matter/kintsugi.ts`) runs out from the impact along an
 * impact-aligned shard pattern and stops at the rim or at an older seam. The shards part by a cell and tip, spring
 * back, and the cracks fill in from the impact outward as raised seams. The seam being filled now is the card's one
 * red; a finished seam is the brightest neutral. Everything is lit through M1's relief: the plate's lip and well, the
 * cracks as grooves, the seams as beads.
 *
 * Pristine loop: three breaks on one plate (each stops at the seams before it), then the glaze closes over the seams
 * and a new cycle starts with new seeds. A tap breaks the piece under the finger; more taps keep breaking the mended
 * plate (in memory, this session only). Six seconds after the last tap the plate heals back to the loop.
 *
 * Main thread only (the tap world lives here): the sampling worker's build resolves this module to
 * `workshop-kintsugi-worker-stub.ts` (vite.config.ts `mainThreadOnly`).
 */
import { ambientOcclusion, ambientOcclusionIn, stepAmbientOcclusion, tonedLayer, type AOOptions } from '../../engine/matter'
import { fracture, fractureSteps, fractureWarpKey, fractureWarpSteps, type Fracture, type FractureOptions, type FractureSteps, type FractureWarp } from '../../engine/matter/kintsugi'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { sharedClock } from '../../engine/clock'
import { normalRaster, normalRasterIn, type HeightRaster, type NormalRaster } from '../../engine/light/height'
import { illuminate, type Light } from '../../engine/light/shade'
import { createWorld, framePointers, pointerNum, worldAt, type World } from '../../engine/physics/world'
import { hash32 } from '../../engine/math'
import { createRaster, type Raster } from '../../engine/raster/raster'
import type { CellBounds, Layer } from '../../engine/types'
import { stampDirty } from '../../engine/sampler/dirty'
import { TILE, layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { fnvBytes, LIGHT_DEFAULTS, lightKey, lru, matLight, mod, once, snapTorch, T, tile, cite, type Pt } from './materials-shared'
import { BAND, plateHeight, seamTone, shadePlate, type ShadeInto, type Shaded } from './workshop-kintsugi-shade'
import { warmSlices, type WarmRunner } from '../warm'

const COLS = TILE.cols, N = COLS * TILE.rows
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
const DT = 1 / 30
/**
 * The plate (centre, radius, cells), the break's beats (seconds from the impact: the crack runs, the shards part,
 * hold, spring back, the seams fill), a pristine slot per break, breaks a cycle, the glaze closing at the end, the
 * red front's length (cells of reach), the shards' drift (cells) and the loop's offset (t = 0 is mid-repair).
 */
export const KIN = {
  cx: 72, cy: 73, R: 60, strike: .5, reveal: .55, part: .35, hold: .55, back: .6, fill: 2.4, slot: 7.5, breaks: 3, close: 1.5,
  front: 7, drift: 1.4, offset: 3.75, seed: 36, taps: 6,
}
export const CYCLE = KIN.slot * KIN.breaks + KIN.close
const BOX: CellBounds = [KIN.cx - KIN.R - 1, KIN.cy - KIN.R - 1, KIN.cx + KIN.R + 1, KIN.cy + KIN.R + 1]
/** Where the plate is (1), and the glaze's plain height. */
export const plateMask = once(() => {
  const m = new Uint8Array(N)
  for (let y = BOX[1]; y <= BOX[3]; y++) for (let x = BOX[0]; x <= BOX[2]; x++) if (Math.hypot(x - KIN.cx, y - KIN.cy) <= KIN.R - .5) m[y * COLS + x] = 1
  return m
})

// ── breaks: a chain, each on the seams of the ones before ──────────────────────────────────────────────
export interface Break {
  key: string
  f: Fracture
  prev: Break | null
  /** Every seam once this break is mended (the old ones and its cracks), and each seam cell's place in its own fill (0 … 1). */
  seams: Uint8Array
  seamU: Float32Array
  /** Each seam cell's tangent (from the break that cut it). */
  tx: Float32Array
  ty: Float32Array
  /** Per cell: the reach of the nearest new crack cell within one cell (−1: none), so a crack's lips change with it. */
  near: Float32Array
  /** Pieces on the plate once it is mended. */
  pieces: number
}
const breaks = lru<Break>(10)
const breakKey = (prev: Break | null, [x, y]: Pt, seed: number) => `${prev?.key ?? ''}>${x},${y},${seed}`
/** Warp grids baked ahead for the taps' seeds (#707): a break that finds its grid here skips that stage, same result. */
const warps = lru<FractureWarp>(4)
const warpOf = (seed: number) => ({ cols: COLS, rows: TILE.rows, seed })
/** Tap j's seed (the j-th tap since the plate was pristine). */
const tapSeed = (j: number) => hash32(KIN.seed, 977, j)
const fractureOf = (prev: Break | null, impact: Pt, seed: number): FractureOptions =>
  ({ cols: COLS, rows: TILE.rows, plate: plateMask(), seams: prev?.seams, impact, seed, warpGrid: warps.peek(fractureWarpKey(warpOf(seed))) })
export function breakOf(prev: Break | null, impact: Pt, seed: number): Break {
  const key = breakKey(prev, impact, seed)
  return breaks(key, () => breakFrom(key, prev, fracture(fractureOf(prev, impact, seed))))
}
/** A break's seams, their tangents and lips from its fracture (on top of the breaks before it). */
function breakFrom(key: string, prev: Break | null, f: Fracture): Break {
  const seams = prev ? Uint8Array.from(prev.seams) : new Uint8Array(N), seamU = prev ? Float32Array.from(prev.seamU) : new Float32Array(N), near = new Float32Array(N).fill(-1)
  const tx = prev ? Float32Array.from(prev.tx) : new Float32Array(N), ty = prev ? Float32Array.from(prev.ty) : new Float32Array(N)
  for (const i of f.order) {
    seams[i] = 1; seamU[i] = f.maxReach > 0 ? f.reach[i] / f.maxReach : 0; tx[i] = f.tx[i]; ty[i] = f.ty[i]
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = i + dy * COLS + dx; if (near[q] < 0 || f.reach[i] < near[q]) near[q] = f.reach[i] }
  }
  return { key, f, prev, seams, seamU, tx, ty, near, pieces: (prev?.pieces ?? 1) + Math.max(0, f.count - 1) }
}
/** Pristine cycle c's break b: a seeded impact in the well, away from the earlier ones. */
export function pristineBreak(c: number, b: number): Break {
  const prev = b > 0 ? pristineBreak(c, b - 1) : null
  return breakOf(prev, ...pristineHit(prev, c, b))
}
/** `pristineBreak(c, b)` if it is baked, else null (bakes nothing). */
function peekPristine(c: number, b: number): Break | null {
  const prev = b > 0 ? peekPristine(c, b - 1) : null
  return b > 0 && !prev ? null : breaks.peek(breakKey(prev, ...pristineHit(prev, c, b))) ?? null
}
/** Where pristine break b of cycle c strikes, and its seed. */
function pristineHit(prev: Break | null, c: number, b: number): [Pt, number] {
  const taken: Pt[] = []
  for (let p: Break | null = prev; p; p = p.prev) taken.push(p.f.impact as Pt)
  let at: Pt = [KIN.cx, KIN.cy]
  for (let k = 0; k < 24; k++) {
    const h = hash32(KIN.seed, c * 8 + b, k), x = ((h & 0xffff) / 65535 * 2 - 1) * .58 * KIN.R, y = ((h >>> 16) / 65535 * 2 - 1) * .58 * KIN.R
    if (x * x + y * y > (.58 * KIN.R) ** 2) continue
    at = [Math.round(KIN.cx + x), Math.round(KIN.cy + y)]
    if (taken.every(([px, py]) => Math.hypot(px - at[0], py - at[1]) > .45 * KIN.R)) break
  }
  return [at, hash32(KIN.seed, c, b + 101)]
}

// ── relief: the plate, its grooves and beads ───────────────────────────────────────────────────────────
interface Relief { n: NormalRaster; ao: Raster }
const AO: AOOptions = { radius: 2, strength: .6 }
/** The plate's height with `seams` as beads and `grooves` cut in (only on the cells in `box`: a part, #707). */
function reliefHeight(seams: Uint8Array | null, grooves: Uint8Array | null, box: CellBounds = BOX): HeightRaster {
  const h: HeightRaster = { ...createRaster(TILE, 'card', BOX), mask: new Float32Array(N) }, m = plateMask()
  const x0 = Math.max(BOX[0], box[0]), x1 = Math.min(BOX[2], box[2])
  for (let y = Math.max(BOX[1], box[1]); y <= Math.min(BOX[3], box[3]); y++) for (let x = x0, i = y * COLS + x; x <= x1; x++, i++) {
    if (!m[i]) continue
    h.mask[i] = 1
    h.data[i] = plateHeight(Math.hypot(x - KIN.cx, y - KIN.cy)) + (seams && seams[i] ? .45 : 0) - (grooves && grooves[i] ? 1.4 : 0)
  }
  return h
}
const reliefs = lru<Relief>(9)
/** A relief's cache key, seams and grooves: the plain plate, a break cracked, a break mended, the plate before a break. */
type ReliefSpec = readonly [key: string, seams: Uint8Array | null, grooves: Uint8Array | null]
const plainSpec = (): ReliefSpec => ['plain', null, null]
const mendedSpec = (b: Break): ReliefSpec => [`m${b.key}`, b.seams, null]
const crackedSpec = (b: Break): ReliefSpec => [`c${b.key}`, b.prev?.seams ?? null, b.f.crack]
const beforeSpec = (b: Break) => (b.prev ? mendedSpec(b.prev) : plainSpec())
const reliefOf = ([key, seams, grooves]: ReliefSpec) => reliefs(key, () => { const h = reliefHeight(seams, grooves); return { n: normalRaster(h), ao: ambientOcclusion(h, AO) } })
const plainRelief = () => reliefOf(plainSpec())
const beforeRelief = (b: Break) => reliefOf(beforeSpec(b))
const mendedRelief = (b: Break) => reliefOf(mendedSpec(b))
/** A relief lit by one light: diffuse and specular per cell (LRU of 12). */
export interface Lit { D: Float32Array; P: Float32Array }
const lits = lru<Lit>(12)
const reliefIds = new WeakMap<Relief, number>()
let nextRelief = 1
function litKey(r: Relief, L: Light): string {
  let id = reliefIds.get(r)
  if (!id) reliefIds.set(r, (id = nextRelief++))
  return `${id}|${lightKey(L)}`
}
function litOf(r: Relief, L: Light): Lit {
  return lits(litKey(r, L), () => lightRelief(r.n, r.ao, L))
}
function lightRelief(n: NormalRaster, ao: Raster, L: Light): Lit {
  const d = createRaster(TILE), p = createRaster(TILE)
  illuminate(n, L, { ambient: .1, shininess: 36, into: d, intoSpecular: p })
  const A = ao.data
  for (let i = 0; i < N; i++) d.data[i] *= A[i]
  return { D: d.data, P: p.data }
}
/**
 * A break's cracked relief, lit (#707). A crack shows out from the impact, and a frame reads the cracked relief only on
 * crack cells within `reveal` of it and their neighbours (a cell's reach along the cracks is at least its distance from
 * the impact). Until the whole relief is baked (in the background, after the tap), light just the square round the
 * impact those cells sit in: its normals and AO come out the same as the whole bake's there, so the frame does too.
 */
let partCracked: { key: string; win: CellBounds; lit: Lit } | null = null
const PART_PAD = 6 // the AO's blur reads 2 × its reach (5 cells) round a cell, the normals 1
function crackedLit(b: Break, L: Light, reveal: number): Lit {
  const spec = crackedSpec(b), r = reliefs.peek(spec[0])
  if (r) return litOf(r, L)
  const [ix, iy] = b.f.impact, d = Math.ceil(reveal) + 2, key = `${spec[0]}|${lightKey(L)}`
  const win: CellBounds = [Math.max(BOX[0], ix - d), Math.max(BOX[1], iy - d), Math.min(BOX[2], ix + d), Math.min(BOX[3], iy + d)]
  // past a third of the plate the whole bake costs about the same
  if ((win[2] - win[0] + 1) * (win[3] - win[1] + 1) * 3 > (BOX[2] - BOX[0] + 1) * (BOX[3] - BOX[1] + 1)) return litOf(reliefOf(spec), L)
  const had = partCracked
  if (had && had.key === key && had.win[0] <= win[0] && had.win[1] <= win[1] && had.win[2] >= win[2] && had.win[3] >= win[3]) return had.lit
  const h = reliefHeight(spec[1], spec[2], [win[0] - PART_PAD, win[1] - PART_PAD, win[2] + PART_PAD, win[3] + PART_PAD])
  const lit = lightRelief(normalRasterIn(h, win), ambientOcclusionIn(h, AO, win), L)
  partCracked = { key, win, lit }
  return lit
}

// ── the beats ──────────────────────────────────────────────────────────────────────────────────────────
/** What a break shows `tau` seconds after its impact (tau < 0: not struck yet). */
export interface Beat { reveal: number; fill: number; part: number; phase: 'whole' | 'struck' | 'mending' | 'mended' }
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }
export function beatAt(b: Break, tau: number): Beat {
  const K = KIN, mr = b.f.maxReach + 1e-6, t1 = K.reveal, t2 = t1 + K.part, t3 = t2 + K.hold, t4 = t3 + K.back, t5 = t4 + K.fill
  if (tau < 0) return { reveal: -1, fill: -1, part: 0, phase: 'whole' }
  const reveal = tau >= t1 ? mr : mr * tau / t1
  const part = tau < t1 ? 0 : tau < t2 ? ease((tau - t1) / K.part) : tau < t3 ? 1 : tau < t4 ? 1 - ease((tau - t3) / K.back) : 0
  const fill = tau < t4 ? -1 : tau >= t5 ? mr + K.front : (mr + K.front) * (tau - t4) / K.fill
  return { reveal, fill, part, phase: tau >= t5 ? 'mended' : tau >= t4 ? 'mending' : 'struck' }
}
/** The pristine frame at t: the break on show, its beat, and how far the glaze has closed (0 … 1) at the cycle's end. */
export function pristineAt(t: number): { b: Break; beat: Beat; close: number } {
  const u = t + KIN.offset, c = Math.floor(u / CYCLE), p = mod(u, CYCLE), k = Math.min(KIN.breaks - 1, Math.floor(p / KIN.slot))
  const b = pristineBreak(c, k), beat = beatAt(b, p - k * KIN.slot - KIN.strike)
  return { b, beat, close: p >= KIN.breaks * KIN.slot ? ease((p - KIN.breaks * KIN.slot) / KIN.close) : 0 }
}

// ── warm-up (#781): the bakes a frame needs, in slices, before the first draw and ahead of the next break ──────
/** One cached bake: `ready` without baking, `step` advances it a slice (true while slices remain). */
interface Bake { ready(): boolean; step(): boolean }
/** Rows per slice of a fracture or AO bake (a few tenths of a ms each). */
const ROWS = 8
function breakBake(c: number, b: number): Bake {
  let run: FractureSteps | null = null, hit: [Pt, number] | null = null
  return {
    ready: () => peekPristine(c, b) !== null,
    step: () => {
      if (peekPristine(c, b)) return false
      // the bakes run in order, so the breaks before this one are cached by now
      const prev = b > 0 ? pristineBreak(c, b - 1) : null
      if (!run) { hit = pristineHit(prev, c, b); run = fractureSteps(fractureOf(prev, ...hit)) }
      if (run.step(ROWS)) return true
      const key = breakKey(prev, ...hit!)
      breaks(key, () => breakFrom(key, prev, run!.result()!))
      return false
    },
  }
}
function reliefBake(spec: () => ReliefSpec | null): Bake {
  let key = '', h: HeightRaster | null = null, n: NormalRaster | null = null
  return {
    ready: () => { const s = spec(); return !!s && !!reliefs.peek(s[0]) },
    step: () => {
      if (!h) { const s = spec()!; if (reliefs.peek(s[0])) return false; key = s[0]; h = reliefHeight(s[1], s[2]); return true }
      if (!n) { n = normalRaster(h); return true }
      if (stepAmbientOcclusion(h, AO, ROWS)) return true
      reliefs(key, () => ({ n: n!, ao: ambientOcclusion(h!, AO) }))
      return false
    },
  }
}
const litBake = (spec: () => ReliefSpec | null, L: Light): Bake => ({
  ready: () => { const s = spec(), r = s && reliefs.peek(s[0]); return !!r && !!lits.peek(litKey(r, L)) },
  step: () => { litOf(reliefOf(spec()!), L); return false },
})
const noiseBake: Bake = { ready: blueNoiseReady, step: () => stepBlueNoise(240) }
/** The warp grid of a break with this seed, which needs no impact: a tap's break bakes the rest on the tap (#707). */
function warpBake(seed: number): Bake {
  const key = fractureWarpKey(warpOf(seed))
  let run: ReturnType<typeof fractureWarpSteps> | null = null
  return {
    ready: () => !!warps.peek(key),
    step: () => {
      if (warps.peek(key)) return false
      run ??= fractureWarpSteps(warpOf(seed))
      if (run.step(ROWS)) return true
      warps(key, () => run!.result()!)
      return false
    },
  }
}
/** Everything the pristine frames of the slot at t draw from: its break and the ones before, their reliefs, lit by L (null: unlit). */
function bakesAt(t: number, L: Light | null): Bake[] {
  const u = t + KIN.offset, c = Math.floor(u / CYCLE), p = mod(u, CYCLE), k = Math.min(KIN.breaks - 1, Math.floor(p / KIN.slot))
  const out: Bake[] = [], b = () => peekPristine(c, k)
  for (let j = 0; j <= k; j++) out.push(breakBake(c, j))
  const specs: (() => ReliefSpec | null)[] = [() => { const x = b(); return x && beforeSpec(x) }, () => { const x = b(); return x && crackedSpec(x) }, () => { const x = b(); return x && mendedSpec(x) }]
  if (p >= KIN.breaks * KIN.slot) specs.push(plainSpec)
  for (const s of specs) out.push(reliefBake(s))
  if (L) for (const s of specs) out.push(litBake(s, L))
  out.push(noiseBake)
  return out
}
/** A runner for the bakes not cached yet, a few ms of slices per task; undefined when all are. */
function warmBakes(bakes: Bake[]): WarmRunner | undefined {
  const todo = bakes.filter(x => !x.ready())
  if (!todo.length) return undefined
  let i = 0
  const slice = () => { if (i < todo.length && !todo[i].step()) i++; return i < todo.length }
  return warmSlices(slice)
}
const TORCH = { torch: { height: 44, falloff: 180 } }
const lightOf = (ctx: WidgetContext) => snapTorch(matLight(ctx, TORCH), 6)
/**
 * The first frame's bakes: the slot on the clock now (t = 0 under reduced motion) and the one a second and a half on.
 * None while the plate is live after a tap (#707): its frames draw the tapped plate (`warmTap` bakes what they need),
 * and a tap's press and release re-run this. A runner then would hold the card's frames until it was done (DotCanvas
 * is not ready while one runs), for loop bakes the tap's own had pushed out of their caches.
 */
export function prepareKintsugi(data: Record<string, number>, reducedMotion: boolean): WarmRunner | undefined {
  if (!reducedMotion && kintsugiWorld().mode !== 'pristine') return undefined
  // a card drawing its live frames asks for nothing (#794): the host calls this on every render and holds the frames
  // while a runner runs, so a press (it renders the card) that found the slot 1.5 s on not baked yet held them for the
  // whole bake. At 4x that outlasted the press's hold, no frame saw it and the tap missed the plate. Those frames bake
  // ahead on their own (`warmAhead`)
  if (!reducedMotion && drawingLive()) return undefined
  const L = lightOf({ t: 0, data }), t = reducedMotion ? 0 : sharedClock().time()
  return warmBakes(reducedMotion ? bakesAt(0, L) : [...bakesAt(t, L), ...bakesAt(t + 1.5, L)])
}
/** When this thread last drew a live frame (performance.now() ms), and how long after it the card counts as drawing. */
let drewAt = -Infinity
const LIVE_MS = 1000
const drawingLive = () => performance.now() - drewAt < LIVE_MS
/** One background warm at a time; a frame that finds it busy asks again on the next frame. */
let aheadKey = '', aheadBusy = false
function warmOnce(key: string, bakes: () => Bake[]): void {
  if (aheadBusy || key === aheadKey || typeof window === 'undefined') return
  aheadKey = key
  const run = warmBakes(bakes())
  if (run) { aheadBusy = true; run(() => { aheadBusy = false }) }
}
/**
 * On live frames in a page: bake the slot three seconds on in the background, so the next break never bakes in a frame,
 * and the first tap's warp grid. Under a torch only the breaks and reliefs: the torch moves, and its lighting is baked
 * by the frame that needs it.
 */
const aheadBakes = (t: number, L: Light): Bake[] => [...bakesAt(t + 3, Array.isArray(L) ? L : null), warpBake(tapSeed(0))]
function warmAhead(t: number, L: Light): void {
  const u = t + 3 + KIN.offset
  warmOnce(`${Math.floor(u / CYCLE)}|${Math.floor(mod(u, CYCLE) / KIN.slot)}|${Array.isArray(L) ? lightKey(L) : 'torch'}`, () => aheadBakes(t, L))
}
/**
 * After a tap (#707): its break bakes on the tap's frame (where the plate is struck is known only then), but what that
 * break draws from later bakes now, in the background: the mended relief its seams fill into two seconds on (which is
 * also the next tap's plate), and the next tap's warp grid.
 */
function tapBakes(taps: number, b: Break, L: Light): Bake[] {
  const out: Bake[] = []
  for (const spec of [() => crackedSpec(b), () => mendedSpec(b)]) out.push(reliefBake(spec), ...(Array.isArray(L) ? [litBake(spec, L)] : []))
  return taps < KIN.taps ? [...out, warpBake(tapSeed(taps))] : out
}
function warmTap(s: Float32Array, b: Break, L: Light): void {
  const taps = s[1]
  warmOnce(`tap|${b.key}|${Array.isArray(L) ? lightKey(L) : 'torch'}`, () => tapBakes(taps, b, L))
}

// ── the tap world ──────────────────────────────────────────────────────────────────────────────────────
/**
 * [0] seconds since the last tap (−1: none), [1] taps, [2] the pristine cycle and [3] its breaks the plate had when it
 * was first tapped (set by the card on the frame that forks: the step has no clock), [4 …] the taps' impacts.
 */
const SIZE = 4 + 2 * KIN.taps
export const kintsugiWorld = once((): World => createWorld({
  size: SIZE, dt: DT, init: s => { s[0] = -1; s[2] = -1 }, lead: 0, period: 1, every: 30, maxSteps: 120, maxCheckpoints: 4, idle: 6, heal: .3,
  step: (s, _n, inp) => {
    const p = inp.pointers.find(q => q.pressed && Math.hypot(q.x - KIN.cx, q.y - KIN.cy) < KIN.R - 3)
    const at: Pt | null = p ? [Math.round(p.x), Math.round(p.y)] : inp.kick ? [KIN.cx + 14, KIN.cy - 18] : null
    if (at && s[1] < KIN.taps) { s[4 + 2 * s[1]] = at[0]; s[5 + 2 * s[1]] = at[1]; s[1] += 1; s[0] = 0 } else if (s[0] >= 0) s[0] += DT
  },
  blend: (a, b) => { a.set(b) },
}))
/**
 * Each pointer's presses (#794): `own`, the press time from which its presses are this card's (a pointer first seen
 * not down, a mouse that clicked somewhere else, brings none; a lifted touch seen first brings its own), and `stepped`,
 * the last press the world stepped with. The world goes live on the frame that first sees a touch and reads a press
 * only on a step after it, so a press seen on that frame alone, or on two frames less than a step apart, or by no frame
 * at all (a quick tap on a busy page), was gone by the next step and the tap missed the plate. A lifted press the world
 * has not stepped with stays down for it until a step has.
 */
const own = new Map<number, number>(), stepped = new Map<number, number>()
function tapInput(ctx: WidgetContext, pure: boolean) {
  if (ctx.reducedMotion) return undefined
  const ps = ctx.pointers?.map(p => {
    const id = pointerNum(p.id)
    if (!pure && !own.has(id)) own.set(id, p.down || p.up ? -Infinity : p.tDown)
    const mine = p.tDown > (own.get(id) ?? (p.up ? -Infinity : p.tDown))
    const waiting = mine && !p.down && p.tUp >= p.tDown && !(p.tDown === 0 && p.tUp === 0) && p.tDown > (stepped.get(id) ?? -Infinity)
    return waiting ? { ...p, down: true, up: false, inside: true } : p
  })
  const busy = ps?.some(p => !p.up && (p.down || p.inside)) ?? false
  return { pointers: framePointers(ps, (x, y) => [x, y]), kick: (ctx.data.k ?? 0) >= .5 && !busy }
}
/** After a live frame: the presses the world stepped with (it keeps a pointer down only once a step saw it down). */
function noteStepped(w: World, ctx: WidgetContext) {
  const seen = new Set<number>()
  for (const p of ctx.pointers ?? []) {
    const id = pointerNum(p.id)
    seen.add(id)
    if (w.prev.get(id)?.down) stepped.set(id, p.tDown)
  }
  // a pointer that left is a new one when it comes back
  for (const m of [own, stepped]) for (const id of [...m.keys()]) if (!seen.has(id)) m.delete(id)
}
/** The live plate: the pristine breaks it had when first tapped, then one break per tap. */
export function liveAt(s: Float32Array): { b: Break; beat: Beat } {
  let b: Break | null = null
  for (let k = 0; k < s[3]; k++) b = pristineBreak(s[2], k)
  for (let j = 0; j < s[1]; j++) b = breakOf(b, [s[4 + 2 * j], s[5 + 2 * j]], tapSeed(j))
  return { b: b!, beat: beatAt(b!, s[0]) }
}
/**
 * On the frame of the first tap: note which pristine plate it broke (the breaks struck by then). Not on the frame the
 * world went live: a hover or a swipe's stray moves fork it too, and a plate noted then would lose the breaks struck
 * between that and the tap (#523).
 */
function noteFork(w: World, t: number): void {
  const s = w.live
  if (s[2] >= 0 || s[1] < 1) return
  const u = t + KIN.offset, p = mod(u, CYCLE), k = Math.floor(p / KIN.slot)
  s[2] = Math.floor(u / CYCLE)
  s[3] = p >= KIN.breaks * KIN.slot ? 0 : k + (p - k * KIN.slot >= KIN.strike ? 1 : 0)
}

/** A break at a beat under one light: the plate's values and tones, and the red front's cells. */
export function shadeBreak(b: Break, beat: Beat, close: number, L: Light, into?: ShadeInto): Shaded {
  const before = litOf(beforeRelief(b), L), cracked = beat.reveal >= 0 ? crackedLit(b, L, beat.reveal) : before, mended = beat.fill >= 0 ? litOf(mendedRelief(b), L) : before
  const plain = close > 0 ? litOf(plainRelief(), L) : null
  return shadePlate({ b, beat, close, L, before, cracked, mended, plain, box: BOX, seed: KIN.seed, drift: KIN.drift, front: KIN.front }, into)
}

/** Crack-cell state at `(reveal, fill)`: 0 hidden, 1 open crack, 2 red front, 3 mended seam. */
const crackState = (r: number, reveal: number, fill: number) =>
  !(reveal >= 0 && r <= reveal) ? 0 : !(fill >= 0 && r <= fill) ? 1 : r > fill - KIN.front ? 2 : 3
/** Tight card-cell box of crack cells (plus ±1 for `b.near` and red-site cover) that changed between two beats. */
function crackDirty(b: Break, prevR: number, prevF: number, curR: number, curF: number): CellBounds | null {
  let x0 = COLS, y0 = TILE.rows, x1 = -1, y1 = -1
  const reach = b.f.reach
  for (const i of b.f.order) {
    const r = reach[i]
    if (crackState(r, prevR, prevF) === crackState(r, curR, curF)) continue
    const x = i % COLS, y = (i - x) / COLS
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y
  }
  return x0 <= x1 ? [Math.max(BOX[0], x0 - 1), Math.max(BOX[1], y0 - 1), Math.min(BOX[2], x1 + 1), Math.min(BOX[3], y1 + 1)] : null
}

/** Frames the card sampled (the browser probe logs it when a tap does not break the plate). */
let sampled = 0, nextDirtyId = 1
let prevLive: { id: number; key: string; reveal: number; fill: number; part: number; close: number; piecesStr: string; wordStr: string; shaded: Shaded } | null = null
const PIECES_BOX: CellBounds = [6, 135, 72, 142], WORD_BOX: CellBounds = [72, 135, 138, 142]
export const matKintsugi: WidgetPreset = {
  ...tile, id: 'mat-kintsugi', name: 'Kintsugi', mainThread: true,
  credit: { by: ['Matthias Müller', 'Nuttapong Chentanez', 'Tae-Yong Kim'], title: 'Real Time Dynamic Fracture with Volumetric Approximate Convex Decompositions', source: 'https://doi.org/10.1145/2461912.2461934', note: 'the impact-aligned shard pattern' },
  defaults: { ...LIGHT_DEFAULTS, k: 0 },
  controls: [{ key: 'k', kind: 'button', box: [KIN.cx - KIN.R, KIN.cy - KIN.R, 2 * KIN.R, 2 * KIN.R], label: 'Strike the plate here' }],
  prepare: prepareKintsugi,
  layers: ctx => {
    if (IN_WORKER) throw new Error('mat-kintsugi keeps its live state on the main thread')
    // a pure draw (#565: describe(), an export, X-ray) reads the plate as it stands and writes nothing back
    const pure = pureDraw(ctx)
    if (!pure) { sampled++; drewAt = performance.now() }
    const w = kintsugiWorld(), s = worldAt(w, ctx.t, tapInput(ctx, pure), pure), live = w.mode !== 'pristine'
    if (!pure) noteStepped(w, ctx)
    if (live && !pure) noteFork(w, ctx.t)
    const t = ctx.reducedMotion ? 0 : ctx.t
    const { b, beat, close } = live && s[1] > 0 ? { ...liveAt(s), close: 0 } : pristineAt(t)
    const L = lightOf(ctx)
    if (!pure && !live && !ctx.reducedMotion) warmAhead(t, L)
    else if (!pure && live && s[1] > 0) warmTap(s, b, L)
    const word = beat.phase === 'whole' ? 'WHOLE' : beat.phase === 'struck' ? 'STRUCK' : beat.phase === 'mending' ? 'MENDING' : 'MENDED'
    const pieces = beat.phase === 'whole' ? (b.prev?.pieces ?? 1) : b.pieces
    const piecesStr = `${close > .5 ? 1 : pieces} ${pieces === 1 || close > .5 ? 'PIECE' : 'PIECES'}`, wordStr = close > 0 ? 'NEW GLAZE' : word
    const key = `${b.key}|${lightKey(L)}`
    let out: Shaded, plateDirty: CellBounds | null | undefined
    if (!pure && prevLive && prevLive.key === key) {
      if (beat.reveal === prevLive.reveal && beat.fill === prevLive.fill && beat.part === prevLive.part && close === prevLive.close) {
        out = prevLive.shaded; plateDirty = null
      } else if (beat.part === 0 && prevLive.part === 0 && close === 0 && prevLive.close === 0) {
        const dbox = crackDirty(b, prevLive.reveal, prevLive.fill, beat.reveal, beat.fill)
        out = dbox ? shadeBreak(b, beat, close, L, { values: prevLive.shaded.values, tones: prevLive.shaded.tones, dirty: dbox }) : prevLive.shaded
        plateDirty = dbox
      } else {
        out = shadeBreak(b, beat, close, L)
      }
    } else {
      out = shadeBreak(b, beat, close, L)
    }
    const citeL = cite('GOLD REPAIR'), plateL = tonedLayer(out.values, out.tones)
    const redL = out.red.length ? layer(T.dots(out.red, 1), 'active') : null
    const piecesL = layer(T.text(piecesStr, 6, 135), 'mid'), wordL = layer(T.text(wordStr, 138, 135, { align: 'right' }), 'mid')
    const layers: Layer[] = [citeL, plateL, ...(redL ? [redL] : []), piecesL, wordL]
    if (!pure) {
      const prevId = prevLive?.id ?? 0, id = nextDirtyId++
      if (plateDirty !== undefined && prevLive) {
        citeL.dirty = null; plateL.dirty = plateDirty
        if (redL) redL.dirty = plateDirty
        piecesL.dirty = piecesStr === prevLive.piecesStr ? null : PIECES_BOX
        wordL.dirty = wordStr === prevLive.wordStr ? null : WORD_BOX
      }
      prevLive = { id, key, reveal: beat.reveal, fill: beat.fill, part: beat.part, close, piecesStr, wordStr, shaded: out }
      stampDirty(layers, prevId, id)
    }
    return layers
  },
}

/** A pristine break as one hash of its shard raster and crack order (Node and Chrome must agree, bit for bit). */
export function breakHash(c: number, b: number): number {
  const f = pristineBreak(c, b).f
  return fnvBytes(f.shard, fnvBytes(f.order))
}
if (typeof location !== 'undefined' && /[?&]probe=1(&|$)/.test(location.search)) {
  (globalThis as { __kintsugi?: unknown }).__kintsugi = { mode: () => kintsugiWorld().mode, taps: () => kintsugiWorld().mode === 'pristine' ? 0 : kintsugiWorld().live[1], frames: () => sampled, hash: breakHash }
}

/** The background warms as runners (Node checks drive them; in a page they run on their own from `layers`). */
const warmHooks = {
  ahead: (t: number, L: Light) => warmBakes(aheadBakes(t, L)),
  tap: (taps: number, b: Break, L: Light) => warmBakes(tapBakes(taps, b, L)),
  warmed: (seed: number) => !!warps.peek(fractureWarpKey(warpOf(seed))),
  /** The square the last frame lit of a cracked relief not baked yet (null: none so far). */
  partial: () => partCracked?.win ?? null,
  /** Forget the last live frame (a check's fresh mount). */
  forgetDrawn: () => { drewAt = -Infinity },
  tapSeed,
}
export const kintsugiHooks = { KIN, CYCLE, plateMask, breakOf, pristineBreak, beatAt, pristineAt, liveAt, kintsugiWorld, breakHash, shadeBreak, BAND, seamTone, lightOf, warm: warmHooks }
