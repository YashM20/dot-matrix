/**
 * DESK · the printer's receipt (#464): one form of continuous paper, laid out in print bands.
 *
 * A form is `FORM` paper rows long, the perforation on its row 0. The 9-pin head prints a band of `BAND` rows per
 * pass, from row `FIRST`; a 5 × 7 glyph fits in one band, a hero line (one font pixel per 2 × 2 cells, its own lattice)
 * takes two. Ink is kept on two rasters in paper space: `ink1` on the card's cells (the small 5 × 7 lines, the
 * barcode), `ink2` on the 2-cell lattice (the stipple of the last card and the hero lines). The red is the TOTAL
 * line only (`RED` in `ink1`, `red2` on the lattice).
 *
 * The layout (paper rows): the stipple in bands 0 to 4 on the left with the date, time and the last card on its
 * right; time on site and boards seen; the barcode; TOTAL (dots drawn this visit); a closing line. A typed line
 * replaces the visit lines with one or two hero lines.
 */
import { GLYPH_ADVANCE, glyph } from '../../engine/fields/bitmapFont'
import { TILE } from '../types'

/** Paper rows in a form; the first print band's row; rows a pass prints. */
export const FORM = 88, FIRST = 8, BAND = 8, BANDS = (FORM - FIRST) / BAND | 0
/** The print area's columns (card cells), inside the tractor strips. */
export const X0 = 22, X1 = 121
/** Card columns; lattice columns and form rows on the 2-cell lattice. */
export const COLS = TILE.cols, L2 = COLS / 2, LR = FORM / 2
/** Ink values in `ink1`. */
export const INK = 1, RED = 2
/** The stipple: lattice sites a side, its top-left lattice site. */
export const STIP = 14, STIP_C = X0 / 2, STIP_R = FIRST / 2

/** What a receipt prints: the visit as the site saw it on this device. */
export interface Visit {
  /** `04 DEC 26`, `14:32`. */
  date: string; time: string
  /** Time on site, `12:05`. */
  onSite: string
  boards: number
  /** The last card seen: its name, its board and a STIP × STIP stipple (0 to 1). */
  card: { name: string; board: string; stipple: Float32Array }
  /** Dots drawn this visit. */
  total: number
  /** A typed line, '' for none. */
  typed: string
}

export interface Receipt {
  ink1: Uint8Array
  ink2: Float32Array
  red2: Uint8Array
  /** Per band, the columns with ink: [x0, x1], x0 > x1 for a band with none. */
  bands: [number, number][]
  /** The words printed, top to bottom (the card's text for search and screen readers). */
  text: string
}

const put1 = (r: Receipt, x: number, y: number, v: number) => { if (x >= 0 && x < COLS && y >= 0 && y < FORM) r.ink1[y * COLS + x] = v }
/** A 5 × 7 line on the card's cells, its top-left at (x, y). */
function line1(r: Receipt, s: string, x: number, y: number, v = INK) {
  ;[...s].forEach((ch, i) => glyph(ch).forEach((bits, gy) => bits.forEach((on, gx) => { if (on) put1(r, x + i * GLYPH_ADVANCE + gx, y + gy, v) })))
}
const width1 = (s: string) => Math.max(0, s.length * GLYPH_ADVANCE - 1)
/** A hero line on the 2-cell lattice, its top-left at lattice site (c, rr). */
function line2(r: Receipt, s: string, c: number, rr: number, red = false) {
  ;[...s].forEach((ch, i) => glyph(ch).forEach((bits, gy) => bits.forEach((on, gx) => {
    const x = c + i * GLYPH_ADVANCE + gx, y = rr + gy
    if (on && x >= 0 && x < L2 && y >= 0 && y < LR) { r.ink2[y * L2 + x] = 1; if (red) r.red2[y * L2 + x] = 1 }
  })))
}
/** Lattice sites across a hero line of `s`. */
const width2 = (s: string) => Math.max(0, s.length * GLYPH_ADVANCE - 1)

/** Per digit, bar, space, bar, space: thin (1) or wide (2). An original two-of-five style code. */
const CODE = ['1122', '2111', '1211', '2211', '1121', '2121', '1221', '1112', '2112', '1212']
/** Card columns of a thin and a wide bar, and of a thin and a wide space: wide enough apart to read at 390. */
const BAR = [1, 3], GAP = [2, 4]
/** The barcode's columns for `digits` (1 = bar), with a guard pair at each end. */
export function barcode(digits: string): number[] {
  const out: number[] = []
  const bar = (w: number) => { for (let j = 0; j < w; j++) out.push(1) }, gap = (w: number) => { for (let j = 0; j < w; j++) out.push(0) }
  bar(1); gap(2); bar(1); gap(3)
  for (const d of digits) [...(CODE[+d] ?? CODE[0])].forEach((k, i) => (i % 2 ? gap(GAP[+k - 1]) : bar(BAR[+k - 1])))
  bar(1); gap(2); bar(1)
  return out
}

