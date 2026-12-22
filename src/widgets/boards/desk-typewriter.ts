/**
 * Board · DESK · a typewriter (#673), the fourth desk tool: round keys, a typebar segment, a carriage that carries the
 * paper past a fixed type guide, a bell.
 *
 * A key press swings its typebar up from the segment; the letter strikes the paper on the line over the type guide and
 * the carriage steps one letter to the left. When the line is full, or on RET, the bell rings once, the carriage glides
 * back to the margin and the paper feeds up a line. The back key (<) steps the carriage back without erasing, so the
 * next letter strikes over the old one. The machine is `./desk-type.ts`; this file is its input and its drawing.
 *
 * Input: tap a key (or Space / Enter on a focused one). On the card's page the keyboard types (letters, digits, space,
 * Enter, Backspace) and the text field types too, which is how a phone gets its on-screen keyboard. The label row
 * switch picks the ribbon's half: BLACK, or RED, the board's one red, for letters struck after it. The bell rings red.
 *
 * Without input the card types a pangram a line at a time, a pure function of t. The first press hands the machine
 * over: the page keeps what it holds. Reduced motion holds a typed page; a press types at once, with no glide.
 *
 * The page is card state on the main thread (the worker build stubs the desk board). A pure draw (#565) draws it as it
 * stands and changes nothing.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { frameMemo } from '../../engine/sampler/repeat'
import { GLYPH_ADVANCE } from '../../engine/fields/bitmapFont'
import { textOf } from '../../data/text'
import { TAU, TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { LABEL_SWITCH, circle, clear, labelSwitch, marching, onCard, rr, ui } from '../dot-controls'
import { dcos, dsin } from '../../engine/noise/trig'
import { Cells, Tn, once, pressReader } from './desk-kit'
import { BELL, LINE, STRIKE, TYPE_STILL, demoAt, machine, press, settle, viewAt, type Kind, type Machine, type View } from './desk-type'

const T = layoutFor(TILE)
type Pt = [number, number]
export const TYPE_ID = 'desk-typewriter'

// ── the machine's parts, in cells ─────────────────────────────────────────────
/** The paper's window (top row, the row a line prints on, rows a line takes), the type guide's column, the paper's margin. */
export const PAPER = { top: 11, print: 42, lh: 9, gx: 72, margin: 5 } as const
/** The platen's rows; the body. */
const PLATEN = { y0: 53, y1: 57 } as const, BODY = { x: 2, y: 61, w: 140, h: 82 } as const
/**
 * The typebar basket: bars in a half ring round the point they strike (just under the type guide), each a line from
 * radius `r0` to `r1`, between `a0` and `a1` degrees below it.
 */
const SEG = { cx: 72, cy: 49, r0: 15, r1: 25, a0: 35, a1: 145, bars: 11 } as const
/** The ribbon spools either side of the basket; the bell. */
const SPOOLS: Pt[] = [[27, 71], [117, 71]], SPOOL_R = 7, BELL_AT: Pt = [133, 67]

// ── the keys ──────────────────────────────────────────────────────────────────
/** Round keys: three rows, `R` cells round, `PITCH` apart. */
const R = 6, PITCH = 14
const ROWS = [{ y: 92, x0: 9, keys: 'QWERTYUIOP' }, { y: 106, x0: 16, keys: 'ASDFGHJKL' }, { y: 120, x0: 23, keys: 'ZXCVBNM,.' }]
const NAMES: Record<string, string> = { ',': 'Comma', '.': 'Full stop', '-': 'Hyphen', ' ': 'Space' }
/** A character's data key. */
export const keyOf = (ch: string) => (ch === '.' ? 'kdot' : ch === ',' ? 'kcom' : ch === '-' ? 'kmin' : ch === ' ' ? 'ksp' : `k${ch}`)
interface RoundKey { id: string; ch: string; cx: number; cy: number }
export const ROUND: RoundKey[] = ROWS.flatMap(row => [...row.keys].map((ch, i) => ({ id: keyOf(ch), ch, cx: row.x0 + i * PITCH, cy: row.y })))
/** The bottom row: back, the space bar, return. */
const WIDE = [
  { id: 'kbs', face: '<', label: 'Back a letter', x: 4, w: 22 },
  { id: 'ksp', face: '', label: 'Space', x: 30, w: 84 },
  { id: 'kret', face: 'RET', label: 'Return', x: 118, w: 22 },
].map(k => ({ ...k, y: 130, h: 10 }))
const SWITCH = labelSwitch(['BLACK', 'RED'])

