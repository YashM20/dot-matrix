/**
 * Board · DESK · a label maker (#618): the embossing kind, a wheel of letters and a trigger, punching white letters
 * into red tape.
 *
 * Turn the wheel to a letter (drag it round, or the arrow keys) and squeeze PUNCH (tap, Space or Enter): the die
 * presses the letter into the tape and the tape steps out to the left by one letter. On the card's page a typed word
 * cuts a new label and the machine punches it letter by letter, the wheel turning to each one. The tape is the
 * board's one red; the letters are raised out of it, one font pixel per 3 × 3 cells (the tape's own lattice).
 *
 * Without input the card punches three short labels in turn, a pure function of t. The first turn or squeeze hands it
 * over: the tape keeps what it holds and the wheel stays on the letter it shows (it turns by what the visitor turns,
 * so what the hub shows is what punches). Reduced motion holds a finished label; a squeeze punches at once.
 *
 * The tape and the wheel are card state on the main thread (the worker build stubs the desk board). A pure draw
 * (#565) draws them as they stand and changes nothing.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { GLYPH_ADVANCE, glyph } from '../../engine/fields/bitmapFont'
import { textOf } from '../../data/text'
import { TAU, TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { circle, marching, rr, ui } from '../dot-controls'
import { ease, pressReader } from './desk-kit'
import { dcos, dsin } from '../../engine/noise/trig'

const T = layoutFor(TILE)
type Pt = [number, number]
export const LABEL_ID = 'desk-label'
/** The wheel's letters, in order round it. A space punches a blank. */
export const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '
const N = CHARS.length
/** The tape on its own lattice (`K` cells a site): top row (cells), lattice rows, the letters' first row; the die's lattice column. */
export const K = 3, TAPE = { y: 14, rows: 11, glyphRow: 2, die: 36 } as const
const LC = Math.floor(TILE.cols / K)
/** The wheel: centre, tick radius, knurl radius. The trigger's box. */
export const WHEEL = { cx: 44, cy: 100, r: 30, knurl: 36 } as const
export const TRIGGER = { x: 102, y: 66, w: 26, h: 62 } as const
/** The head the tape comes out of, round the reel, its left edge on the die. */
export const HEAD = { x: K * TAPE.die + 3, y: 8, w: 141 - K * TAPE.die - 3, h: 44 } as const
/** Seconds: between auto punches, the wheel's turn before one, a squeeze, the tape's step after one. */
export const STEP = .45, TURN = .28, SQUEEZE = .12, FEED = .15
/** Letters the tape keeps. */
const KEEP = 24

export const labelControls: Control[] = [
  { key: 'wheel', kind: 'crank', box: [WHEEL.cx - WHEEL.knurl - 2, WHEEL.cy - WHEEL.knurl - 2, 2 * WHEEL.knurl + 4, 2 * WHEEL.knurl + 4], min: 0, max: N, step: 1, wrap: true, perTurn: N, label: 'Letter wheel: turn it to pick a letter', valueText: () => `letter ${charName(S.shown)}` },
  { key: 'punch', kind: 'button', box: [TRIGGER.x - 4, TRIGGER.y - 4, TRIGGER.w + 8, TRIGGER.h + 8], label: 'Punch the letter into the tape' },
]
const charName = (i: number) => (CHARS[mod(i, N)] === ' ' ? 'space' : CHARS[mod(i, N)])
const mod = (a: number, n: number) => ((a % n) + n) % n
/** The shortest turn from wheel position a to b (letters, either way round). */
const turn = (a: number, b: number) => { const d = mod(b - a, N); return d > N / 2 ? d - N : d }

// ── the machine ───────────────────────────────────────────────────────────────
/** A punch: the letter and the board time the die strikes (-Infinity: long done). */
interface Punch { ch: string; at: number }
/** Wheel letter index for a character ('?' and the like turn to the space). */
const indexOf = (ch: string) => { const i = CHARS.indexOf(ch); return i < 0 ? N - 1 : i }