/** Dots drawn, as at most five glyphs: 48213, 312K, 4.5M. */
export function short(n: number): string {
  const v = Math.max(0, Math.floor(n))
  if (v < 1e5) return String(v)
  if (v < 1e6) return `${Math.floor(v / 1e3)}K`
  if (v < 1e7) return `${(Math.floor(v / 1e5) / 10).toFixed(1)}M`
  return v < 1e9 ? `${Math.floor(v / 1e6)}M` : 'LOTS'
}
/** A typed line in hero lines of at most 8 glyphs (two at most), split at spaces where it can. */
export function heroLines(s: string): string[] {
  const out: string[] = []
  let rest = s.trim()
  while (rest && out.length < 2) {
    if (rest.length <= 8) { out.push(rest); break }
    const cut = rest.lastIndexOf(' ', 8)
    const at = cut > 0 ? cut : 8
    out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim()
  }
  return out
}
const fit = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n))

/**
 * Paper row where each block starts, each in its own print band with blank rows round it: the stipple (rows 8 to 35)
 * and four lines beside it, ON SITE, BOARDS SEEN, the barcode (6 rows), TOTAL (14 rows), the closing line. The last
 * row before the next form's perforation stays blank.
 */
export const ROW = { date: 8, time: 16, last: 24, name: 32, site: 40, seen: 48, code: 57, total: 64, close: 80 } as const
/** Barcode rows. */
export const CODE_H = 6
/** A typed receipt: one hero line takes ON SITE and BOARDS SEEN's place; with two, TOTAL moves down and the barcode and closing line go. */
const TYPED = { one: 40, two: 56, total: 72 } as const

export function receiptOf(v: Visit): Receipt {
  const r: Receipt = { ink1: new Uint8Array(COLS * FORM), ink2: new Float32Array(L2 * LR), red2: new Uint8Array(L2 * LR), bands: [], text: '' }
  const words: string[] = []
  const say1 = (s: string, x: number, y: number, v1 = INK) => { line1(r, s, x, y, v1); words.push(s) }
  // the stipple, and the lines beside it
  for (let j = 0; j < STIP; j++) for (let i = 0; i < STIP; i++) r.ink2[(STIP_R + j) * L2 + STIP_C + i] = v.card.stipple[j * STIP + i]
  const RX = X0 + STIP * 2 + 4
  say1(v.date, RX, ROW.date); say1(v.time, RX, ROW.time); say1('LAST CARD', RX, ROW.last)
  say1(fit(v.card.name, 11), RX, ROW.name)
  const hero = heroLines(v.typed)
  const total = short(v.total), totalRow = hero.length > 1 ? TYPED.total : ROW.total
  if (hero.length) {
    hero.forEach((h, i) => { line2(r, h, ((X0 + X1 + 1) / 2 - width2(h)) / 2 | 0, (i ? TYPED.two : TYPED.one) / 2); words.push(h) })
  } else {
    say1('ON SITE', X0, ROW.site); say1(v.onSite, X1 + 1 - width1(v.onSite), ROW.site)
    say1('BOARDS SEEN', X0, ROW.seen); say1(String(v.boards), X1 + 1 - width1(String(v.boards)), ROW.seen)
  }
  if (hero.length < 2) {
    const bars = barcode(`${v.boards % 100}${v.total}`.slice(0, 6).padStart(6, '0')), bx = ((X0 + X1 + 1) - bars.length) / 2 | 0
    bars.forEach((on, i) => { if (on) for (let y = 0; y < CODE_H; y++) put1(r, bx + i, ROW.code + y, INK) })
    say1('NOTHING WAS SENT', ((X0 + X1 + 1) - width1('NOTHING WAS SENT')) / 2 | 0, ROW.close)
  }
  // TOTAL: the label on the cells, bottom-aligned with the dots drawn on the lattice
  say1('TOTAL', X0, totalRow + 7, RED)
  line2(r, total, (X1 + 1) / 2 - width2(total), totalRow / 2, true)
  words.splice(words.length - 1, 0, total)
  r.text = words.join(' ')
  // each band's inked columns: where the head has to go
  for (let b = 0; b < BANDS; b++) {
    let a = COLS, z = -1
    for (let y = FIRST + b * BAND; y < FIRST + (b + 1) * BAND; y++) {
      for (let x = 0; x < COLS; x++) if (r.ink1[y * COLS + x]) { a = Math.min(a, x); z = Math.max(z, x) }
      if (y % 2 === 0) for (let c = 0; c < L2; c++) if (r.ink2[(y / 2) * L2 + c] > .02) { a = Math.min(a, 2 * c); z = Math.max(z, 2 * c + 1) }
    }
    r.bands.push([a, z])
  }
  return r
}
