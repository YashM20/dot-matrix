/**
 * MOSAIC · X-RAY BELT (#461, #506): a baggage scanner's belt. Three packed bags (`./mosaic-xray-bags.ts`) ride left
 * to right through a scan slit on an 18 s loop. Left of the slit a bag is a dim preview of what is packed in it; as it
 * crosses the slit its scan shows as a halftone (the dot grows with the density, the tone steps up with it), brightest
 * just past the slit (the sweep). Once a bag's flagged object is through, MOSAIC's dashed tag
 * box snaps onto it in red with the object's name beside it: the board's one red.
 *
 * Input: hold the belt to stop it, drag to move it under the finger, tap the flagged object to clear it (its box goes
 * grey). Keys: Space or Enter on the belt stops and starts it, the arrow keys step it (`scrub`), and the CLEAR button
 * clears the newest flag. Reduced motion holds the t = 0 frame; a tap or Space there runs the belt on to the next bag
 * (`playing`, #495), then the card is a still again.
 *
 * Without input a frame is a pure function of t mod 18 (the bag count aside), so the wrap is seamless and goldens
 * are stable. The visitor's stops, drags and clears are card state on the main thread: in the sampling worker the
 * card throws, so it samples on the main thread (`src/workers/client.ts`).
 */
import type { Control } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor, pureDraw, type WidgetContext } from '../types'
import { warmChain } from '../warm'
import { marching, rr, ui } from '../dot-controls'
import { clamp, hash01 } from '../../engine/math'
import { BAGS, bagDensity, bagDensityReady, coarseOf, stepAt, stepBagDensity, type Bag, type Box } from './mosaic-xray-bags'

const T = layoutFor(TILE)
const N = TILE.cols - 1, COLS = TILE.cols
/** The loop (s), the distance between bags (cells), the belt's length round the loop and its speed. */
export const P = 18
const D = 100, L = 3 * D, V = L / P
/** Time steps per second: belt time runs on a 1/120 s grid, so a position is an exact count of steps. */
const Q = 120
/** Card columns left of `SLIT` are inside the tunnel; from it on the X-ray shows. */
export const SLIT = 30
/** The belt's rails (rows) and the box input reads. */
const RAIL0 = 13, RAIL1 = 109
const BELT: [number, number, number, number] = [0, RAIL0 - 1, COLS, RAIL1 - RAIL0 + 3]
/** Where bag 0's left edge sits at belt time 0, and how far left of the card a bag waits off screen. */
const X0 = 56, OFF = 100
/** Belt time a reduced-motion still shows, and how far one advance from it runs (one bag) and how long that takes. */
const STILL = 0, STEP = D / V, STEP_S = 2

// ── the belt at a moment ────────────────────────────────────────────────────────────────────────────────────────
/** One bag on the card: its left column, its serial (bag j of the endless line, so a flag cleared once stays cleared). */
export interface Placed { bag: Bag; x: number; serial: number }
/** The bags on screen at belt time `s` (seconds, unbounded). */
export function placed(s: number): Placed[] {
  // in integer steps: cells × Q × P, so t and t + 18 land on the very same columns
  const n = Math.round(s * Q), unit = Q * P, out: Placed[] = []
  for (let k = 0; k < BAGS.length; k++) {
    const raw = n * L + (X0 - k * D + OFF) * unit, lap = Math.floor(raw / (L * unit))
    const x = Math.round((raw - lap * L * unit) / unit) - OFF, b = BAGS[k]
    if (x + b.w > 0 && x < COLS) out.push({ bag: b, x, serial: lap * BAGS.length + k })
  }
  return out
}
/** Bags whose left edge has crossed the slit by belt time `s`, counted from a round number. */
const scanned = (s: number) => 412 + Math.floor((Math.round(s * Q) * L / (Q * P) + X0 - SLIT) / D)

