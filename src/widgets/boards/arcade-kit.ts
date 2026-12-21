/**
 * The card runtime shared by the arcade board's games (#131): input, the clock, pausing, the attract loop, best
 * scores and the text overlays. A game itself is a pure sim (src/game/mini); this turns frame contexts into steps.
 *
 * - Attract: until the first press the card plays the autopilot, a pure function of `t` (looped), so goldens and
 *   snapshots are stable. The first press starts a game from a fresh seed; the press itself is not a move.
 * - Input: a `press` game reads pointer presses (`tDown`, timed to the step) and keyboard presses (the button
 *   control's `data[key]` going up while no pointer is down). A `side` game reads a wrapping knob whose value
 *   steps by one per tap on either half or per arrow key: +1 is the right, -1 the left.
 * - Clock: steps run at 60 Hz from the board clock. When `t` runs backwards or jumps (the card left the screen, the
 *   page was hidden) the game pauses until the next press. Under reduced motion the card host runs no clock (every
 *   frame is a still at t = 0), so the attract loop holds one settled frame (`still`) and a `side` game (turn-based)
 *   takes one step per move. A `press` game needs time: a press starts it (or resumes it) and waits, and a card that
 *   declares `playing` (WidgetPreset) gets the host's clock back for that game, its frames marked `ctx.playing` (#495).
 *   A still never moves a timed game on, since describe() samples every card as a reduced-motion still too.
 * - Threads: a game lives on the main thread with the input. The attract loop is a pure function of `t`, so the
 *   sampling worker draws it while nobody plays and no best is stored (the worker can't read the best, it draws 0):
 *   a card's `localState` asks `local()` and keeps every other frame here (#707, as CREST does since #781). A press
 *   reaches the main thread first: hover, a press or focus engages the card, and a card page's held key draws its
 *   next frame here.
 */
import { sharedClock } from '../../engine/clock'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { Field, Layer, Tone } from '../../engine/types'
import { DT, type MiniGame, type MiniInput, type MiniState } from '../../game/mini/types'
import { clock, marching, rr, ui } from '../dot-controls'
import { TILE, layer, layoutFor, pureDraw, type WidgetContext } from '../types'

export const T = layoutFor(TILE)
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** How far (s) this thread's attract demo stays behind the board clock while the worker draws: a card taking turns
 *  draws up to a frame late, and a demo ahead of its frame would start the loop over. */
const DEMO_LAG = .1

// ── best scores on this device ──────────────────────────────────────────────────────────────────────────
const BEST_KEY = 'dot480:games', MAX_SCORE = 99999
let bests: Record<string, number> | undefined
function loadBests(): Record<string, number> {
  if (bests) return bests
  bests = {}
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(BEST_KEY) ?? 'null') as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
      for (const [k, v] of Object.entries(raw)) if (/^[a-z]{1,16}$/.test(k) && Number.isFinite(v)) bests[k] = Math.max(0, Math.min(MAX_SCORE, Math.round(v as number)))
  } catch { /* private mode, bad JSON */ }
  return bests
}
export const bestOf = (id: string) => loadBests()[id] ?? 0
/** Read the bests from storage again. In Node (no localStorage) that drops the ones a check kept in memory (#857). */
export const forgetBests = () => { bests = undefined }
/** Keep `score` if it beats the stored best; true when it does. */
export function saveBest(id: string, score: number): boolean {
  const b = loadBests()
  if (score <= (b[id] ?? 0)) return false
  b[id] = Math.min(MAX_SCORE, score)
  try { globalThis.localStorage?.setItem(BEST_KEY, JSON.stringify(b)) } catch { /* storage full / disabled */ }
  return true
}

// ── the session ─────────────────────────────────────────────────────────────────────────────────────────
export type Mode = 'attract' | 'play' | 'paused' | 'over'
export interface View<S> {
  s: S
  mode: Mode
  best: number
  /** The game that just ended set a new best. */
  record: boolean
}
export interface SessionOptions {
  /** Control key the game reads. */
  key: string
  kind: 'press' | 'side'
  /** Attract loop length (s) and seed. */
  loop: number
  seed: number
  /** The moment of the attract loop (s) that reduced motion holds: the game in full swing, not its empty start. */
  still: number
}
/** Knob range of a `side` game (it wraps, so only the step direction matters). */
export const SIDE_N = 8
/** A gap longer than this between frames (s) pauses the game. */
const MAX_GAP = .4, MAX_STEPS = 30, OVER_IDLE = 15

interface Pending { at: number; input: MiniInput }
export interface Session<S> {
  frame(ctx: WidgetContext): View<S>
  reset(): void
  /** A game is under way (not the attract loop, paused or over): what a card's `playing` reports to the host. */
  playing(): boolean
  /**
   * The card's frames must be drawn on the main thread (a card's `localState`): anything but the attract loop, or a
   * stored best the worker can't read. While it says no, the worker draws, and this keeps the attract demo up with
   * the board clock (a few steps a frame, no drawing), so the first frame drawn here again doesn't replay a whole loop.
   */
  local(): boolean
}

