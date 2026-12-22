/**
 * Board · DESK · a printing calculator (#618): an adding machine whose paper tape rolls up out of its top as it prints.
 *
 * Type a number on the keys and press + or - : the machine prints the entry and its sign on the tape, then rolls the
 * tape up a line. TOTAL prints the sum in the board's one red with a `*`, like the printer's TOTAL line, feeds a blank
 * line and starts again from 0. C clears the entry, and a second C clears the sum. A line prints left to right in a
 * fifth of a second and the tape rolls in another; a press while it prints waits its turn, as on the real thing.
 *
 * Without input the card adds a short sum on its own, the same every loop, a pure function of t. The first press hands
 * the machine over: the tape keeps what it holds, the entry and the sum start at 0. On the card's page the number row,
 * the numpad, + - = and Backspace work too. Reduced motion holds the loop's finished tape; a press prints at once.
 *
 * The tape and the sum are card state on the main thread (the worker build stubs the desk board,
 * `./desk-worker-stub.ts`). A pure draw (#565) draws them as they stand and changes nothing.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { frameMemo } from '../../engine/sampler/repeat'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { Cells, Tn, ease, once, pressReader, width1 } from './desk-kit'

const T = layoutFor(TILE)
export const CALC_ID = 'desk-calc'
/** The tape's columns (edges), its top row, the row a line prints on, rows a line takes; the cutter's row. */
export const TAPE = { x0: 40, x1: 104, top: 10, print: 52, lh: 9, cut: 61 } as const
/** Seconds a line takes to print, and to roll up. */
export const PRINT = .2, FEED = .18
/** Digits an entry holds; lines the tape keeps. */
const DIGITS = 7, KEEP = 12
/** Seconds of the demo loop; its still's time into it. */
export const LOOP = 16, CALC_STILL = 12

// ── the keys ──────────────────────────────────────────────────────────────────
interface Key { id: string; face: string; label: string; x: number; y: number; w: number }
const KW = 30, KH = 10, KX = [6, 40, 74, 108], KY = [92, 105, 118, 131]
const FACES = [['7', '8', '9', 'C'], ['4', '5', '6', '-'], ['1', '2', '3', '+']]
const NAME: Record<string, string> = { C: 'Clear', '-': 'Minus', '+': 'Plus' }
export const KEYS: Key[] = [
  ...FACES.flatMap((row, j) => row.map((face, i): Key => ({ id: `c${face === '-' ? 'sub' : face === '+' ? 'add' : face === 'C' ? 'clr' : face}`, face, label: NAME[face] ?? face, x: KX[i], y: KY[j], w: KW }))),
  { id: 'c0', face: '0', label: '0', x: KX[0], y: KY[3], w: KW },
  { id: 'c00', face: '00', label: 'Double zero', x: KX[1], y: KY[3], w: KW },
  { id: 'ctot', face: 'TOTAL', label: 'Total', x: KX[2], y: KY[3], w: KX[3] + KW - KX[2] },
]
export const calcControls: Control[] = KEYS.map(k => ({ key: k.id, kind: 'button', box: [k.x - 2, k.y - 2, k.w + 4, KH + 4], label: k.label }))
/** The card page's keys: digits on the number row and the numpad, + - = and Enter on the numpad, Backspace clears. */
const PAGE_KEYS: Record<string, string> = {
  ...Object.fromEntries(Array.from({ length: 10 }, (_, d) => [[`Digit${d}`, `c${d}`], [`Numpad${d}`, `c${d}`]]).flat()),
  NumpadAdd: 'cadd', NumpadSubtract: 'csub', Minus: 'csub', Equal: 'ctot', NumpadEnter: 'ctot', Backspace: 'cclr',
}