export const typeControls: Control[] = [
  { key: 'ribbon', kind: 'segmented', options: 2, optionLabels: ['Black', 'Red'], box: SWITCH.box, label: 'Ribbon' },
  ...ROUND.map((k): Control => ({ key: k.id, kind: 'button', box: [k.cx - R - 1, k.cy - R - 1, 2 * R + 2, 2 * R + 2], label: NAMES[k.ch] ?? k.ch })),
  ...WIDE.map((k): Control => ({ key: k.id, kind: 'button', box: [k.x - 1, k.y - 1, k.w + 2, k.h + 2], label: k.label })),
]
/** The card page's keys: letters, digits, the stops, Backspace; Space and Enter apart (a focused key takes those itself). */
const PAGE_KEYS: Record<string, string> = {
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => [`Key${c}`, `k${c}`])),
  ...Object.fromEntries(Array.from({ length: 10 }, (_, d) => [`Digit${d}`, `k${d}`])),
  Period: 'kdot', Comma: 'kcom', Minus: 'kmin', Backspace: 'kbs', Space: 'pSp', Enter: 'pRet', NumpadEnter: 'pRet',
}
/** What each data key presses. */
const STROKE: Record<string, [Kind, string]> = {
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789,.-'].map(c => [keyOf(c), ['ch', c] as [Kind, string]])),
  ksp: ['ch', ' '], pSp: ['ch', ' '], kbs: ['bs', ''], kret: ['ret', ''], pRet: ['ret', ''],
}
const IDS = [...new Set([...typeControls.filter(c => c.kind === 'button').map(c => c.key), ...Object.values(PAGE_KEYS)])]

// ── state ─────────────────────────────────────────────────────────────────────
/** `own`: a visitor has typed, `m` is theirs. `typed`: the text field's words as last seen. */
const S = { own: false, lastT: -Infinity, m: machine(), typed: '' }
const presses = pressReader(typeControls, IDS)
export function resetType() { Object.assign(S, { own: false, lastT: -Infinity, m: machine(), typed: '' }); presses.reset() }
export const typeState = () => ({ own: S.own, m: S.m })

/** The demo's page, kept as the visitor's: strokes already pressed play out, later ones never come. */
function takeOver(t: number, still: boolean) {
  if (S.own) return
  const at = still ? TYPE_STILL : t, d = demoAt(at)
  d.strokes = d.strokes.filter(s => s.at <= at)
  if (still) settle(d, Infinity)
  d.tail = viewAt(d, Infinity).page.col
  S.m = d; S.own = true
}
function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t
  if (!still) {
    if (t < S.lastT - .5) { resetType(); presses.reset(ctx) }
    S.lastT = t
  }
  const at = still ? -Infinity : t, red = (ctx.data.ribbon ?? 0) >= .5
  const go = (kind: Kind, ch = '') => { takeOver(t, still); press(S.m, kind, at, ch, red) }
  for (const id of presses.read(ctx, still)) {
    // the page's Space and Enter go to a focused key on their own (its press); typed as well they would count twice
    if ((id === 'pSp' || id === 'pRet') && ctx.focus) continue
    const s = STROKE[id]
    if (s) go(s[0], s[1])
  }
  // the text field: what it gained is typed, what it lost is backed over (the paper keeps it)
  const typed = textOf(ctx.data.words)
  if (typed !== S.typed) {
    const old = S.typed
    let p = 0
    while (p < old.length && p < typed.length && old[p] === typed[p]) p++
    S.typed = typed
    for (let i = p; i < old.length; i++) go('bs')
    for (const ch of typed.slice(p)) go('ch', ch)
  }
  if (!still) settle(S.m, t)
}