export function session<S extends MiniState>(game: MiniGame<S>, o: SessionOptions): Session<S> {
  let mode: Mode = 'attract', s: S | undefined, lastT = 0, acc = 0, games = 0, record = false, overAt = 0
  let held = false, lastDown = -Infinity, lastSide: number | undefined, pending: Pending[] = [], demo: S | undefined
  const attractAt = (t: number): S => {
    const target = Math.floor((((t % o.loop) + o.loop) % o.loop) / DT + 1e-6)
    if (!demo || demo.frame > target) demo = game.create(o.seed)
    while (demo.frame < target) game.step(demo, game.bot(demo))
    return demo
  }
  /**
   * This frame's inputs, each with the board-clock time it happened (keyboard: the frame's time). In a still the clock
   * stands (every press may carry the same `tDown`, often 0), so there a press is the button's data going up, which a
   * pointer press sets too (#495).
   */
  const read = (ctx: WidgetContext, still: boolean): Pending[] => {
    const out: Pending[] = [], ps = ctx.pointers ?? []
    if (o.kind === 'side') {
      const v = Math.round(ctx.data[o.key] ?? 0)
      if (lastSide !== undefined && v !== lastSide) {
        const d = (((v - lastSide) % SIDE_N) + SIDE_N) % SIDE_N
        out.push({ at: ctx.t, input: d <= SIDE_N / 2 ? 1 : -1 })
      }
      lastSide = v
      return out
    }
    let newest = lastDown
    for (const p of ps) if (p.tDown > lastDown && p.tDown > 0) { if (!still) out.push({ at: p.tDown, input: 1 }); if (p.tDown > newest) newest = p.tDown }
    const recent = !still && ps.some(p => p.down || ctx.t - p.tDown < .35)
    const on = (ctx.data[o.key] ?? 0) >= .5
    if (on && !held && !recent) out.push({ at: ctx.t, input: 1 })
    held = on; lastDown = newest
    return out.sort((a, b) => a.at - b.at)
  }
  /** A new game. From a still, a timed game waits for the clock (`lastT` NaN: its first clocked frame only sets it). */
  const start = (t: number) => { s = game.create(o.seed + 7919 * ++games); mode = 'play'; lastT = t; acc = 0; record = false; pending = [] }
  const view = (st: S, m: Mode): View<S> => ({ s: st, mode: m, best: bestOf(game.id), record })

  return {
    playing: () => mode === 'play',
    reset() { mode = 'attract'; s = undefined; demo = undefined; games = 0; held = false; lastDown = -Infinity; lastSide = undefined; pending = [] },
    local() {
      if (mode !== 'attract' || bestOf(game.id) > 0) return true
      const now = sharedClock().time() - DEMO_LAG
      if (now > 0) attractAt(now)
      return false
    },
    frame(ctx) {
      // a still: reduced motion with no clock (t = 0). A reduced-motion frame the host clocks for a game is not one
      const t = ctx.t, still = !!ctx.reducedMotion && !ctx.playing
      // the sampling worker only gets the frames `local()` lets go: the attract loop, best 0. It reads no input
      if (IN_WORKER) return view(attractAt(still ? o.still : t), 'attract')
      // a pure draw (#565: describe(), an export, X-ray) shows the game as it stands and reads no input
      if (pureDraw(ctx)) return mode === 'attract' || !s ? view(attractAt(still ? o.still : t), 'attract') : view(s, mode)
      const ins = read(ctx, still), turnBased = o.kind === 'side'
      const wait = still && !turnBased ? NaN : t
      if (mode === 'attract') {
        if (!ins.length) return view(attractAt(still ? o.still : t), 'attract')
        start(wait)
        return view(s!, 'play')
      }
      const g = s!
      if (mode === 'over') {
        if (ins.length && (still || t - overAt > .5)) { start(wait); return view(s!, 'play') }
        if (!still && t - overAt > OVER_IDLE) { mode = 'attract'; return view(attractAt(t), 'attract') }
        return view(g, 'over')
      }
      if (mode === 'paused') {
        if (ins.length) { mode = 'play'; lastT = wait; acc = 0; pending = [] }
        return view(g, mode)
      }
      // play
      if (still) {
        if (turnBased) for (const i of ins) game.step(g, i.input)
        else {
          // no clock: a press resumes a held game once the clock comes back; until then it shows as paused, unless it
          // is waiting for its first clocked frame. Nothing moves, so a describe() still mid-game changes nothing
          if (ins.length) { lastT = NaN; acc = 0; pending = [] }
          return view(g, Number.isNaN(lastT) ? 'play' : 'paused')
        }
      } else {
        if (Number.isNaN(lastT)) lastT = t
        const gap = t - lastT
        if (gap < 0 || gap > MAX_GAP) { mode = 'paused'; lastT = t; pending = []; return view(g, 'paused') }
        const t0 = lastT
        lastT = t; acc += gap; pending.push(...ins)
        const n = Math.min(MAX_STEPS, Math.floor(acc / DT + 1e-6))
        acc = n === MAX_STEPS ? 0 : acc - n * DT
        for (let k = 1; k <= n && !g.over; k++) {
          // an input belongs to the first step at or after the moment it happened
          const i = pending.length && (pending[0].at <= t0 + k * DT || k === n) ? pending.shift()!.input : 0
          game.step(g, i)
        }
      }
      if (g.over) { mode = 'over'; overAt = t; record = saveBest(game.id, g.score) }
      return view(g, mode)
    },
  }
}

