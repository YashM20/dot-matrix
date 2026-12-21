/**
 * DESK · one frame of the printer (#464), painted into two rasters: the card's cells (paper, 5 × 7 ink, the head,
 * tractors, platen, rail, ribbon cartridge and the front panel) and the 2-cell lattice (the stipple and the hero
 * lines), each with a tone per dot, plus a few big sites (rollers, belt pins, platen knobs, the head's pin bank).
 * `./desk.ts` turns them into layers.
 *
 * The paper is continuous: paper row s sits at card row `PY + s - feed`, where `feed` is the paper row under the head's
 * top pin. Forms are `FORM` rows long, perforated on row 0; tractor holes every `HOLE` rows down both margins, with a
 * perforated line inside them. Paper above a tear is gone; below the print line it wraps under the platen.
 */
import { ihash } from '../../engine/noise/dmath'
import { TONE } from '../../engine/buffer/dotBuffer'
import { BAND, COLS, FIRST, FORM, INK, L2, LR, RED, X0, X1, type Receipt } from './desk-receipt'
import { printed, type PrintState } from './desk-print'

/**
 * Card rows: the paper's top; the tear bar (where a finished form's perforation rests, so the whole form shows above
 * it); the head's top pin; the bail bar just below the tear bar.
 */
export const PT = 8, TB = PT + FORM - FIRST, PY = TB + FIRST, BAIL = TB + 3
/** The platen roller's rows (the paper wraps under it), the rail the carriage slides on, the ribbon cartridge, the front panel's top row. */
export const PLATEN = { top: PY + 10, bottom: PY + 16 } as const, RAIL = PY + 18, CART = { top: PY + 21, bottom: PY + 33 } as const, BODY = PY + 34
/** The carriage's box (rows) and half width; the row of its pin bank (nine lamps, one per pin). */
export const HEAD = { top: BAIL + 2, bottom: CART.bottom, half: 15 } as const, BANK = CART.top + 4
/** The ribbon spools' centres (columns) and radius. */
export const SPOOLS = [26, 117] as const, SPOOL_R = 4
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

export interface PaintTarget {
  cells: Float32Array; cellTone: Uint8Array; cellToneIdx: Int8Array
  lat: Float32Array; latTone: Uint8Array; latToneIdx: Int8Array
  pins: [number, number][]; bankLit: [number, number][]; bankRest: [number, number][]
}
export function makePaintTarget(): PaintTarget {
  return {
    cells: new Float32Array(144 * ROWS), cellTone: new Uint8Array(144 * ROWS), cellToneIdx: new Int8Array(144 * ROWS).fill(-1),
    lat: new Float32Array(L2 * NY2), latTone: new Uint8Array(L2 * NY2), latToneIdx: new Int8Array(L2 * NY2).fill(-1),
    pins: [], bankLit: [], bankRest: [],
  }
}
export const liveTarget = makePaintTarget()
export const cells = liveTarget.cells, cellTone = liveTarget.cellTone, cellToneIdx = liveTarget.cellToneIdx
export const lat = liveTarget.lat, latTone = liveTarget.latTone, latToneIdx = liveTarget.latToneIdx
const TN_IDX = [-1, TONE.faint, TONE.mid, TONE.value, TONE.active, TONE.idle]
const setAt = (dst: PaintTarget, x: number, y: number, v: number, tn: Tn) => {
  if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return
  const i = y * COLS + x
  dst.cells[i] = v; dst.cellTone[i] = tn; dst.cellToneIdx[i] = TN_IDX[tn]
}
const mod = (a: number, n: number) => ((a % n) + n) % n

// Precomputed 8-row repeating tractor margin strip (PL..PERF[0]-1 and PERF[1]+1..PR): bit-identical to Math.sqrt per pixel
const MARGIN_V = new Float32Array(HOLE * COLS), MARGIN_TN = new Uint8Array(HOLE * COLS)
for (let sm = 0; sm < HOLE; sm++) {
  const dy = sm - HOLE / 2
  for (let x = PL; x <= PR; x++) {
    if (x === PL || x === PR || (x >= PERF[0] && x <= PERF[1])) continue
    const dx = x - (x < PERF[0] ? HOLES[0] : HOLES[1]), d = Math.sqrt(dx * dx + dy * dy), i = sm * COLS + x
    if (d < HOLE_R - .45) continue
    if (Math.abs(d - HOLE_R) < .55) { MARGIN_V[i] = .8; MARGIN_TN[i] = Tn.Mid }
    else if (((x + sm) & 1) === 0) { MARGIN_V[i] = 1; MARGIN_TN[i] = Tn.Faint }
  }
}