// ── a frame ───────────────────────────────────────────────────────────────────
const liveMemo = frameMemo()
const at = (cx: number, cy: number, r: number, a: number): Pt => [cx + r * dcos(a), cy + r * dsin(a)]
/** The bar a character swings, on the segment (keyboard order round it). */
const FAN = 'QWERTYUIOPASDFGHJKLZXCVBNM0123456789,.-'
const barOf = (ch: string) => Math.round((Math.max(0, FAN.indexOf(ch)) / (FAN.length - 1)) * (SEG.bars - 1))
/** Bar i's dots, its head `lift` cells up the line toward the strike point. */
const barDots = (i: number, lift = 0): Pt[] => {
  const a = ((SEG.a0 + (i * (SEG.a1 - SEG.a0)) / (SEG.bars - 1)) / 360) * TAU
  return [0, 1, 2, 3, 4].map(j => at(SEG.cx, SEG.cy, SEG.r0 + (j * (SEG.r1 - SEG.r0)) / 4 - lift, a))
}

/** A line as it reads, the last letter struck in each column. */
const lineText = (line: View['page']['lines'][number]) => {
  const cols: string[] = []
  for (const g of line) cols[g.col] = g.ch
  return Array.from(cols, c => c ?? ' ').join('').trim()
}
/** The paper, its lines and the type guide into `dst`; returns the paper's left and right columns. */
function paintPaper(dst: Cells, v: View, red: boolean): [number, number] {
  const left = PAPER.gx - 2 - Math.round(v.carriage * GLYPH_ADVANCE), drop = Math.round((1 - v.feed) * PAPER.lh)
  const pl = left - PAPER.margin, pr = left + LINE * GLYPH_ADVANCE - 1 + PAPER.margin, n = v.page.lines.length
  for (let y = PAPER.top; y < PLATEN.y0; y++) { dst.set(pl, y, .8, Tn.Mid); dst.set(pr, y, .8, Tn.Mid) }
  v.page.lines.forEach((line, j) => {
    const y = PAPER.print - (n - 1 - j) * PAPER.lh + drop
    // a line leaves whole at the window's top (like the calculator's tape, #641); the top line fades as the paper curls
    if (y < PAPER.top) return
    for (const g of line) dst.text(g.ch, left + g.col * GLYPH_ADVANCE, y, y < PAPER.top + 6 ? Tn.Mid : g.red ? Tn.Active : Tn.Value, PAPER.top, PLATEN.y0 - 2)
  })
  // the type guide: a tray under the letter that strikes next, the ribbon across it in the half that is up
  dst.set(PAPER.gx - 5, 50, 1, Tn.Value); dst.set(PAPER.gx + 5, 50, 1, Tn.Value)
  for (let x = PAPER.gx - 5; x <= PAPER.gx + 5; x++) dst.set(x, 51, 1, red ? Tn.Active : Tn.Value)
  return [pl, pr]
}
/** The platen across the carriage, its ribs turning past as it moves; the knobs; the return lever on the left. Sites the
 * card would cut, past its edge while the carriage sits at the margin, are dropped. */