/** The demo's labels, punched in turn, each `WORD` seconds. */
const WORDS = ['DESK', 'INBOX', 'HELLO'], WORD = 6.5, LEAD = .6
/** The loop starts `SHIFT` seconds into it, so t = 0 (and the still) shows the first label punched. */
const SHIFT = WORD - .5
export const LABEL_LOOP = WORDS.length * WORD, LABEL_STILL = 0
/** The demo at board time t: this label's punches so far and where the wheel is. A pure function of t. */
export function demoAt(t: number): { tape: Punch[]; wheel: number } {
  const n = Math.floor((t + SHIFT) / WORD), word = WORDS[mod(n, WORDS.length)], prev = WORDS[mod(n - 1, WORDS.length)]
  const at = (i: number) => n * WORD + LEAD + i * STEP - SHIFT
  const tape = [...word].map((ch, i) => ({ ch, at: at(i) })).filter(p => p.at <= t)
  return { tape, wheel: wheelOver([...word].map((ch, i) => ({ ch, at: at(i) })), t, indexOf(prev[prev.length - 1])) }
}
/** Where the wheel stands at t over a run of punches: on each letter by its strike, turning in the `TURN` before. */
function wheelOver(run: Punch[], t: number, start: number): number {
  let pos = start
  for (const p of run) {
    const to = indexOf(p.ch), k = ease((t - (p.at - TURN)) / (TURN - .06))
    if (t < p.at - TURN) return pos
    pos = k >= 1 ? to : pos + turn(pos, to) * k
    if (k < 1) return pos
  }
  return pos
}

// ── state ─────────────────────────────────────────────────────────────────────
/**
 * `own`: a visitor has turned, squeezed or typed. `tape`: the label's punches. `shown`: the wheel's letter (an index);
 * `dial`: the wheel's data as last seen (a turn moves `shown` by as much). `run`: a typed word's punches and the letter
 * the wheel started on. `typed`: the words last seen.
 */
const S = { own: false, lastT: -Infinity, tape: [] as Punch[], shown: 0, dial: NaN, run: [] as Punch[], runFrom: 0, typed: '' }
const presses = pressReader(labelControls, ['punch'])
export function resetLabel() { Object.assign(S, { own: false, lastT: -Infinity, tape: [], shown: 0, dial: NaN, run: [], runFrom: 0, typed: '' }); presses.reset() }
export const labelState = () => ({ own: S.own, shown: S.shown, tape: S.tape.map(p => ({ ...p })), run: S.run.length })

/** The demo's tape and wheel, kept as the visitor's (at = -Infinity: done). */
function takeOver(t: number, still: boolean) {
  if (S.own) return
  const d = demoAt(still ? LABEL_STILL : t)
  S.own = true; S.tape = d.tape.map(p => ({ ch: p.ch, at: still ? -Infinity : p.at })); S.shown = Math.round(mod(d.wheel, N))
}
function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t
  if (!still) {
    if (t < S.lastT - .5) { resetLabel(); presses.reset(ctx) }
    S.lastT = t
  }
  // a typed word cuts a new label; the machine punches it a letter every STEP
  const typed = textOf(ctx.data.word)
  if (typed !== S.typed) {
    S.typed = typed
    if (typed) {
      takeOver(t, still)
      S.runFrom = S.shown
      S.run = [...typed].slice(0, KEEP).map((ch, i) => ({ ch: CHARS.includes(ch) ? ch : ' ', at: still ? -Infinity : t + LEAD + i * STEP }))
      S.tape = []
      if (still) { S.tape = S.run; S.shown = indexOf(S.run[S.run.length - 1].ch); S.run = [] }
    }
  }
  // the wheel: a turn moves the letter by as many steps
  const dial = Math.round(ctx.data.wheel ?? 0)
  if (Number.isNaN(S.dial)) S.dial = dial
  else if (dial !== S.dial) {
    takeOver(t, still)
    S.shown = mod(S.shown + turn(S.dial, dial), N); S.dial = dial
  }
  // a squeeze punches the letter in the hub, a moment after the last strike at the soonest; while a typed word is
  // being punched the trigger is the machine's
  for (const key of presses.read(ctx, still)) {
    if (key !== 'punch' || S.run.length) continue
    takeOver(t, still)
    const last = S.tape.length ? S.tape[S.tape.length - 1].at : -Infinity
    S.tape.push({ ch: CHARS[S.shown], at: still ? -Infinity : Math.max(t, last + 2 * SQUEEZE) })
  }
  // a typed word's punches join the tape as they strike
  if (S.run.length && !still) {
    while (S.run.length && S.run[0].at <= t) { const p = S.run.shift()!; S.tape.push(p); S.shown = indexOf(p.ch) }
  }
  if (S.tape.length > KEEP) S.tape.splice(0, S.tape.length - KEEP)
}

