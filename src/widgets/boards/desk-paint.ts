/**
 * DESK · one frame of the printer (#464), painted into two rasters: the card's cells (paper, 5 × 7 ink, the head,
 * tractors, rails and the front panel) and the 2-cell lattice (the stipple and the hero lines), each with a tone per
 * dot. `./desk.ts` turns them into two layers.
 *
 * The paper is continuous: paper row s sits at card row `PY + s - feed`, where `feed` is the paper row under the head's
 * top pin. Forms are `FORM` rows long, perforated on row 0; tractor holes every `HOLE` rows down both margins, with a
 * perforated line inside them; the print area carries faint green-bar bands. Paper above a tear is gone.
 */
import { ihash } from '../../engine/noise/dmath'
import { GLYPH_ADVANCE, glyph } from '../../engine/fields/bitmapFont'
import { BAND, COLS, FIRST, FORM, INK, L2, LR, RED, X0, X1, type Receipt } from './desk-receipt'
import { printed, type PrintState } from './desk-print'

/** Card rows: the paper's top, the head's top pin, the tear bar (where a finished form's perforation rests), the bail bar above it. */
export const PT = 8, PY = 108, TB = PY - FIRST, BAIL = TB + 3
/** The head's box (rows) and half width; the ribbon cartridge's rows; the front panel's top row. */
export const HEAD = { top: BAIL + 2, bottom: 128, half: 13 } as const, CART = { top: 118, bottom: 128 } as const, BODY = 130
/** The paper's edges, the tractor holes' columns, the margin perforations' columns (card cells). */
export const PL = 5, PR = 138, HOLES = [10, 133] as const, PERF = [16, 127] as const
/** Paper rows between tractor holes; the hole ring's radius; the tractor units' columns; the bail rollers' columns. */
export const HOLE = 8, HOLE_R = 2.4, TRACTORS: readonly (readonly [number, number])[] = [[0, 20], [123, 143]], ROLLERS = [44, 72, 100] as const
export const Tn = { None: 0, Faint: 1, Mid: 2, Value: 3, Active: 4, Idle: 5 } as const
export type Tn = typeof Tn[keyof typeof Tn]
export const ROWS = 144, NY2 = 72

export interface Frame {
  /** Form index of the receipt being printed (or last printed), and where it is. */
  k: number; st: PrintState
  /** Receipts by form index (k and the two before it, as far as they show). */
  forms: (k: number) => Receipt | undefined
  /** Paper rows below this are gone (torn off); `fade` 0 to 1 dissolves rows from `cutFrom` to `cut` as they go. */
  cut: number; cutFrom: number; fade: number
  /** 0 to 1: how far a tear has run along the perforation at the tear bar (a drag in progress). */
  tearing: number
}

export const cells = new Float32Array(144 * ROWS), cellTone = new Uint8Array(144 * ROWS)
export const lat = new Float32Array(L2 * NY2), latTone = new Uint8Array(L2 * NY2)
const set = (x: number, y: number, v: number, tn: Tn) => {
  if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return
  cells[y * COLS + x] = v; cellTone[y * COLS + x] = tn
}
const mod = (a: number, n: number) => ((a % n) + n) % n

/** Lattice origin row for a feed: the lattice keeps to the paper's even rows. */
export const latOrigin = (feed: number) => mod(PY - feed, 2)

export function paint(f: Frame, hx: number) {
  cells.fill(0); cellTone.fill(Tn.None); lat.fill(0); latTone.fill(Tn.None)
  const abs = f.k * FORM + f.st.feed, oy = latOrigin(f.st.feed)
  const shown = (s: number, x: number) => s >= f.cut || (s >= f.cutFrom && f.fade < 1 && (ihash(x, s, 464) >>> 8) / 16777216 > f.fade)
  const hidden = (x: number, y: number) => (y >= HEAD.top && y <= HEAD.bottom && Math.abs(x - hx) <= HEAD.half)
  for (let y = PT; y < CART.top; y++) {
    const s = abs + y - PY, k = Math.floor(s / FORM), row = s - k * FORM, rec = f.forms(k)
    for (let x = PL; x <= PR; x++) {
      if (!shown(s, x) || hidden(x, y)) continue
      // the sheet: its edges, the margin strips with their holes and perforations
      if (x === PL || x === PR) { set(x, y, .8, Tn.Mid); continue }
      if (x === PERF[0] || x === PERF[1]) { if (mod(s, 2) === 0) set(x, y, .7, Tn.Mid); continue }
      if (x < PERF[0] || x > PERF[1]) {
        const dx = x - (x < PERF[0] ? HOLES[0] : HOLES[1]), dy = mod(s, HOLE) - HOLE / 2, d = Math.sqrt(dx * dx + dy * dy)
        if (d < HOLE_R - .45) continue
        if (Math.abs(d - HOLE_R) < .55) set(x, y, .8, Tn.Mid)
        else if (mod(x + s, 2) === 0) set(x, y, 1, Tn.Faint)
        continue
      }
      if (row === 0) { if (mod(x, 2) === 0) set(x, y, .85, Tn.Mid); continue }
      const v = rec && rec.ink1[row * COLS + x]
      if (v && (k < f.k || printed(f.st, row, x))) { set(x, y, 1, v === RED ? Tn.Active : Tn.Value); continue }
    }
  }
  // the lattice: the stipple and the hero lines, where they are printed and not under the head
  for (let r = 0; r < NY2; r++) {
    const y = oy + 2 * r
    if (y < PT || y + 1 >= CART.top) continue
    const s = abs + y - PY, k = Math.floor(s / FORM), row = s - k * FORM, rec = f.forms(k)
    if (!rec || row & 1) continue
    for (let c = X0 >> 1; c <= X1 >> 1; c++) {
      const i = (row >> 1) * L2 + c, v = row >> 1 < LR ? rec.ink2[i] : 0
      if (v <= .02 || !shown(s, 2 * c) || hidden(2 * c, y) || hidden(2 * c + 1, y) || hidden(2 * c, y + 1)) continue
      if (k === f.k && !(printed(f.st, row, 2 * c) && printed(f.st, row + 1, 2 * c + 1))) continue
      lat[r * L2 + c] = v; latTone[r * L2 + c] = rec.red2[i] ? Tn.Active : Tn.Value
    }
  }
  // a tear running along the perforation at the tear bar: its holes light up, left to right
  if (f.tearing > 0) {
    const s = abs + TB - PY
    if (mod(s, FORM) === 0) for (let x = PL; x <= PR; x++) if (mod(x, 2) === 1 && (x - PL) / (PR - PL) <= f.tearing) set(x, TB, 1, Tn.Value)
  }
  mechanism(f, hx, abs)
}