function carriage(pl: number, pr: number, shift: number): Pt[][] {
  const band: Pt[] = [], ribs: Pt[] = []
  for (let x = pl - 3; x <= pr + 3; x += 2) band.push([x, PLATEN.y0], [x, PLATEN.y1])
  for (let x = pl - 3 + (shift % 3 + 3) % 3; x <= pr + 3; x += 3) ribs.push([x, (PLATEN.y0 + PLATEN.y1) / 2])
  const knobs: Pt[] = [[pl - 7, 55], [pr + 7, 55]], lever: Pt[] = Array.from({ length: 5 }, (_, i): Pt => [pl - 9 - i * 2, 52 - i * 2])
  return [band, ribs, knobs, lever].map(ps => ps.filter(onCard))
}
/** The machine's fixed parts and its two rasters, built on its first frame (`once`, #794). */
const parts = once(() => {
  const restBars: Pt[][] = Array.from({ length: SEG.bars }, (_, i) => barDots(i))
  return {
    live: new Cells(), pure: new Cells(),
    restBars, allRestBars: layer(T.dots(restBars.flat(), 1.2), 'mid'),
    /** Each key's ring of sites. */
    rings: [...ROUND.map((k): [string, Pt[]] => [k.id, circle(k.cx, k.cy, R)(0, 2.2)]), ...WIDE.map((k): [string, Pt[]] => [k.id, rr(k.x, k.y, k.w, k.h, 3)(0, 2.2)])],
    /** The body's edge, open at the top where the basket sits. */
    body: layer(T.dots(clear(rr(BODY.x, BODY.y, BODY.w, BODY.h, 6), ([x, y]) => !(y < BODY.y + 2 && Math.abs(x - SEG.cx) < SEG.r1 + 3))(0, 3.3), 1.5), 'mid'),
    bellRest: layer(T.dots(circle(BELL_AT[0], BELL_AT[1], 4)(0, 2), 1.2), 'mid'),
    bellRing0: layer(T.dots(circle(BELL_AT[0], BELL_AT[1], 4)(0, 2), 1.2), 'active'),
    bellRing1: layer(T.dots(circle(BELL_AT[0] + .6, BELL_AT[1], 4)(0, 2), 1.2), 'active'),
    bellRays: layer(T.dots([-1, 1].flatMap(s => [-.5, 0, .5].map((a): Pt => [BELL_AT[0] + s * 6.5 * dcos(a), BELL_AT[1] + 6.5 * dsin(a)])), 1), 'active'),
    switchText: (['BLACK', 'RED'] as const).map((s, i) => ({
      value: layer(T.text(s, SWITCH.xs[i], 0), 'value'),
      idle: layer(T.text(s, SWITCH.xs[i], 0), 'idle'),
      mid: layer(T.text(s, SWITCH.xs[i], 0), 'mid'),
    })),
  }
})
const SWITCH_OUTLINE = rr(SWITCH.box[0], LABEL_SWITCH.row, SWITCH.box[2] - 1, 0, 0)
const ROUND_OUTLINES = ROUND.map(k => circle(k.cx, k.cy, R))
const WIDE_OUTLINES = WIDE.map(k => rr(k.x, k.y, k.w, k.h, 3))
function spool(c: Pt, turn: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < 14; i++) out.push(at(c[0], c[1], SPOOL_R, (i / 14) * TAU))
  for (let k = 0; k < 3; k++) for (const d of [2.4, 4.2]) out.push(at(c[0], c[1], d, turn * TAU + (k / 3) * TAU))
  return out
}