const CAP = .72
const cap = (s: string, col: number, row: number) => T.big(s, col, row, { lattice: CAP })
const TAG_H = 11
const tagW = (s: string) => Math.round(T.size(s)[0] * CAP) + 8
/** A flag on the card: the object's box (card cells), the snap (0 just through the slit, 1 settled), the caption box. */
export interface Shown { p: Placed; box: Box; snap: number; tag: Box; cleared: boolean }
/** The flags on screen at belt time `s`: an object's flag shows once the whole object is through the slit. */
export function flagsAt(s: number, cleared: ReadonlySet<number>): Shown[] {
  return placed(s).flatMap(p => {
    const { box: [a, b, c, d], name, tag } = p.bag.flag, y = p.bag.y
    const box: Box = [p.x + a, y + b, p.x + c, y + d]
    if (box[0] < SLIT || box[0] > N) return []
    const ty = tag === 'above' ? box[1] - 4 - TAG_H : box[3] + 5
    return [{ p, box, snap: Math.min(1, (box[0] - SLIT) / 10), tag: [box[0] - 2, ty, box[0] - 3 + tagW(name), ty + TAG_H - 1] as Box, cleared: cleared.has(p.serial) }]
  })
}

/** Tone of the four density steps. */
const TONES: readonly Tone[] = ['faint', 'mid', 'idle', 'value']
/** Dot size for a density: a halftone, small for a thin skin of cloth, full for metal. */
const sizeOf = (d: number) => .4 + .6 * clamp(d / .95) ** .6
/** Columns past the slit that the sweep lifts a step. */
const SWEEP = 4
/** Before the slit: a dim preview, cloth and bodies faint, dense parts a step up, all on smaller dots. */
const previewOf = (d: number, x: number, y: number): [number, number] =>
  d < .12 ? [-1, 0] : [d > .7 || (d > .55 && hash01(x * 151 + y, 5) < .5) ? 1 : 0, .26 + .4 * clamp(d / 1.05) ** .75]
/**
 * The X-ray of the bags at their places: one layer, its tone per cell. Cells under a flag's box line and caption stay
 * empty. Each bag's steps and sizes come from its density table and a hash in bag cells, so the texture rides with it.
 */
/**
 * A bag's look, worked out once: step and dot size per bag cell, for its scan and for its preview before the slit. The
 * clutter's cells are left empty there: it draws on its coarse sites instead (`sites`: bag cell of each site's top-left
 * cell, then its scan step and size and its preview step and size).
 */