// ── a frame ───────────────────────────────────────────────────────────────────
/** The tape's raster on its lattice: 0 none, 1 tape, 2 a raised letter. */
const tapeCells = new Uint8Array(LC * TAPE.rows)
function paintTape(tape: Punch[], t: number) {
  tapeCells.fill(0)
  const out = tape.filter(p => p.at <= t)
  // how far each letter has stepped out: one letter for its own punch and each after it
  const steps = out.map(p => ease((t - p.at - .06) / FEED))
  let after = 0
  const lefts: number[] = new Array(out.length)
  for (let j = out.length - 1; j >= 0; j--) { after += steps[j]; lefts[j] = TAPE.die - GLYPH_ADVANCE + 1 - Math.round(after * GLYPH_ADVANCE) }
  // the tape runs from the die back past the first letter, with a leader before it
  const start = Math.max(0, (out.length ? lefts[0] : TAPE.die - GLYPH_ADVANCE) - 3)
  for (let r = 0; r < TAPE.rows; r++) for (let c = start; c < TAPE.die; c++) tapeCells[r * LC + c] = 1
  out.forEach((p, j) => glyph(p.ch).forEach((bits, gy) => bits.forEach((on, gx) => {
    const c = lefts[j] + gx
    if (on && c >= 0 && c < TAPE.die) tapeCells[(TAPE.glyphRow + gy) * LC + c] = 2
  })))
  return out.map(p => p.ch).join('').trim()
}
/** Lattice rows from the tape's top to the card's foot: what a lattice layer's v spans. */
const LROWS = Math.floor((TILE.rows - TAPE.y) / K)
const tapeAt = (u: number, v: number) => { const r = Math.round(v * (LROWS - 1)); return r < TAPE.rows ? tapeCells[r * LC + Math.round(u * (LC - 1))] : 0 }
const tapeLayer = (text: string): Layer[] => [
  { field: (u, v) => (tapeAt(u, v) === 1 ? .5 : 0), lattice: K, origin: [0, TAPE.y], tone: 'active' },
  { field: Object.assign((u: number, v: number) => (tapeAt(u, v) === 2 ? 1 : 0), { text }), lattice: K, origin: [0, TAPE.y], tone: 'value' },
]

/** The wheel's ticks, one per letter, turned so letter `pos` is at the top; the knurl round its rim turning with it. */
function wheelSites(pos: number): { ticks: Pt[]; top: Pt; knurl: Pt[] } {
  const ticks: Pt[] = [], knurl: Pt[] = [], { cx, cy, r } = WHEEL
  for (let i = 0; i < N; i++) {
    const a = ((i - pos) / N) * TAU
    if (Math.abs(turn(i, Math.round(pos))) === 0) continue
    ticks.push([cx + r * dsin(a), cy - r * dcos(a)])
  }
  const k = 48
  for (let i = 0; i < k; i++) { const a = ((i - (pos * k) / N) / k) * TAU; knurl.push([cx + WHEEL.knurl * dsin(a), cy - WHEEL.knurl * dcos(a)]) }
  const a0 = ((Math.round(pos) - pos) / N) * TAU
  return { ticks, knurl, top: [cx + r * dsin(a0), cy - r * dcos(a0)] }
}

/** The letter at wheel index i as the wheel shows it (the space as a low bar). */
const face = (i: number) => (CHARS[mod(i, N)] === ' ' ? '_' : CHARS[mod(i, N)])
/** The tape reel in the head: a rim and three spokes, a sixth of a turn per letter. */
const REEL = { cx: 127, cy: 30, r: 9 } as const
function reel(fed: number): Pt[] {
  const out: Pt[] = [], a0 = (fed / 6) * TAU
  for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; out.push([REEL.cx + REEL.r * dsin(a), REEL.cy - REEL.r * dcos(a)]) }
  for (let k = 0; k < 3; k++) for (const d of [3.5, 6]) { const a = a0 + (k / 3) * TAU; out.push([REEL.cx + d * dsin(a), REEL.cy - d * dcos(a)]) }
  return out
}