/** Lattice origin row for a feed: the lattice keeps to the paper's even rows. */
export const latOrigin = (feed: number) => mod(PY - feed, 2)

export function paint(f: Frame, hx: number, dst: PaintTarget = liveTarget) {
  const cArr = dst.cells, ctArr = dst.cellTone, ciArr = dst.cellToneIdx
  const lArr = dst.lat, ltArr = dst.latTone, liArr = dst.latToneIdx
  cArr.fill(0); ctArr.fill(Tn.None); ciArr.fill(-1); lArr.fill(0); ltArr.fill(Tn.None); liArr.fill(-1)
  const abs = f.k * FORM + f.st.feed, oy = latOrigin(f.st.feed)
  const shown = (s: number, x: number) => s >= f.cut || (s >= f.cutFrom && f.fade < 1 && (ihash(x, s, 464) >>> 8) / 16777216 > f.fade)
  const hidden = (x: number, y: number) => (y >= HEAD.top && y <= HEAD.bottom && Math.abs(x - hx) <= HEAD.half)
  const noFade = f.fade >= 1
  for (let y = PT; y < PLATEN.top; y++) {
    const s = abs + y - PY, k = Math.floor(s / FORM), row = s - k * FORM, rec = f.forms(k)
    const sm = mod(s, HOLE), mOff = sm * COLS, rowOff = y * COLS, sEven = (s & 1) === 0
    const allShown = s >= f.cut, noneShown = !allShown && (noFade || s < f.cutFrom)
    if (noneShown) continue
    const inHeadY = y >= HEAD.top && y <= HEAD.bottom, hxL = hx - HEAD.half, hxR = hx + HEAD.half
    const inkRow = rec ? row * COLS : -1, oldForm = k < f.k
    for (let x = PL; x <= PR; x++) {
      if (inHeadY && x >= hxL && x <= hxR) continue
      if (!allShown && !shown(s, x)) continue
      // the sheet: its edges, the margin strips with their holes and perforations
      if (x === PL || x === PR) { cArr[rowOff + x] = .8; ctArr[rowOff + x] = Tn.Mid; ciArr[rowOff + x] = TONE.mid; continue }
      if (x === PERF[0] || x === PERF[1]) { if (sEven) { cArr[rowOff + x] = .7; ctArr[rowOff + x] = Tn.Mid; ciArr[rowOff + x] = TONE.mid } continue }
      if (x < PERF[0] || x > PERF[1]) {
        const mv = MARGIN_V[mOff + x]
        if (mv) { const mt = MARGIN_TN[mOff + x]; cArr[rowOff + x] = mv; ctArr[rowOff + x] = mt; ciArr[rowOff + x] = TN_IDX[mt] }
        continue
      }
      if (row === 0) { if ((x & 1) === 0) { cArr[rowOff + x] = .85; ctArr[rowOff + x] = Tn.Mid; ciArr[rowOff + x] = TONE.mid } continue }
      const v = rec ? rec.ink1[inkRow + x] : 0
      if (v && (oldForm || printed(f.st, row, x))) {
        const tn = v === RED ? Tn.Active : Tn.Value
        cArr[rowOff + x] = 1; ctArr[rowOff + x] = tn; ciArr[rowOff + x] = TN_IDX[tn]
      }
    }
  }
  // the lattice: the stipple and the hero lines, where they are printed and not under the head
  for (let r = 0; r < NY2; r++) {
    const y = oy + 2 * r
    if (y < PT || y + 1 >= PLATEN.top) continue
    const s = abs + y - PY, k = Math.floor(s / FORM), row = s - k * FORM, rec = f.forms(k)
    if (!rec || row & 1) continue
    for (let c = X0 >> 1; c <= X1 >> 1; c++) {
      const i = (row >> 1) * L2 + c, v = row >> 1 < LR ? rec.ink2[i] : 0
      if (v <= .02 || !shown(s, 2 * c) || hidden(2 * c, y) || hidden(2 * c + 1, y) || hidden(2 * c, y + 1)) continue
      if (k === f.k && !(printed(f.st, row, 2 * c) && printed(f.st, row + 1, 2 * c + 1))) continue
      const tn = rec.red2[i] ? Tn.Active : Tn.Value, o = r * L2 + c
      lArr[o] = v; ltArr[o] = tn; liArr[o] = TN_IDX[tn]
    }
  }
  // a tear running along the perforation at the tear bar: its holes light up, left to right
  if (f.tearing > 0) {
    const s = abs + TB - PY
    if (mod(s, FORM) === 0) for (let x = PL; x <= PR; x++) if (mod(x, 2) === 1 && (x - PL) / (PR - PL) <= f.tearing) setAt(dst, x, TB, 1, Tn.Value)
  }
  mechanism(dst, f, hx, abs)
}