interface Look { scan: Int8Array; scanSize: Float32Array; pre: Int8Array; preSize: Float32Array; sites: { x: number; y: number; scan: number; scanSize: number; pre: number; preSize: number }[] }
const looks = new Map<Bag, Look>()
function lookOf(bag: Bag): Look {
  let l = looks.get(bag)
  if (l) return l
  const a = bagDensity(bag), n = a.length
  l = { scan: new Int8Array(n).fill(-1), scanSize: new Float32Array(n), pre: new Int8Array(n).fill(-1), preSize: new Float32Array(n), sites: [] }
  for (let i = 0; i < n; i++) {
    const d = a[i], bx = i % bag.w, r = (i - bx) / bag.w, st = stepAt(d, bx, r);
    [l.pre[i], l.preSize[i]] = previewOf(d, bx, r)
    if (st < 0) continue
    // cloth: the thicker the pile, the more of its dots show a step up, so a soft mass reads as a speckled halftone
    l.scan[i] = st + (st === 0 && hash01(bx * 73 + r * 197, 9) < clamp((d - .13) / .3) * .75 ? 1 : 0); l.scanSize[i] = sizeOf(d)
  }
  for (const { x, y, d } of coarseOf(bag)) {
    for (const i of [y * bag.w + x, y * bag.w + x + 1, (y + 1) * bag.w + x, (y + 1) * bag.w + x + 1]) l.scan[i] = l.pre[i] = -1
    const [pre, preSize] = previewOf(d, x, y)
    l.sites.push({ x, y, scan: stepAt(d, x, y), scanSize: sizeOf(d), pre, preSize })
  }
  looks.set(bag, l)
  return l
}
/** Dot size of a coarse site, in card dots: two cells apart, so a full one nearly meets its neighbours. */
const COARSE = 1.9
const stepsBuf = new Int8Array(COLS * COLS), sizesBuf = new Float32Array(COLS * COLS), cutBuf = new Uint8Array(COLS * COLS)
function xray(bags: Placed[], flags: Shown[]): Layer[] {
  // whole-card arrays (row r of the card at r * COLS), so the sampler reads them straight (`Field.cells`)
  const y0 = RAIL0 + 1, steps = stepsBuf, sizes = sizesBuf, cut = cutBuf
  steps.fill(-1); sizes.fill(0); cut.fill(0)
  for (const { bag, x } of bags) {
    const l = lookOf(bag), c0 = Math.max(0, x), c1 = Math.min(COLS, x + bag.w)
    for (let r = 0; r < bag.h; r++) {
      const row = (bag.y + r) * COLS, src = r * bag.w - x
      for (let c = c0; c < c1; c++) {
        const j = src + c, i = row + c
        if (c < SLIT) { steps[i] = l.pre[j]; sizes[i] = l.preSize[j]; continue }
        if (l.scan[j] < 0) continue
        // the sweep: just past the slit every dot is a step brighter and a little bigger
        const swept = c - SLIT < SWEEP
        steps[i] = swept ? Math.min(3, l.scan[j] + 1) : l.scan[j]; sizes[i] = swept ? Math.min(1, l.scanSize[j] * 1.15) : l.scanSize[j]
      }
    }
  }
  // clear the tag's caption box and the line the dashed box runs on
  for (const f of flags) {
    const pad = pads(f), [a, b, c, d] = f.box
    for (let r = Math.max(y0, b - pad); r <= Math.min(RAIL1 - 1, d + pad); r++) for (let col = Math.max(0, a - pad); col <= Math.min(N, c + pad); col++) {
      const edge = r === b - pad || r === d + pad || col === a - pad || col === c + pad
      if (edge) { steps[r * COLS + col] = -1; cut[r * COLS + col] = 1 }
    }
    if (!tagOn(f)) continue
    const [ta, tb, tc, td] = f.tag
    for (let r = Math.max(y0, tb); r <= Math.min(RAIL1 - 1, td); r++) for (let col = Math.max(0, ta); col <= Math.min(N, tc); col++) { steps[r * COLS + col] = -1; cut[r * COLS + col] = 1 }
  }
  for (let i = 0; i < sizes.length; i++) if (steps[i] < 0) sizes[i] = 0
  const at = (u: number, v: number) => {
    const c = Math.round(u * N), r = Math.round(v * N)
    return c < 0 || c > N || r < y0 || r >= RAIL1 ? -1 : r * COLS + c
  }
  const field: Field = (u, v) => { const i = at(u, v); return i < 0 ? 0 : sizes[i] }
  field.bounds = [0, y0, N, RAIL1 - 1]
  field.cells = { data: sizes, cols: COLS, rows: COLS, mask: steps, tones: steps }
  return [{ field, toneOf: (_, u, v) => { const i = at(u, v); return i < 0 ? undefined : TONES[steps[i]] } }, ...clutter(bags, cut)]
}
/**
 * The bags' clutter on its coarse sites, by the same rules as the cells: a preview before the slit, the sweep past it.
 * One sites layer per step (a `toneOf` sites layer would emit its dots in another order than its split form).
 */
function clutter(bags: Placed[], cut: Uint8Array): Layer[] {
  const sites: [number, number][][] = TONES.map(() => []), sizes = new Map<number, number>()
  for (const { bag, x } of bags) for (const q of lookOf(bag).sites) {
    const c = x + q.x, r = bag.y + q.y, i = r * COLS + c
    if (c < 0 || c + 1 > N || r <= RAIL0 || r + 1 >= RAIL1 || cut[i] || cut[i + 1] || cut[i + COLS] || cut[i + COLS + 1]) continue
    const pre = c < SLIT, swept = !pre && c - SLIT < SWEEP, st = pre ? q.pre : q.scan
    if (st < 0) continue
    // a preview site is drawn smaller, so the coarse sites stay as dim as the cells round them before the slit
    sites[swept ? Math.min(3, st + 1) : st].push([c + .5, r + .5])
    sizes.set((c * 2 + 1) * 1000 + r * 2 + 1, pre ? q.preSize * .6 : swept ? Math.min(1, q.scanSize * 1.15) : q.scanSize)
  }
  const field: Field = (u, v) => sizes.get(Math.round(u * N * 2) * 1000 + Math.round(v * N * 2)) ?? 0
  return TONES.map((tone, k) => ({ field, sites: sites[k], size: COARSE, tone }))
}
/** The caption tag shows once the box has snapped on, while the whole tag fits on the card. */
const tagOn = (f: Shown) => f.snap >= 1 && f.tag[2] <= N
/** The flag box's distance from the object: wide as it arrives, two cells once it has snapped on. */
const pads = (f: Shown) => 2 + Math.round(6 * (1 - f.snap))

