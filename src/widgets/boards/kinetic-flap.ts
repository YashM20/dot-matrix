/**
 * Kinetic board, 01 FLAP (#129, #535): a split-flap departures board of three rows, whose middle row holds the
 * board's word and is the way to change it.
 *
 * Every module is a tall tile on lattice 2: a plate of faint dots with an empty row across the middle, the split
 * between its two leaves. The 5 × 7 letter is set tall on it (each half's inner rows doubled, so the bars stay one
 * dot) and the split runs through it like a real flap. During a flip the falling leaf is drawn as its own plate, a
 * step brighter, folding about the split with its letter in red: the board's one red.
 *
 * The rows, twelve modules each, on the one lattice: a departure line on top, the word in the middle, a status line
 * below. The word row flips forward round the drum (blank, A to Z, 0 to 9, ! ? - .) to blank, rests, and flips on
 * round to its letter, the modules 50 ms apart; the other two each swap to their next line and back at their own
 * time, so the board flips in sequence. Every row is back at rest before the loop ends.
 *
 * Each word module is a vertical stepper: tap its top half for the next character, the bottom half for the one before
 * (Up and Down on a focused module, Left and Right to the next one, one tab stop for the row; Home blanks it). The modules are board-shared data, so every card on the
 * board takes the new word at once, and this card writes it to `?word=` (`keepWord`). While a module is hovered
 * or focused the loop rests, and an edited module flips to its new character on its own.
 */