export function typeLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, live = !pureDraw(ctx)
  if (live) input(ctx, still)
  const t = still && S.own ? Infinity : still ? TYPE_STILL : ctx.t
  const m: Machine = S.own ? S.m : demoAt(t), v = viewAt(m, t)
  const red = (ctx.data.ribbon ?? 0) >= .5 ? 1 : 0, shift = Math.round(v.carriage * GLYPH_ADVANCE), drop = Math.round((1 - v.feed) * PAPER.lh)
  // the key the machine is pressing (the demo's, a typed word's, a queued press as it comes up)
  const busy = m.strokes.find(s => t >= s.at && t < s.at + STRIKE), down = busy && (busy.kind === 'ch' ? keyOf(busy.ch) : busy.kind === 'bs' ? 'kbs' : 'kret')
  const isDown = (id: string) => ui(ctx, id).pressed || (ctx.data[id] ?? 0) >= .5 || down === id
  const ringing = v.bell < BELL, wob = ringing && Math.floor(v.bell / .06) % 2 ? .6 : 0
  const struck = v.bar ? barOf(v.bar.ch) : -1
  const sw = ui(ctx, 'ribbon'), clock = still ? 0 : ctx.t
  const typed = v.page.typed, P = parts()
  const build = (dst: Cells): Layer[] => {
    dst.clear()
    const [pl, pr] = paintPaper(dst, v, !!red)
    for (const k of ROUND) dst.text(k.ch, k.cx - 2, k.cy - 3, isDown(k.id) ? Tn.Mid : Tn.Value)
    for (const k of WIDE) if (k.face) dst.text(k.face, k.x + Math.round((k.w - (k.face.length * GLYPH_ADVANCE - 1)) / 2), k.y + 2, isDown(k.id) ? Tn.Mid : Tn.Value)
    const words = v.page.lines.slice(-3).map(lineText).filter(Boolean).join(' / ')
    const [band, ribs, knobs, lever] = carriage(pl, pr, shift)
    const ups: Pt[] = [], downs: Pt[] = []
    for (const [id, sites] of P.rings) (isDown(id) ? downs : ups).push(...sites)
    let barsLayer: Layer
    if (struck < 0) barsLayer = P.allRestBars
    else { const bars: Pt[] = []; for (let i = 0; i < SEG.bars; i++) if (i !== struck) bars.push(...P.restBars[i]); barsLayer = layer(T.dots(bars, 1.2), 'mid') }
    const fly = v.bar ? barDots(struck, v.bar.k * (SEG.r0 - 2)) : []
    return [
      dst.layer(words),
      P.switchText[0][0 === red ? 'value' : sw.hover ? 'idle' : 'mid'],
      P.switchText[1][1 === red ? 'value' : sw.hover ? 'idle' : 'mid'],
      ...(sw.focus ? [marching(SWITCH_OUTLINE, clock, 0)] : []),
      layer(T.dots(band, 1.2), 'mid'),
      layer(T.dots(ribs, 1.4), 'faint'),
      layer(T.dots(knobs, 4), 'mid'),
      layer(T.dots(lever, 1.6), 'value'),
      P.body,
      barsLayer,
      ...(fly.length ? [layer(T.dots(fly.slice(1), 1.4), 'value'), layer(T.dots([fly[0]], 2.4), 'value')] : []),
      ...SPOOLS.map((c, i) => layer(T.dots(spool(c, (i ? 1 : -1) * typed / 40), 1.2), 'mid')),
      ringing ? (wob ? P.bellRing1 : P.bellRing0) : P.bellRest,
      ...(ringing && wob ? [P.bellRays] : []),
      layer(T.dots(ups, 1), 'mid'),
      layer(T.dots(downs, 1), 'idle'),
      ...ROUND.flatMap((k, i) => (ui(ctx, k.id).focus ? [marching(ROUND_OUTLINES[i], clock, 1.5)] : [])),
      ...WIDE.flatMap((k, i) => (ui(ctx, k.id).focus ? [marching(WIDE_OUTLINES[i], clock, 2)] : [])),
    ]
  }
  if (!live) return build(P.pure)
  let pageKey = `${red}|${shift}|${drop}|${typed}|${ringing ? (wob ? 2 : 1) : 0}|${struck}:${v.bar ? v.bar.k : ''}|${sw.hover ? 1 : 0}|${sw.focus ? clock : ''}`
  const n = v.page.lines.length
  for (let j = 0; j < n; j++) {
    const y = PAPER.print - (n - 1 - j) * PAPER.lh + drop
    if (y < PAPER.top) continue
    pageKey += `|${y}:`
    for (const g of v.page.lines[j]) pageKey += `${g.col}${g.red ? '!' : ''}${g.ch}`
  }
  let kKey = ''
  for (const k of ROUND) { const s = ui(ctx, k.id); if (isDown(k.id)) kKey += `d${k.id}`; if (s.focus) kKey += `f${k.id}:${clock}` }
  for (const k of WIDE) { const s = ui(ctx, k.id); if (isDown(k.id)) kKey += `d${k.id}`; if (s.focus) kKey += `f${k.id}:${clock}` }
  return liveMemo(`${pageKey}#${kKey}`, () => build(P.live))
}

export const deskTypewriter: WidgetPreset = {
  id: TYPE_ID, name: 'Typewriter', label: 'TYPEWRITER', group: 'composite', chrome: 'dots', grid: TILE, animated: true,
  style: tileStyle,
  defaults: { ribbon: 0, words: 0, ...Object.fromEntries(IDS.map(id => [id, 0])) },
  controls: typeControls,
  keys: PAGE_KEYS,
  typing: { key: 'words', label: 'Type a line', placeholder: 'Type here', max: 40 },
  localState: () => S.own,
  layers: typeLayers,
}