/** Everything on the card below the label row at belt time `s`. */
export function beltLayers(s: number, cleared: ReadonlySet<number>, running: boolean): Layer[] {
  const bags = placed(s), flags = flagsAt(s, cleared), shift = Math.round(s * Q) * L / (Q * P)
  const inBag = (x: number, y: number) => bags.some(({ bag, x: bx }) => x >= bx && x < bx + bag.w && y >= bag.y && y < bag.y + bag.h)
  const slit = T.dotLine(SLIT - 1, RAIL0 + 2, SLIT - 1, RAIL1 - 2, { spacing: 2, size: 1 }).sites!
  const newest = flags.reduce<Shown | undefined>((m, f) => (!m || f.box[0] < m.box[0] ? f : m), undefined)
  return [
    // the belt's two rails, their dots riding along with it
    ...[RAIL0, RAIL1].map(y => layer(T.dotLine(0, y, N, y, { spacing: 3, size: 1.1, from: shift % 3 }), 'faint')),
    // the slit: lit where a bag is passing through it
    layer(T.dots(slit.filter(([x, y]) => !inBag(x + 1, y)), 1), 'mid'), layer(T.dots(slit.filter(([x, y]) => inBag(x + 1, y)), 1), 'value'),
    layer(T.dots([[SLIT - 1, RAIL0 - 3], [SLIT - 1, RAIL1 + 3]], 1.6), 'value'),
    ...xray(bags, flags),
    ...flags.flatMap(f => {
      const pad = pads(f), [a, b, c, d] = f.box, [ta, tb] = f.tag
      return [
        layer(T.box(a - pad, b - pad, c - a + 1 + 2 * pad, d - b + 1 + 2 * pad, 2), f.cleared ? 'idle' : 'active'),
        ...(!tagOn(f) ? [] : [layer(T.box(ta, tb, tagW(f.p.bag.flag.name), TAG_H, 2), 'idle'), layer(cap(f.p.bag.flag.name, ta + 4, tb + 3), 'value')]),
      ]
    }),
    // the readout: the belt, the bag count, the newest flag
    ...([['BELT', running ? 'RUN' : 'HOLD', 1], ['BAGS', String(scanned(s)).padStart(4, '0'), 47], ['ALERT', newest ? (newest.cleared ? 'CLEAR' : newest.p.bag.flag.name) : 'NONE', 93]] as const).flatMap(([k, v, x]) => [
      layer(cap(k, x, 120), 'idle'), layer(T.big(v, x, 130, { lattice: 1.1 })),
    ]),
    layer(T.vrule(41, 119, 22), 'faint'), layer(T.vrule(87, 119, 22), 'faint'),
  ]
}

// ── input ───────────────────────────────────────────────────────────────────────────────────────────────────────
interface Touch { lx: number; ly: number; moved: number; t0: number }
/**
 * `off`: seconds the visitor has moved the belt (stops and drags); `paused`: stopped from the keyboard; `rmOff`: the
 * advances a reduced-motion still has run; `run`: board time the running advance started; `wait`: an advance asked
 * for in a still, timed by the next clocked frame.
 */
const S = {
  lastT: -Infinity, off: 0, paused: false, rmOff: 0, run: null as number | null, wait: false,
  touches: new Map<number | string, Touch>(), taps: new Set<string>(), cleared: new Set<number>(), held: { belt: false, clear: false },
}
/** Forget every stop, drag, clear and touch (a fresh board clock, and the checks). */
export function resetXray() {
  S.lastT = -Infinity; S.off = 0; S.paused = false; S.rmOff = 0; S.run = null; S.wait = false
  S.touches.clear(); S.taps.clear(); S.cleared.clear(); S.held.belt = false; S.held.clear = false
}
/** Under reduced motion the host runs the clock while an advance is under way (#495). */
export const xrayPlaying = () => S.wait || S.run !== null

