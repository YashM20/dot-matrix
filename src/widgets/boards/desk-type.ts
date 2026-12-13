/**
 * Board · DESK · a typewriter (#673), the fourth desk tool: a sheet on the platen, a carriage that steps left with
 * each letter, a basket of typebars, round keys and a bell.
 *
 * Type with the card focused (Tab to it, or click or tap the paper: on a phone that opens the on-screen keyboard), or
 * tap the keys drawn on it. A letter's typebar swings up and strikes it on the line over the type guide in 5 × 7 type,
 * and the carriage steps a column left. Backspace steps it back without erasing, so a letter typed there strikes over
 * the old one. Enter, or a letter in the last column, rings the bell and returns the carriage with a line feed; the
 * paper turns up. RED lifts the ribbon's red half, the board's one accent, for the letters that follow.
 *
 * Without input the card types a short letter, a line per loop, a pure function of t (`./desk-type-model.ts`). The
 * first key hands the page over: it keeps what is typed and goes on from there. Reduced motion has no glide and no
 * swing: letters appear in place, and the carriage and the paper stand where they end up.
 *
 * The page is card state on the main thread (the worker build stubs the desk board). A pure draw (#565) draws it as it
 * stands and changes nothing.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { keysSince } from '../../data/keystrokes'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { at, circle, marching, rr, ui } from '../dot-controls'
import { Cells, Tn, pressReader } from './desk-kit'
import { COLS, RING, STRIKE, blank, carriageAt, demoAt, feedAt, key, settle, settled, TYPE_STILL, type Machine, type Strike } from './desk-type-model'
import { dcos, dsin } from '../../engine/noise/trig'

const T = layoutFor(TILE)
type Pt = [number, number]
export const TYPE_ID = 'desk-type'
/** The strike point (the column a letter's left edge lands on), the paper's margin and width (cells). */
export const STRIKE_X = 70, MARGIN = 4, PAPER_W = 6 * COLS - 1 + 2 * MARGIN
/** Card rows: the paper's top and bottom, the type line's top, a line's height; the type guide, the ribbon, the platen. */
export const PAPER = { top: 9, bottom: 65 } as const, LINE_Y = 54, LINE_H = 9, GUIDE = 62, RIBBON = 63, PLATEN = { y: 66, h: 6 } as const
/** The body, the basket's centre and radius, the bell. */
const BODY = { x: 2, y: 77, w: 140, h: 65 } as const, BASKET = { cx: STRIKE_X + 2, cy: 76, r: 9 } as const, BELL: Pt = [130, 86]
/** Sites on the card: the carriage runs off either side as it moves. */
const onCard = (ps: Pt[]): Pt[] => ps.filter(([x, y]) => x >= 0 && x <= TILE.cols - 1 && y >= 0 && y <= TILE.rows - 1)
/** The paper's left edge with the carriage at column c (fractional while it moves). */
export const paperLeft = (c: number) => Math.round(STRIKE_X - MARGIN - 6 * c)

// ── the keys ──────────────────────────────────────────────────────────────────
interface Keycap { id: string; ch: string; x: number; y: number }
const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'], KEY_Y = [94, 106, 118], KEY_X = [16, 22, 28], PITCH = 12, KEY_R = 5
export const KEYCAPS: Keycap[] = ROWS.flatMap((row, j) => [...row].map((ch, i) => ({ id: `k${ch}`, ch, x: KEY_X[j] + i * PITCH, y: KEY_Y[j] })))
const SPACE = { x: 34, y: 126, w: 68, h: 8 } as const, RED_BTN = { x: 108, y: 124, w: 30, h: 12 } as const
export const typeControls: Control[] = [
  { key: 'paper', kind: 'button', text: 'keys', box: [0, PAPER.top - 1, TILE.cols, PLATEN.y + PLATEN.h - PAPER.top + 2], label: 'Typewriter: type to strike letters; Backspace steps back, Enter starts a new line' },
  ...KEYCAPS.map((k): Control => ({ key: k.id, kind: 'button', box: [k.x - KEY_R - 1, k.y - KEY_R - 1, 2 * KEY_R + 2, 2 * KEY_R + 2], label: k.ch })),
  { key: 'kspace', kind: 'button', box: [SPACE.x - 2, SPACE.y - 2, SPACE.w + 4, SPACE.h + 4], label: 'Space' },
  { key: 'ribbon', kind: 'toggle', box: [RED_BTN.x - 2, RED_BTN.y - 2, RED_BTN.w + 4, RED_BTN.h + 4], label: 'Red ribbon' },
]
const TAPS = [...KEYCAPS.map(k => k.id), 'kspace']