import { SPLIT_FLAP } from '../creditSources'
import type { Control } from '../../engine/context'
import type { Tone } from '../../engine/types'
import { ADV, DRUM, GW, SLOTS, bitsOf, fromSlots, slotKey, slotText, slotsOf, toSlots, type Cell } from '../../engine/kinetic/word'
import { FLAP, flapAt, flapLoop, flapSteps, type FlapState } from '../../engine/kinetic/glyphs'
import { dsin } from '../../engine/noise/trig'
import { layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { SCREEN, T, WORD, footer, keepWord, loopTime, paint, stage, tile } from './kinetic-kit'

/** Font rows on each leaf, top to bottom: the inner rows doubled, so the letter stands tall and its bars stay one dot. */
const TOP = [0, 1, 1, 2, 2], BOTTOM = [4, 4, 5, 5, 6]
/** The font's middle row sits on the split: the plate has a gap there, the letter does not. */
const MIDDLE = 3
/** Plate rows above and below the letter. */
const MARGIN = 1
/** Tile rows: margin, top leaf, the split, bottom leaf, margin. The split is row `SPLIT`. */
const SPLIT = MARGIN + TOP.length, ROWS = SPLIT + 1 + BOTTOM.length + MARGIN
/** The font row on tile row `y` (-1 = plate only). */
const FONT_ROW = Array.from({ length: ROWS }, (_, y) => (y === SPLIT ? MIDDLE : y < SPLIT ? TOP[y - MARGIN] : BOTTOM[y - SPLIT - 1]) ?? -1)

/**
 * The other rows: each shows `a`, swaps to `b` at `swap` s and back to `a` at `back` s (module `m` 50 ms later),
 * its letters a step dimmer than the word. Every swap lands well inside the loop (scripts/kinetic.ts checks it).
 */
interface Line { a: number[]; b: number[]; swap: number; back: number }
const line = (a: string, b: string, swap: number, back: number): Line => ({ a: toSlots(a), b: toSlots(b), swap, back })
export const FLAP_LINES = { depart: line('08.42 PLAT 3', '09.05 PLAT 7', .5, 4.9), status: line('ON TIME', 'BOARDING', 2.3, 5.7) }
const lineState = (l: Line, m: number, t: number): FlapState => {
  const d = m * FLAP.stagger
  if (t < l.swap + d) return { at: l.a[m] }
  if (t < l.back + d) return flapAt(l.a[m], flapSteps(l.a[m], l.b[m]), t - l.swap - d)
  return flapAt(l.b[m], flapSteps(l.b[m], l.a[m]), t - l.back - d)
}

/** The board on lattice 2: three rows of twelve tiles six dots apart (the card's full width), `GAP` rows apart. */
const K = 2, WIDTH = SLOTS * ADV - 1, GAP = 4, BOARD = 3 * ROWS + 2 * GAP
const CAP = Math.round(SCREEN.middle - (BOARD * K) / 2)
export const FLAP_STAGE = stage(WIDTH, K, CAP)
/** First lattice row of each board row (word coordinates), and the word row's first card row. */
const ROW_Y = { depart: 0, word: ROWS + GAP, status: 2 * (ROWS + GAP) }
const WORD_TOP = CAP + ROW_Y.word * K
const colOf = (m: number) => FLAP_STAGE.origin[0] + (FLAP_STAGE.c0 + m * ADV) * K
/** A word module's press box: its tile and the gaps above and below it, where the + and - cues show. */
const BOX = { top: WORD_TOP - GAP * K, h: (ROWS + 2 * GAP) * K }
/** Plate brightness: the module at rest, and the hovered or focused one. */
const PLATE = 1, PLATE_HOT = .7
/** An edit flips faster than the loop. */
const EDIT_FLIP = .03

const controls: Control[] = Array.from({ length: SLOTS }, (_, m): Control => ({
  key: slotKey(m), kind: 'stepper', orientation: 'vertical', min: 0, max: DRUM.length, step: 1, wrap: true,
  box: [colOf(m) - 1, BOX.top, ADV * K, BOX.h], label: `Flap ${m + 1}`, group: 'flaps',
  valueText: v => { const ch = DRUM[((Math.round(v) % DRUM.length) + DRUM.length) % DRUM.length]; return !ch || ch === ' ' ? 'blank' : ch },
}))

/**
 * One module at word column `x0`, tile top `y0`. At rest: the plate, the split and the letter in `ink`. Mid-flip the
 * new top half and the old bottom half stand behind the leaf; the leaf (the old top half falling, then the new
 * bottom half landing) folds about the split, its rows squeezed toward it by |cos πφ| and rounded to whole rows,
 * and hides what it covers. Edge-on, the whole leaf lies on the split row.
 */
function moduleCells(out: Cell[], s: FlapState, x0: number, y0: number, ink: Tone, hot = false) {
  const plate: Tone = hot ? 'idle' : 'faint', pv = hot ? PLATE_HOT : PLATE
  const at = 'at' in s, a = bitsOf(DRUM[at ? s.at : s.a]), b = at ? a : bitsOf(DRUM[s.b]), phase = at ? 0 : s.phase
  const fold = at ? 1 : Math.abs(dsin(Math.PI * phase + Math.PI / 2)), falling = phase < .5
  const lit = (bits: boolean[][], y: number, c: number) => FONT_ROW[y] >= 0 && bits[FONT_ROW[y]][c]
  for (let c = 0; c < GW; c++) if (lit(falling ? a : b, SPLIT, c)) out.push({ x: x0 + c, y: y0 + SPLIT, tone: ink, v: 1 })
  // the leaf in motion covers the rows between the split and its folded edge
  const reach = at ? 0 : Math.round((falling ? SPLIT : ROWS - 1 - SPLIT) * fold)
  for (let y = 0; y < ROWS; y++) {
    if (y === SPLIT) continue
    const top = y < SPLIT, covered = !at && (falling ? top && y >= SPLIT - reach : !top && y <= SPLIT + reach)
    if (covered) continue
    for (let c = 0; c < GW; c++) out.push(lit(top ? b : a, y, c) ? { x: x0 + c, y: y0 + y, tone: ink, v: 1 } : { x: x0 + c, y: y0 + y, tone: plate, v: pv })
  }
  if (at) return
  // the leaf: its own plate a step brighter, its letter red while it turns, rows folded toward the split
  const leaf: Tone = fold > .8 ? ink : 'active'
  for (let y = 0; y < ROWS; y++) {
    if (y === SPLIT || (falling ? y > SPLIT : y < SPLIT)) continue
    const fy = y0 + Math.round(SPLIT + (y - SPLIT) * fold)
    for (let c = 0; c < GW; c++) out.push(lit(falling ? a : b, y, c) ? { x: x0 + c, y: fy, tone: leaf, v: 1 } : { x: x0 + c, y: fy, tone: 'mid', v: PLATE })
  }
}

// Edits in flight: when a module's value changes on an interaction frame, it flips from what it showed. Kept per
// module, dropped when the flip lands. Frames without interaction (goldens, checks) never record one. A pure draw
// (#565: describe(), an export, X-ray) reads them as they stand and records, drops and forgets nothing (#570).
let seen: number[] | undefined, seenT = -Infinity, tapped = false
const edits: ({ from: number; since: number } | undefined)[] = []
/** Forget every edit and the first tap (a fresh page, and the checks). */
export function resetFlap() { seen = undefined; seenT = -Infinity; tapped = false; edits.length = 0 }
const interacting = (ctx: WidgetContext) => !ctx.reducedMotion && (ctx.hover !== undefined || ctx.focus !== undefined || ctx.pressed !== undefined || !!ctx.pointers?.length)
function editStates(slots: number[], ctx: WidgetContext): (m: number) => FlapState | undefined {
  const pure = pureDraw(ctx)
  if (!pure) {
    if (!seen || ctx.t < seenT) edits.length = 0
    else if (interacting(ctx)) slots.forEach((v, m) => { if (v !== seen![m]) { edits[m] = { from: seen![m], since: ctx.t }; tapped = true } })
    seen = slots.slice(); seenT = ctx.t
  }
  return m => {
    const e = edits[m]
    if (!e) return undefined
    const steps = flapSteps(e.from, slots[m]), tau = ctx.t - e.since
    if (pure && tau < 0) return undefined
    if (tau >= steps * EDIT_FLIP) { if (!pure) edits[m] = undefined; return undefined }
    return flapAt(e.from, steps, tau, EDIT_FLIP)
  }
}
const moduleOf = (key: string | undefined) => (key && /^w\d+$/.test(key) ? +key.slice(1) : -1)

export const ktFlap: WidgetPreset = {
  id: 'kt-flap', name: 'Split-Flap', label: 'FLAP', numbered: true, ...tile, defaults: WORD, controls,
  credit: SPLIT_FLAP,
  layers: ctx => {
    // the word goes to the board and the link from live frames only
    if (!pureDraw(ctx)) keepWord(ctx.data)
    const slots = slotsOf(ctx.data), word = fromSlots(slots), hot = moduleOf(ctx.focus ?? ctx.pressed ?? ctx.hover)
    const engaged = ctx.hover !== undefined || ctx.focus !== undefined || ctx.pressed !== undefined
    const t = engaged ? 0 : loopTime(ctx), lt = t % FLAP.period, text = slotText(slots), edit = editStates(slots, ctx)
    const cells: Cell[] = []
    let flipping = false
    for (let m = 0; m < SLOTS; m++) {
      const s = edit(m) ?? flapLoop(Math.max(0, DRUM.indexOf(text[m])), m, t)
      if (!('at' in s)) flipping = true
      moduleCells(cells, s, m * ADV, ROW_Y.word, 'value', m === hot)
      moduleCells(cells, lineState(FLAP_LINES.depart, m, lt), m * ADV, ROW_Y.depart, 'idle')
      moduleCells(cells, lineState(FLAP_LINES.status, m, lt), m * ADV, ROW_Y.status, 'idle')
    }
    // the caption asks for a tap until the first edit, then names what the word row is doing
    const idle = !tapped ? 'TAP A FLAP' : flipping ? 'FLIPPING' : 'SET'
    const cues = hot < 0 ? [] : [
      layer(T.text('+', colOf(hot) + 5, WORD_TOP - GAP * K, { align: 'center' }), 'idle'),
      layer(T.text('-', colOf(hot) + 5, WORD_TOP + ROWS * K + 1, { align: 'center' }), 'idle'),
    ]
    return [
      ...paint(FLAP_STAGE, { cells, marks: [] }, { screen: false }),
      ...cues,
      ...footer(lt / FLAP.period, hot >= 0 ? `FLAP ${hot + 1}  ${DRUM[slots[hot]] === ' ' ? 'BLANK' : DRUM[slots[hot]]}` : idle, `${word.length}/${SLOTS}`),
    ]
  },
}