/** Belt time at board time t. */
function beltTime(ctx: WidgetContext, rm: boolean): number {
  const scrub = (ctx.data.scrub ?? 0) * P
  if (!rm) return ctx.t + S.off + scrub
  const run = S.run === null ? 0 : Math.min(STEP, (Math.max(0, ctx.t - S.run) * STEP) / STEP_S)
  return STILL + S.rmOff + run + S.off + scrub
}
/** Clear the flag at card cell (x, y), if one shows there. */
function clearAt(s: number, x: number, y: number): boolean {
  const f = flagsAt(s, S.cleared).find(({ box: [a, b, c, d] }) => x >= a - 4 && x <= c + 4 && y >= b - 4 && y <= d + 4)
  if (!f) return false
  S.cleared.add(f.p.serial)
  if (S.cleared.size > 64) S.cleared.delete(S.cleared.values().next().value!)
  return true
}
/** The newest flag still up: what the CLEAR key clears. */
const newestUp = (s: number) => flagsAt(s, S.cleared).filter(f => !f.cleared).sort((a, b) => a.box[0] - b.box[0])[0]
/** Run a still on to the next bag. */
const advance = (clocked: boolean, t: number) => { if (S.run !== null) return; if (clocked) S.run = t; else S.wait = true }

/** True once the visitor has stopped, dragged, cleared or held the belt (stays on main thread). */
export const xrayHasState = (): boolean => S.off !== 0 || S.paused || S.rmOff !== 0 || S.run !== null || S.wait || S.cleared.size > 0 || S.touches.size > 0 || S.held.belt || S.held.clear
/** Warm the density and look tables for the bags shown at frame 0 in bounded row slices (#781). */
export function prepareXray(data: Record<string, number>) {
  const s = (data.scrub ?? 0) * P, steps: (() => boolean)[] = []
  for (const { bag } of placed(s)) {
    if (!bagDensityReady(bag)) steps.push(() => stepBagDensity(bag, 15))
    if (!looks.has(bag)) steps.push(() => (lookOf(bag), false))
  }
  return warmChain(steps)
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** Read this frame's input into `S`. Returns the belt time to draw and whether the belt is running. */
export function xrayInput(ctx: WidgetContext): { s: number; running: boolean } {
  const rm = !!ctx.reducedMotion
  if (IN_WORKER) return { s: beltTime(ctx, rm), running: !rm }
  const clocked = !rm || !!ctx.playing, t = ctx.t, pointers = ctx.pointers ?? []
  const down = pointers.some(p => p.down && !p.up)
  if (clocked) {
    // a frame at t = 0 while the clock runs is a probe (a first frame for GPU passes): it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return { s: beltTime(ctx, rm), running: !rm }
    if (!rm && t < S.lastT - .5) resetXray()
    if (S.wait) { S.wait = false; S.run = t }
    const dt = t - S.lastT
    // a stopped belt: its time stands still while the board clock runs on; on a fresh hold after worker frames
    // (S.lastT stale, not paused or already holding), charge only the hold time since pointer-down (#811)
    if (!rm && (S.paused || down) && dt > 0 && Number.isFinite(dt)) {
      if (S.paused || S.touches.size > 0) S.off -= dt
      else {
        let tDown = t
        for (const p of pointers) if (p.down && !p.up && Number.isFinite(p.tDown) && p.tDown < tDown) tDown = p.tDown
        S.off -= Math.max(0, t - Math.max(S.lastT, tDown))
      }
    }
    // a hold that lifted during this interval kept the belt still up to the lift
    else if (!rm && dt > 0 && Number.isFinite(dt)) {
      const lift = pointers.reduce((m, p) => (!p.down && S.touches.has(p.id) ? Math.max(m, p.tUp) : m), -Infinity)
      if (lift > S.lastT) S.off -= Math.min(dt, lift - S.lastT)
    }
    if (S.run !== null && t - S.run >= STEP_S) { S.rmOff += STEP; S.run = null }
    S.lastT = t
  }
  let s = beltTime(ctx, rm)
  const seen = new Set<number | string>()
  const tap = (x: number, y: number) => { if (!clearAt(s, x, y) && rm) advance(clocked, t) }
  for (const p of pointers) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let k = S.touches.get(p.id)
      if (!k) S.touches.set(p.id, (k = { lx: p.x, ly: p.y, moved: 0, t0: t }))
      // the belt follows the finger, cell for cell
      k.moved += Math.abs(p.x - k.lx); S.off += (p.x - k.lx) / V; k.lx = p.x; k.ly = p.y
      continue
    }
    const k = S.touches.get(p.id), id = `${p.id}:${p.tDown}`
    if (k) { if (k.moved <= 2 && (!clocked || t - k.t0 < .5)) tap(k.lx, k.ly); S.touches.delete(p.id); S.taps.add(id) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(id)) { tap(p.x, p.y); S.taps.add(id) }
  }
  // a touch gone without a frame of its lift still counts as a tap (a still is sampled only on a change)
  for (const [id, k] of S.touches) if (!seen.has(id)) { if (k.moved <= 2 && (!clocked || t - k.t0 < .5)) tap(k.lx, k.ly); S.touches.delete(id) }
  if (S.taps.size > 32) S.taps.clear()
  s = beltTime(ctx, rm)
  // keys: Space / Enter on the belt stops and starts it (a still: runs on to the next bag); the CLEAR button clears.
  // A pointer press also raises the belt button, so a rise counts only from the keyboard (or in a still without pointers)
  const keyed = (k: 'belt' | 'clear') => {
    const on = (ctx.data[k] ?? 0) >= .5, rise = on && !S.held[k]
    S.held[k] = on
    // in a still a hovering mouse is no press: only a pointer that is down or just lifted raised the button
    return rise && (clocked ? ctx.focus === k && !down : !pointers.some(p => p.down || p.up))
  }
  if (keyed('belt')) { if (rm) advance(clocked, t); else S.paused = !S.paused }
  if (keyed('clear')) { const f = newestUp(s); if (f) S.cleared.add(f.p.serial) }
  return { s, running: rm ? S.run !== null || S.wait : !(S.paused || down) }
}
/** The cleared serials, for drawing. */
export const clearedFlags = (): ReadonlySet<number> => S.cleared