// ── state ─────────────────────────────────────────────────────────────────────
/** `own`: a visitor has typed, `m` is theirs. `seen`: the keys read from the typing field (NaN: not yet synced). */
const S = { own: false, lastT: -Infinity, m: blank(), seen: NaN }
const presses = pressReader(typeControls, TAPS)
export function resetType() { Object.assign(S, { own: false, lastT: -Infinity, m: blank(), seen: NaN }); presses.reset() }
export const typeState = () => ({ own: S.own, col: S.m.col, lines: S.m.lines.map(l => lineText(l)), rang: S.m.rang })

function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t
  if (!still) {
    if (t < S.lastT - .5) { resetType(); presses.reset(ctx) }
    S.lastT = t
  }
  // keys from the typing field, then the keys drawn on the card, in the order they came
  let typed = ''
  if (Number.isNaN(S.seen)) S.seen = keysSince(ctx.data.keys, 0).count
  else { const r = keysSince(ctx.data.keys, S.seen); typed = r.keys; S.seen = r.count }
  for (const id of presses.read(ctx, still)) typed += id === 'kspace' ? ' ' : id.slice(1)
  const red = (ctx.data.ribbon ?? 0) >= .5
  for (const k of typed) {
    // the first key takes the page over from the demo, as it stands
    if (!S.own) { S.own = true; S.m = still ? settled(demoAt(TYPE_STILL), TYPE_STILL) : demoAt(t) }
    key(S.m, k, still ? -Infinity : t, red)
  }
  if (!still) settle(S.m, t)
}

// ── a frame ───────────────────────────────────────────────────────────────────
/** A line as it reads: the last letter struck in each column. */
function lineText(line: readonly Strike[], t = Infinity): string {
  const cols: string[] = []
  for (const s of line) if (s.at <= t) cols[s.col] = s.ch
  return Array.from(cols, c => c ?? ' ').join('').trimEnd()
}
const cells = new Cells()
/** The sheet and its letters, the type guide and the ribbon, the keys' letters. */
function paint(m: Machine, t: number, red: boolean, down: ReadonlySet<string>) {
  cells.clear()
  const left = paperLeft(carriageAt(m, t)), pos = feedAt(m, t)
  for (let y = PAPER.top; y <= PAPER.bottom; y++) { cells.set(left, y, .8, Tn.Mid); cells.set(left + PAPER_W - 1, y, .8, Tn.Mid) }
  m.lines.forEach((line, j) => {
    const y = Math.round(LINE_Y - (pos - j) * LINE_H)
    if (y > GUIDE || y + 6 < PAPER.top) return
    // the top line fades where the paper leaves the card
    const tn = y < PAPER.top + 4 ? Tn.Mid : Tn.Value
    for (const s of line) if (s.at <= t) cells.text(s.ch, left + MARGIN + 6 * s.col, y, s.red ? Tn.Active : tn, PAPER.top, GUIDE - 1)
  })
  // the type guide, its notch over the strike point; the ribbon under it, the red half lit only when it is up
  for (let x = STRIKE_X - 5; x <= STRIKE_X + 9; x++) if (x < STRIKE_X + 1 || x > STRIKE_X + 3) cells.set(x, GUIDE, .7, Tn.Mid)
  for (let x = STRIKE_X - 8; x <= STRIKE_X + 12; x++) { cells.set(x, RIBBON, .9, Tn.Mid); cells.set(x, RIBBON + 1, red ? 1 : .6, red ? Tn.Active : Tn.Faint) }
  for (const k of KEYCAPS) cells.text(k.ch, k.x - 2, k.y - 3, down.has(k.id) ? Tn.Value : Tn.Mid)
}