// ── drawing helpers ─────────────────────────────────────────────────────────────────────────────────────
/** The play area under the label row, and the focus ring that marches round it (DESIGN.md › Interaction). */
export const PLAY_BOX: [number, number, number, number] = [0, 12, 144, 132]
export const focusRing = (ctx: WidgetContext, key: string): Layer[] => { const s = ui(ctx, key); return s.focus ? [marching(rr(3, 14, 137, 127, 6), clock(s, ctx.t), 0)] : [] }
/** Score (or best) top right, in the label row. */
export const corner = (str: string): Layer => layer(T.text(str, 143, 0, { align: 'right' }), 'idle')

/** Card rows a layer's dot covers, so an overlay can clear a band of the field under its text. */
function rowsOf(l: Layer): (v: number) => [number, number] {
  const k = typeof l.lattice === 'number' ? l.lattice : Array.isArray(l.lattice) ? l.lattice[1] : 1, oy = l.origin?.[1] ?? 0
  const rows = latticeGrid(TILE, l.lattice ?? 1, l.origin ?? [0, 0]).rows
  return v => { const r = Math.round(v * (rows - 1)); return [oy + r * k, oy + (r + 1) * k] }
}
/** `layers` with nothing drawn in card rows [y0, y1], and every tone dropped to `faint`: the game behind a message. */
export function behind(layers: Layer[], y0: number, y1: number): Layer[] {
  return layers.map(l => {
    if (l.sites) return { ...l, tone: 'faint' as Tone, toneOf: undefined, sites: l.sites.filter(([, y]) => y < y0 - 2 || y > y1 + 2) }
    const span = rowsOf(l), f = l.field, field: Field = (u, v) => { const [a, b] = span(v); return b <= y0 || a >= y1 ? f(u, v) : 0 }
    // keep the window, so the sampler still scans only where the field can be lit
    if (f.bounds) field.bounds = f.bounds
    return { ...l, tone: 'faint' as Tone, toneOf: undefined, field }
  })
}
/** Centred lines from `row` down: the first at body size, the rest at label size. */
export function message(lines: string[], row: number, tones: Tone[] = ['value', 'idle', 'mid']): Layer[] {
  const out: Layer[] = []
  let y = row
  lines.forEach((s, i) => {
    if (!s) { y += 6; return }
    const k = i === 0 ? 1.3 : 1
    // label-size lines stay on the card grid (a bounded field); only the first line sits on a coarser lattice
    out.push(layer(k === 1 ? T.text(s, 72, y, { align: 'center' }) : T.big(s, 72, y, { lattice: k, align: 'center' }), tones[Math.min(i, tones.length - 1)]))
    y += Math.ceil(7 * k) + 4
  })
  return out
}
/** Overlay text for the modes that pause play: title, paused, game over. `end` names how the game ended. */
export function overlay<S extends MiniState>(v: View<S>, howTo: string[], end: string): string[] | undefined {
  if (v.mode === 'paused') return ['PAUSED', '', 'TAP TO GO ON']
  if (v.mode === 'over') return [end, '', `SCORE ${v.s.score}`, v.record ? 'NEW BEST' : `BEST ${v.best}`, '', 'TAP TO PLAY AGAIN']
  if (v.mode === 'attract') return ['TAP TO PLAY', '', ...howTo]
  return undefined
}
/** The game's layers under its overlay (if any), with the focus ring and the corner score. */
export function frame<S extends MiniState>(ctx: WidgetContext, key: string, v: View<S>, game: Layer[], lines: string[] | undefined, band: [number, number]): Layer[] {
  const top = v.mode === 'attract' ? `BEST ${v.best}` : `${v.s.score}`
  if (!lines) return [...game, corner(top), ...focusRing(ctx, key)]
  // the attract loop keeps its tones and only clears the band; a pause or game over dims the board behind the words
  const back = v.mode === 'attract' ? game.map(l => cut(l, band[0], band[1])) : behind(game, band[0], band[1])
  return [...back, ...message(lines, band[0] + 3), corner(top), ...focusRing(ctx, key)]
}
/** One layer with nothing in card rows [y0, y1], its tone kept. */
function cut(l: Layer, y0: number, y1: number): Layer {
  const [b] = behind([l], y0, y1)
  return { ...b, tone: l.tone, toneOf: l.toneOf }
}