export const xrayControls: Control[] = [
  { key: 'scrub', kind: 'crank', min: 0, max: 1, wrap: true, step: 1 / 36, perTurn: 1, box: BELT, label: 'Belt position: the arrow keys step the belt', valueText: v => `${Math.round(v * P * 2) / 2} s` },
  { key: 'clear', kind: 'button', box: [SLIT, BELT[1], COLS - SLIT, BELT[3]], label: 'Clear the newest flagged item' },
  { key: 'belt', kind: 'button', gesture: 'surface', box: BELT, label: 'X-ray belt: hold to stop it, drag to move it, tap a flagged item to clear it, Space to stop and start it' },
]

/** The card below its label row: input, the belt, focus rings. */
export function xrayLayers(ctx: WidgetContext): Layer[] {
  // a pure draw (#565: describe(), an export, X-ray) reads the belt as it stands and takes no input
  const rm = !!ctx.reducedMotion, { s, running } = pureDraw(ctx) ? { s: beltTime(ctx, rm), running: rm ? S.run !== null || S.wait : !S.paused } : xrayInput(ctx)
  const clock = rm ? 0 : ctx.t
  const up = ui(ctx, 'clear').focus ? newestUp(s) : undefined
  return [
    ...beltLayers(s, S.cleared, running),
    ...(ui(ctx, 'belt').focus || ui(ctx, 'scrub').focus ? [marching(rr(3, RAIL0 + 3, N - 6, RAIL1 - RAIL0 - 6, 4), clock, 0)] : []),
    ...(up ? [marching(rr(up.box[0] - 4, up.box[1] - 4, up.box[2] - up.box[0] + 8, up.box[3] - up.box[1] + 8, 3), clock, 0)] : []),
  ]
}