/** Big sites drawn over the cells, set by `paint`: rollers, belt pins and platen knobs (`pins`), the pin bank's lit and resting lamps. */
export const pins = liveTarget.pins, bankLit = liveTarget.bankLit, bankRest = liveTarget.bankRest
/** Spoke directions for the turning spools (eight steps round). */
const SPOKE: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]

/** The bail bar, tractors, platen, rail, ribbon cartridge, the carriage and its pins, the front panel's edge. */
function mechanism(dst: PaintTarget, f: Frame, hx: number, abs: number) {
  const set = (x: number, y: number, v: number, tn: Tn) => setAt(dst, x, y, v, tn)
  const { top, bottom, half } = HEAD, rec = f.forms(f.k)
  const under = (x: number, y: number) => y >= top && y <= bottom && Math.abs(x - hx) <= half
  dst.pins.length = 0; dst.bankLit.length = 0; dst.bankRest.length = 0
  // the bail bar over the tear bar, three rollers holding the paper down
  for (let x = 1; x < COLS - 1; x++) set(x, BAIL, .9, Tn.Mid)
  for (const x of ROLLERS) dst.pins.push([x, BAIL])
  // tractors beside the print line: a ribbed lid over each margin, the belt's pins in the paper's holes
  for (const [a, b] of TRACTORS) {
    const hx0: number = a < 60 ? HOLES[0] : HOLES[1]
    for (let y = BAIL + 1; y < PLATEN.top; y++) for (let x = a; x <= b; x++) {
      const edge = y === BAIL + 1 || x === a || x === b, slot = Math.abs(x - hx0) <= 3
      if (edge) { set(x, y, .9, Tn.Mid); continue }
      if (slot) { set(x, y, 0, Tn.None); if (Math.abs(x - hx0) === 3) set(x, y, .6, Tn.Idle); continue }
      set(x, y, mod(y, 3) === 0 ? .5 : 0, mod(y, 3) === 0 ? Tn.Faint : Tn.None)
    }
    for (let y = BAIL + 3; y < PLATEN.top - 1; y++) { const s = abs + y - PY; if (mod(s - HOLE / 2, HOLE) === 0 && !under(hx0, y)) dst.pins.push([hx0, y]) }
  }
  // the platen: a roller across the card, lit along its top like a cylinder, a knob at each end
  const shade: [number, Tn, number][] = [[.9, Tn.Mid, 1], [1, Tn.Value, 3], [.8, Tn.Mid, 1], [.7, Tn.Mid, 2], [1, Tn.Faint, 1], [.6, Tn.Faint, 2], [.9, Tn.Mid, 1]]
  shade.forEach(([v, tn, every], j) => { for (let x = 9; x < COLS - 9; x++) if (mod(x + j, every) === 0) set(x, PLATEN.top + j, v, tn) })
  dst.pins.push([4, (PLATEN.top + PLATEN.bottom) / 2], [COLS - 5, (PLATEN.top + PLATEN.bottom) / 2])
  // the rail the carriage slides on
  for (let x = 0; x < COLS; x++) { set(x, RAIL, 1, mod(x, 6) === 0 ? Tn.Value : Tn.Mid); if (mod(x, 2) === 0) set(x, RAIL + 1, .6, Tn.Faint) }
  // the ribbon cartridge: its case, the ribbon inside creeping on as the head moves, two spools turning with it
  const creep = mod(hx >> 1, 8)
  for (let x = 2; x < COLS - 2; x++) {
    set(x, CART.top, .9, Tn.Mid); set(x, CART.bottom, .9, Tn.Mid)
    for (let y = CART.top + 2; y <= CART.bottom - 2; y++) if (mod(x + y + creep, 4) === 0) set(x, y, .55, Tn.Faint)
  }
  for (let y = CART.top; y <= CART.bottom; y++) { set(2, y, .9, Tn.Mid); set(COLS - 3, y, .9, Tn.Mid) }
  const cy = (CART.top + CART.bottom) / 2
  for (const sx of SPOOLS) {
    for (let y = CART.top + 1; y < CART.bottom; y++) for (let x = sx - SPOOL_R - 1; x <= sx + SPOOL_R + 1; x++) {
      const d = Math.sqrt((x - sx) ** 2 + (y - cy) ** 2)
      if (d <= SPOOL_R + .5) set(x, y, Math.abs(d - SPOOL_R) < .6 ? .9 : 0, Math.abs(d - SPOOL_R) < .6 ? Tn.Mid : Tn.None)
    }
    // four spokes turning with the ribbon, a hub
    for (let q = 0; q < 8; q += 2) { const [dx, dy] = SPOKE[mod(creep + q, 8)]; for (let r = 2; r < SPOOL_R; r++) set(sx + dx * r, Math.round(cy + dy * r), .9, Tn.Mid) }
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) set(sx + x, Math.round(cy) + y, x || y ? .9 : 0, x || y ? Tn.Value : Tn.None)
  }
  // the carriage: fins each side of the nose, the ribbon through its body over the platen, the pin bank below the rail
  for (let x = hx - half; x <= hx + half; x++) for (let y = top; y <= bottom; y++) {
    const dx = Math.abs(x - hx), edge = y === top || y === bottom || dx === half
    if (edge) { set(x, y, 1, Tn.Mid); continue }
    if (y < PLATEN.top) {
      if (dx === 4 || (dx < 4 && (y === top + 1 || y === PLATEN.top - 1))) { set(x, y, 1, Tn.Mid); continue }
      const fin = dx >= 6 && dx <= half - 2 && mod(dx, 2) === 0 && y > top + 1 && y < PLATEN.top - 1
      set(x, y, fin ? 1 : 0, fin ? Tn.Mid : Tn.None); continue
    }
    if (y === PLATEN.top || y === RAIL - 1 || y === CART.top) { set(x, y, 1, Tn.Mid); continue }
    if (y < RAIL - 1) { set(x, y, mod(x + y + creep, 3) === 0 ? .7 : 0, mod(x + y + creep, 3) === 0 ? Tn.Idle : Tn.None); continue }
    if (y <= RAIL + 1) { set(x, y, dx >= half - 3 ? 1 : 0, dx >= half - 3 ? Tn.Value : Tn.None); continue }
    set(x, y, 0, Tn.None)
  }
  // the nine pins: the ones striking this column light up, at the nose and on the bank (one lamp per pin)
  for (let j = 0; j < 9; j++) {
    const row = f.st.feed + j, v = rec && j < BAND && f.st.firing ? rec.ink1[row * COLS + hx] || (rec.ink2[(row >> 1) * L2 + (hx >> 1)] > .02 ? INK : 0) : 0
    set(hx, PY + j, v ? 1 : .45, v ? Tn.Value : Tn.Faint)
    ;(v ? dst.bankLit : dst.bankRest).push([hx - 12 + j * 3, BANK + (j % 2) * 3])
  }
  for (let x = hx - half + 2; x <= hx + half - 2; x++) set(x, BANK + 6, .8, Tn.Mid)
  // the front panel's edge
  for (let x = 0; x < COLS; x++) set(x, BODY, .9, Tn.Mid)
}