/** The typebar's slot in the basket for a letter, as an angle below the centre (degrees). */
const slot = (ch: string) => 25 + 130 * ((Math.max(0, 'QAZWSXEDCRFVTGBYHNUJMIKOLP'.indexOf(ch)) * 7) % 26) / 25
const basket = (deg: number): Pt => [BASKET.cx + BASKET.r * dcos(deg * Math.PI / 180), BASKET.cy + BASKET.r * dsin(deg * Math.PI / 180)]
/** A typebar swinging from its slot to the strike point and back: dots along it, `k` 0 (at rest) to 1 (striking). */
function typebar(ch: string, k: number): Pt[] {
  const [x0, y0] = basket(slot(ch)), x1 = x0 + (STRIKE_X + 2 - x0) * k, y1 = y0 + (GUIDE - 1 - y0) * k
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2))
  return Array.from({ length: n + 1 }, (_, i): Pt => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n])
}

export function typeLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing, live = !pureDraw(ctx)
  if (live) input(ctx, still)
  // the demo's still and a still page are drawn settled: no swing, no glide
  const m = S.own ? S.m : still ? settled(demoAt(TYPE_STILL), TYPE_STILL) : demoAt(ctx.t)
  const t = still ? Infinity : ctx.t, red = (ctx.data.ribbon ?? 0) >= .5
  // the strike under way: its typebar is up and its key is down
  let hit: Strike | undefined
  for (const line of m.lines.slice(-2)) for (const s of line) if (t >= s.at && t - s.at < STRIKE && (!hit || s.at > hit.at)) hit = s
  const down = new Set(TAPS.filter(id => ui(ctx, id).pressed || (ctx.data[id] ?? 0) >= .5))
  if (hit) down.add(hit.ch === ' ' ? 'kspace' : `k${hit.ch}`)
  paint(m, t, red, down)
  const words = m.lines.slice(-2).map(l => lineText(l, t)).filter(Boolean).join(' / ')
  const ring = m.bells.reduce((r, b) => (t >= b && t - b < RING ? (t - b) / RING : r), -1), rung = ring >= 0 || (still && m.rang)
  const left = paperLeft(carriageAt(m, t)), x0 = left - 5, x1 = left + PAPER_W + 4, py = PLATEN.y + PLATEN.h / 2
  const lever: Pt[] = [[x0 - 6, py - 3], [x0 - 8, py - 6], [x0 - 10, py - 9], [x0 - 12, py - 11]]
  const s = ui(ctx, 'ribbon'), clock = still ? 0 : ctx.t
  const ups = KEYCAPS.filter(k => !down.has(k.id)), downs = KEYCAPS.filter(k => down.has(k.id))
  const rings = (ks: Keycap[]) => ks.flatMap(k => circle(k.x, k.y, KEY_R)(0, 2.4))
  const out: Layer[] = [
    cells.layer(words),
    // the platen across the carriage, a knob at each end, the return lever up from the left one
    layer(T.dots(onCard(rr(x0, PLATEN.y, x1 - x0, PLATEN.h, 3)(0, 2.2)), 1), 'mid'),
    layer(T.dots(onCard([[x0 - 4, py], [x1 + 4, py]]), 3.2), 'mid'),
    layer(T.dots(onCard(lever), 1.2), 'mid'),
    layer(T.dots(onCard([[x0 - 13, py - 12]]), 2.4), 'mid'),
    // the body, the basket of typebars at rest, and the one striking
    layer(T.dots(rr(BODY.x, BODY.y, BODY.w, BODY.h, 8)(0, 3.3), 1.5), 'mid'),
    layer(T.dots(Array.from({ length: 12 }, (_, i) => basket(25 + (130 * i) / 11)), 1.1), 'faint'),
    ...(hit && hit.ch !== ' ' && !still ? [layer(T.dots(typebar(hit.ch, Math.sin((Math.PI * (t - hit.at)) / STRIKE)), 1.3), 'value')] : []),
    // the keys: a ring each, in while struck or pressed; the space bar; RED with its lamp
    layer(T.dots(rings(ups), 1), 'faint'),
    ...(downs.length ? [layer(T.dots(rings(downs), 1), 'value')] : []),
    layer(T.dots(rr(SPACE.x, SPACE.y, SPACE.w, SPACE.h, 4)(0, 2.4), 1), down.has('kspace') ? 'value' : 'faint'),
    layer(T.dots(rr(RED_BTN.x, RED_BTN.y, RED_BTN.w, RED_BTN.h, 3)(0, 2.2), 1), s.pressed ? 'idle' : 'mid'),
    layer(T.dots([[RED_BTN.x + 6, RED_BTN.y + RED_BTN.h / 2]], 2.2), red ? 'active' : 'faint'),
    layer(T.text('RED', RED_BTN.x + 11, RED_BTN.y + 3), 'value'),
    // the bell on the frame: lit as it rings, two rings of sound going out
    layer(T.dots(dome, 1.3), rung ? 'value' : 'mid'),
    layer(T.dots([[BELL[0], BELL[1] + 1]], 2.4), rung ? 'value' : 'mid'),
    ...(ring >= 0 ? [6, 10].map((r, i) => layer(at(T.dots(arc(r), 1.1), Math.max(0, 1 - Math.abs(ring * 2 - i * .6 - .3))), 'value')) : []),
    ...(still && m.rang ? [layer(T.dots(arc(6), 1.1), 'mid')] : []),
  ]
  if (ui(ctx, 'paper').focus) out.push(marching(rr(1, PAPER.top - 1, 141, PLATEN.y + PLATEN.h - PAPER.top + 1, 4), clock, 0))
  if (s.focus) out.push(marching(rr(RED_BTN.x, RED_BTN.y, RED_BTN.w, RED_BTN.h, 3), clock, 2))
  if (ui(ctx, 'kspace').focus) out.push(marching(rr(SPACE.x, SPACE.y, SPACE.w, SPACE.h, 4), clock, 2))
  for (const k of KEYCAPS) if (ui(ctx, k.id).focus) out.push(marching(circle(k.x, k.y, KEY_R), clock, 2))
  return out
}
/** The bell: a dome on a short stand. */
const dome: Pt[] = [
  ...Array.from({ length: 7 }, (_, i): Pt => { const a = Math.PI * (1 + i / 6); return [BELL[0] + 5 * dcos(a), BELL[1] + 2 + 5 * dsin(a)] }),
  [BELL[0], BELL[1] + 5], [BELL[0], BELL[1] + 7],
]
/** The bell's sound: an arc over it. */
const arc = (r: number): Pt[] => Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (1.2 + (.6 * i) / 6); return [BELL[0] + r * dcos(a), BELL[1] + 2 + r * dsin(a)] })

export const deskType: WidgetPreset = {
  id: TYPE_ID, name: 'Typewriter', label: 'TYPEWRITER', group: 'composite', chrome: 'dots', grid: TILE, animated: true,
  style: tileStyle,
  defaults: { paper: 0, keys: 0, ribbon: 0, kspace: 0, ...Object.fromEntries(KEYCAPS.map(k => [k.id, 0])) },
  controls: typeControls,
  layers: typeLayers,
}