// ── the machine ───────────────────────────────────────────────────────────────
/** A printed line: its words, red for a total, the board time it starts printing (-Infinity: already out). */
interface Line { text: string; red: boolean; at: number }
interface Calc { entry: string; sum: number; lines: Line[]; sign: string }
const fresh = (): Calc => ({ entry: '', sum: 0, lines: [], sign: '' })
/** 1234567 → 1,234,567. */
export const grouped = (n: number) => `${n < 0 ? '-' : ''}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
/** Most a sum can hold on the tape and the display: eight digits. */
const CAP = 99_999_999

/** Press `id` on `c` at board time t (-Infinity: at once). A line waits for the one before it to print and roll. */
export function press(c: Calc, id: string, t: number) {
  const print = (text: string, red = false) => {
    const prev = c.lines[c.lines.length - 1], ready = prev ? prev.at + PRINT + FEED : -Infinity
    c.lines.push({ text, red, at: Math.max(t, ready) })
    if (c.lines.length > KEEP) c.lines.splice(0, c.lines.length - KEEP)
  }
  const face = KEYS.find(k => k.id === id)?.face ?? ''
  if (/^\d+$/.test(face)) { if (c.entry.length < DIGITS) c.entry = (c.entry + face).replace(/^0+(?=\d)/, '').slice(0, DIGITS); return }
  if (face === '+' || face === '-') {
    const n = Number(c.entry || '0')
    c.sum = Math.max(-CAP, Math.min(CAP, c.sum + (face === '+' ? n : -n)))
    print(`${grouped(n)} ${face}`); c.entry = ''; c.sign = face; return
  }
  if (face === 'TOTAL') { print(`${grouped(c.sum)} *`, true); print(''); c.sum = 0; c.entry = ''; c.sign = '*'; return }
  if (face === 'C') { if (c.entry) c.entry = ''; else if (c.sum) { print('0 C'); c.sum = 0 } c.sign = ''; return }
}

/** The demo: 125 + 48 + 30 - TOTAL, the same every loop. */
const DEMO: [number, string][] = [
  [1, 'c1'], [1.35, 'c2'], [1.7, 'c5'], [2.4, 'cadd'], [3.6, 'c4'], [3.95, 'c8'], [4.7, 'cadd'],
  [5.9, 'c3'], [6.25, 'c0'], [7, 'csub'], [8.4, 'ctot'],
]
/** The demo at board time t: earlier loops' tape above this loop's presses so far. A pure function of t. */
export function demoAt(t: number): Calc {
  const n = Math.floor(t / LOOP), u = t - n * LOOP, c = fresh()
  // two loops already on the tape, so the paper runs off the top
  for (let k = 0; k < 2; k++) for (const [, id] of DEMO) press(c, id, -Infinity)
  c.entry = ''; c.sum = 0; c.sign = ''
  for (const [at, id] of DEMO) if (at <= u) press(c, id, n * LOOP + at)
  return c
}

// ── state ─────────────────────────────────────────────────────────────────────
/** `own`: a visitor has pressed a key, `c` is theirs. */
const S = { own: false, lastT: -Infinity, c: fresh() }
const presses = pressReader(calcControls, KEYS.map(k => k.id))
export function resetCalc() { S.own = false; S.lastT = -Infinity; S.c = fresh(); presses.reset() }
export const calcState = () => ({ own: S.own, entry: S.c.entry, sum: S.c.sum, lines: S.c.lines.map(l => ({ ...l })) })

function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t
  if (!still) {
    if (t < S.lastT - .5) { resetCalc(); presses.reset(ctx) }
    S.lastT = t
  }
  for (const id of presses.read(ctx, still)) {
    // the first press takes the machine over from the demo: its tape stays, the entry and the sum start at 0
    if (!S.own) { const d = demoAt(still ? CALC_STILL : t); S.c = { ...fresh(), lines: d.lines.map(l => ({ ...l, at: still ? -Infinity : Math.min(l.at, t) })) }; S.own = true }
    press(S.c, id, still ? -Infinity : t)
  }
}

// ── a frame ───────────────────────────────────────────────────────────────────
const liveMemo = frameMemo()
/** The machine's fixed parts and its two rasters, built on its first frame (`once`, #794). */
const parts = once(() => ({
  live: new Cells(), pure: new Cells(),
  body: layer(T.dots(rr(2, 66, 140, 77, 6)(0, 3.3), 1.5), 'mid'),
  disp: layer(T.dots(rr(8, 71, 128, 16, 3)(0, 2.2), 1), 'faint'),
  tags: {
    TOTAL: layer(T.text('TOTAL', 13, 76), 'idle'),
    ENTRY: layer(T.text('ENTRY', 13, 76), 'idle'),
    SUM: layer(T.text('SUM', 13, 76), 'idle'),
  },
  keys: KEYS.map(k => {
    const pts = rr(k.x, k.y, k.w, KH, 3)(0, 2.2), txt = T.text(k.face, k.x + k.w / 2, k.y + 2, { align: 'center' })
    return {
      upBox: layer(T.dots(pts, 1), 'mid'), downBox: layer(T.dots(pts, 1), 'idle'),
      upTxt: layer(txt, 'value'), downTxt: layer(txt, 'mid'),
      outline: rr(k.x, k.y, k.w, KH, 3),
    }
  }),
}))
const said = (s: string) => s.replace(/ \*$/, ' total').replace(/ -$/, ' minus').replace(/ \+$/, ' plus').replace(/ C$/, ' clear')
const BIG = { lattice: 1.4 }

/** The tape: its edges and lines, each printing left to right, the paper rolling up a line after each. */
function paintTape(dst: Cells, c: Calc, t: number, roll: number) {
  for (let y = TAPE.top; y < TAPE.cut; y++) { dst.set(TAPE.x0, y, .8, Tn.Mid); dst.set(TAPE.x1, y, .8, Tn.Mid) }
  c.lines.forEach((l, j) => {
    if (t < l.at || !l.text) return
    // line j prints on the print row once the j lines before it have rolled up, then rolls up with the rest
    const y = TAPE.print + j * TAPE.lh - roll, glyphs = [...l.text].length
    // a line leaves whole: once its top row rolls past the tape's top it is gone, never cut in half by the edge (#641)
    if (y < TAPE.top) return
    const shown = Math.ceil(glyphs * Math.min(1, (t - l.at) / PRINT))
    // right-aligned like an adding machine's tape; the top rows fade where the paper curls away
    dst.text(l.text, TAPE.x1 - 4 - width1(l.text), y, y < TAPE.top + 6 ? Tn.Mid : l.red ? Tn.Active : Tn.Value, TAPE.top, TAPE.cut - 2, shown)
  })
  // the cutter: a serrated edge across the tape, the slot it comes out of
  for (let x = TAPE.x0 - 4; x <= TAPE.x1 + 4; x++) dst.set(x, TAPE.cut + (x & 1), 1, Tn.Value)
  for (let x = TAPE.x0 - 8; x <= TAPE.x1 + 8; x++) dst.set(x, TAPE.cut + 3, .8, Tn.Mid)
}

export function calcLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, live = !pureDraw(ctx)
  if (live) input(ctx, still)
  const t = still ? Infinity : ctx.t, c = S.own ? S.c : demoAt(still ? CALC_STILL : ctx.t)
  const fed = c.lines.reduce((s, l) => s + ease((t - l.at - PRINT) / FEED), 0)
  const roll = Math.round(fed * TAPE.lh)
  const shown = c.entry ? grouped(Number(c.entry)) : grouped(c.sum)
  const tag = c.sign === '*' && !c.entry ? 'TOTAL' : c.entry ? 'ENTRY' : 'SUM'
  const clock = still ? 0 : ctx.t, P = parts()
  const build = (dst: Cells): Layer[] => {
    dst.clear()
    paintTape(dst, c, t, roll)
    // the tape's last lines as words: the marks a reader would spell out are said (143 * is 143 total)
    const words = c.lines.filter(l => l.text && t >= l.at).slice(-4).map(l => said(l.text)).join(', ')
    const out: Layer[] = [
      dst.layer(words),
      P.body,
      P.disp,
      layer(T.big(shown, 130, 73.6, { ...BIG, align: 'right' }), 'value'),
      ...(shown.length <= 8 ? [P.tags[tag]] : []),
    ]
    for (let i = 0; i < KEYS.length; i++) {
      const k = KEYS[i], kl = P.keys[i], s = ui(ctx, k.id), down = s.pressed || (ctx.data[k.id] ?? 0) >= .5
      out.push(down ? kl.downBox : kl.upBox, down ? kl.downTxt : kl.upTxt)
      if (s.focus) out.push(marching(kl.outline, clock, 2))
    }
    return out
  }
  if (!live) return build(P.pure)
  let tapeKey = `${roll}|${shown}|${tag}`
  for (let j = 0; j < c.lines.length; j++) {
    const l = c.lines[j]
    if (t < l.at || !l.text) continue
    const y = TAPE.print + j * TAPE.lh - roll
    if (y < TAPE.top) continue
    tapeKey += `|${y},${Math.ceil([...l.text].length * Math.min(1, (t - l.at) / PRINT))},${l.red ? 1 : 0},${l.text}`
  }
  let uiKey = ''
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i], s = ui(ctx, k.id), down = s.pressed || (ctx.data[k.id] ?? 0) >= .5
    if (down) uiKey += `d${i}`
    if (s.focus) uiKey += `f${i}:${clock}`
  }
  return liveMemo(`${tapeKey}#${uiKey}`, () => build(P.live))
}

export const deskCalc: WidgetPreset = {
  id: CALC_ID, name: 'Calculator', label: 'CALCULATOR', group: 'composite', chrome: 'dots', grid: TILE, animated: true,
  style: tileStyle,
  defaults: Object.fromEntries(KEYS.map(k => [k.id, 0])),
  controls: calcControls,
  keys: PAGE_KEYS,
  localState: () => S.own,
  layers: calcLayers,
}