/** Sites drawn over the cells: the tractors' belt pins and the bail rollers (big dots), set by `paint`. */
export const pins: [number, number][] = []

/** The bail bar and its rollers, the tractors, the ribbon cartridge, the head and its pins, the front panel's edge. */
function mechanism(f: Frame, hx: number, abs: number) {
  const { top, bottom, half } = HEAD, rec = f.forms(f.k)
  pins.length = 0
  // the bail bar over the tear bar, three rollers holding the paper down
  for (let x = 1; x < COLS - 1; x++) set(x, BAIL, .9, Tn.Mid)
  for (const x of ROLLERS) pins.push([x, BAIL])
  // the ribbon cartridge between the tractors: its case, the ribbon inside creeping on as the head moves
  const creep = mod(hx >> 1, 4)
  for (let x = TRACTORS[0][1] + 1; x < TRACTORS[1][0]; x++) {
    set(x, CART.top, .9, Tn.Mid); set(x, CART.bottom, .9, Tn.Mid)
    for (let y = CART.top + 2; y <= CART.bottom - 2; y++) if (mod(x + y + creep, 4) === 0) set(x, y, .55, Tn.Faint)
  }
  // tractors: a lid over each margin with the belt in a slot, its pins in the paper's holes
  for (const [a, b] of TRACTORS) {
    const hx0: number = a < 60 ? HOLES[0] : HOLES[1]
    for (let y = BAIL + 1; y <= CART.bottom; y++) for (let x = a; x <= b; x++) {
      const s = abs + y - PY, edge = y === BAIL + 1 || y === CART.bottom || x === a || x === b, slot = Math.abs(x - hx0) <= 3
      if (edge) { set(x, y, .9, Tn.Mid); continue }
      if (slot) { set(x, y, 0, Tn.None); if (Math.abs(x - hx0) === 3) set(x, y, .6, Tn.Idle); else if (x === hx0 && mod(s, 2) === 0) set(x, y, .5, Tn.Faint); continue }
      // the lid: ribbed, with a lock lever on the outside
      set(x, y, mod(y, 3) === 0 ? .5 : 0, mod(y, 3) === 0 ? Tn.Faint : Tn.None)
    }
    for (let y = BAIL + 3; y < CART.bottom - 2; y++) { const s = abs + y - PY; if (mod(s - HOLE / 2, HOLE) === 0) pins.push([hx0, y]) }
  }
  // the carriage: a box with a finned heat sink each side of the nose, the pin plate, its name plate below
  for (let x = hx - half; x <= hx + half; x++) for (let y = top; y <= bottom; y++) {
    const dx = Math.abs(x - hx), edge = y === top || y === bottom || dx === half
    if (edge) { set(x, y, 1, Tn.Mid); continue }
    if (dx === 3 && y >= PY - 2 && y <= PY + BAND + 2) { set(x, y, .9, Tn.Mid); continue }
    if (y === PY - 2 && dx < 3) { set(x, y, .9, Tn.Mid); continue }
    if (y === PY + BAND + 2 && dx < 3) { set(x, y, .9, Tn.Mid); continue }
    const fin = dx >= 5 && dx <= half - 2 && mod(dx, 2) === 1 && y > top + 1 && y < PY + BAND + 3
    set(x, y, fin ? .75 : 0, fin ? Tn.Mid : Tn.None)
  }
  for (let x = hx - half + 2; x <= hx + half - 2; x++) set(x, PY + BAND + 4, .7, Tn.Mid)
  stamp('9PIN', hx - 11, PY + BAND + 6)
  // the nine pins: the ones striking this column light up
  for (let j = 0; j < 9; j++) {
    const row = f.st.feed + j, v = rec && j < BAND && f.st.firing ? rec.ink1[row * COLS + hx] || (rec.ink2[(row >> 1) * L2 + (hx >> 1)] > .02 ? INK : 0) : 0
    set(hx, PY + j, v ? 1 : .45, v ? Tn.Value : Tn.Faint)
  }
  // the front panel's edge
  for (let x = 0; x < COLS; x++) set(x, BODY, .9, Tn.Mid)
}
/** Small 5 × 7 type on the cells (the head's name plate). */
function stamp(s: string, x: number, y: number) {
  ;[...s].forEach((ch, i) => glyph(ch).forEach((bits, gy) => bits.forEach((on, gx) => { if (on) set(x + i * GLYPH_ADVANCE + gx, y + gy, .8, Tn.Idle) })))
}