export function labelLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, live = !pureDraw(ctx)
  if (live) input(ctx, still)
  const t = still ? Infinity : ctx.t
  let tape: Punch[], wheel: number
  if (!S.own) { const d = demoAt(still ? LABEL_STILL : ctx.t); tape = d.tape; wheel = d.wheel }
  else { tape = still ? [...S.tape, ...S.run] : S.tape; wheel = S.run.length && !still ? wheelOver(S.run, t, S.tape.length ? indexOf(S.tape[S.tape.length - 1].ch) : S.runFrom) : S.shown }
  // a pure draw of a word being punched shows the punches it has struck, which the next live frame moves to the tape
  if (S.own && !still && !live) tape = [...S.tape, ...S.run.filter(p => p.at <= t)]
  const words = paintTape(tape, t)
  // the trigger is in while a key or pointer holds it, and for a moment round each strike
  const s = ui(ctx, 'punch'), hit = tape.some(p => Math.abs(t - p.at) < SQUEEZE) || (S.own && S.run.some(p => Math.abs(t - p.at) < SQUEEZE))
  const squeezed = s.pressed || (ctx.data.punch ?? 0) >= .5 || hit, dy = squeezed ? 4 : 0
  const w = wheelSites(wheel), sw = ui(ctx, 'wheel'), clock = still ? 0 : ctx.t
  const { x, y, w: tw, h: th } = TRIGGER
  return [
    ...tapeLayer(words),
    // the head the tape comes out of, the die's mark across the tape
    layer(T.dots(rr(HEAD.x, HEAD.y, HEAD.w, HEAD.h, 5)(0, 3.3), 1.5), 'mid'),
    layer(T.dots(Array.from({ length: 10 }, (_, i): Pt => [HEAD.x - 1, TAPE.y - 3 + i * 4]), 1.2), squeezed ? 'value' : 'mid'),
    // the tape's reel in the head, turning a little with each letter fed
    layer(T.dots(reel(tape.filter(p => p.at <= t).length), 1.3), 'mid'),
    layer(T.dots([[REEL.cx, REEL.cy]], 3), 'idle'),
    // the body
    layer(T.dots(rr(2, 56, 140, 86, 8)(0, 3.3), 1.5), 'mid'),
    // the wheel: the knurl, a tick per letter, the one at the top under the pointer, the letter in the hub
    layer(T.dots(w.knurl, 1.2), 'faint'),
    layer(T.dots(w.ticks, 1.4), 'mid'),
    layer(T.dots([w.top], 2.6), 'value'),
    layer(T.dots([[WHEEL.cx, WHEEL.cy - WHEEL.knurl - 4]], 2.2), 'idle'),
    layer(T.big(face(Math.round(wheel)), WHEEL.cx, WHEEL.cy - 10.5, { lattice: 3, align: 'center' }), 'value'),
    // the letters either side of it on the wheel
    layer(T.text(face(Math.round(wheel) - 1), WHEEL.cx - 19, WHEEL.cy - 3, { align: 'center' }), 'mid'),
    layer(T.text(face(Math.round(wheel) + 1), WHEEL.cx + 19, WHEEL.cy - 3, { align: 'center' }), 'mid'),
    ...(sw.focus ? [marching(circle(WHEEL.cx, WHEEL.cy, WHEEL.knurl), clock, 3)] : []),
    // the trigger: a grip that squeezes in on a punch, PUNCH under it
    layer(T.dots(rr(x, y + dy, tw, th - dy, 6)(0, 3.3), 1.5), squeezed ? 'idle' : 'mid'),
    layer(T.dots(Array.from({ length: 7 }, (_, i): Pt[] => [[x + 7, y + dy + 12 + i * 8], [x + tw - 7, y + dy + 12 + i * 8]]).flat().filter(p => p[1] < y + th - 6), 1.4), 'faint'),
    layer(T.text('PUNCH', x + tw / 2, 133, { align: 'center' }), squeezed ? 'mid' : 'value'),
    ...(s.focus ? [marching(rr(x, y, tw, th, 6), clock, 3)] : []),
  ]
}

export const deskLabel: WidgetPreset = {
  id: LABEL_ID, name: 'Label maker', label: 'LABEL MAKER', group: 'composite', chrome: 'dots', grid: TILE, animated: true,
  style: tileStyle,
  defaults: { wheel: 0, punch: 0, word: 0 },
  controls: labelControls,
  typing: { key: 'word', label: 'Punch a label', placeholder: 'Type a word', max: 12 },
  layers: labelLayers,
}
