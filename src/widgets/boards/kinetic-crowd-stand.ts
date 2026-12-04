/**
 * Kinetic board, 08 CROWD (#460), part 1: the stand and what it shows. Pure geometry and bitmaps, no time.
 *
 * The stand is seen from across the ground. Each seat is one fan: a squircle card held up over a small head. Rows
 * shrink toward the back (one perspective scale per row), so the stunt section, `COLS` seats wide in every row,
 * narrows upward between two aisles that converge. Past the aisles the next sections carry on with fans who hold no
 * card. Every row sits on its own even spacing, and the whole row moves as one: the raster a fan shows is its
 * seat's pixel (column, row), never a screen position, so the picture holds its shape through the perspective.
 *
 * The rasters are `COLS` × `ROWS` codes: the word, a countdown digit, the clock and a face. All of them are built
 * from the 5 × 7 font or hand-set on the seat grid.
 */
import { GH, GW, bitsOf } from '../../engine/kinetic/word'

/** Seats across the stunt section, in every row. A 7-letter word (41 font pixels) fits with a seat to spare each side. */
export const COLS = 44
/** Seat pitch (card cells) on the front row; the row step is `STEP` pitches; each row back is `1 + DEPTH` times as far. */
const FRONT = 3.05, STEP = 1.25, DEPTH = .022
/** Card centre of the front row, and the highest a back row may sit. */
const Y_FRONT = 105, Y_BACK = 26
/** Card cells across the card. */
const W = 144, MID = (W - 1) / 2

export interface Row { y: number; p: number; card: number; head: number; hand: number; depth: number }
/**
 * The rows, back (0) to front. `card`, `head` and `hand` are site sizes, quantized to quarter steps; `depth` is the
 * ground's value on that row, so far rows draw smaller and dimmer than near ones.
 */
export const ROWS_OF: Row[] = (() => {
  const out: Row[] = []
  const q = (v: number) => Math.round(v * 4) / 4
  for (let k = 0, y = Y_FRONT; ; k++) {
    const p = FRONT / (1 + DEPTH * k)
    if (y < Y_BACK) break
    out.push({ y, p, card: q(p * .9), head: q(p * .42), hand: q(p * .3), depth: 0 })
    y -= STEP * (p + FRONT / (1 + DEPTH * (k + 1))) / 2
  }
  out.reverse()
  // two depth bands: the back half a step dimmer
  out.forEach((r, j) => { r.depth = j < out.length / 2 ? .8 : 1 })
  return out
})()
export const ROWS = ROWS_OF.length

/**
 * A fan's own pose, fixed per seat: the head turned a little left or right, standing (head higher, both hands up on
 * the card's top corners), or just the hands up. Built from a small integer hash, so the stand never tiles.
 */
export interface Fan { turn: number; stand: boolean; arms: boolean }
const hash = (j: number, c: number) => ((Math.imul(j + 11, 73856093) ^ Math.imul(c + 7, 19349663)) >>> 0)
export function fanAt(j: number, c: number): Fan {
  const h = hash(j, c), a = h % 9, b = (h >>> 8) % 11
  return { turn: a === 0 ? -1 : a === 1 ? 1 : 0, stand: b === 0, arms: b === 1 || b === 2 }
}

/** A seat's card centre: section column `c` (0 … COLS − 1; outside that range, the next sections) in row `j`. */
export function seatX(j: number, c: number): number {
  const { p } = ROWS_OF[j], half = (COLS - 1) / 2
  // past an aisle (one seat wide) the next section starts
  const gap = c < 0 ? -AISLE : c >= COLS ? AISLE : 0
  return MID + (c - half + gap) * p
}
/** The aisle, in seats. */
export const AISLE = 1.4
/** The next sections' seats in row `j`: columns below 0 and from COLS up, while the card is on the card. */
export function sideCols(j: number): number[] {
  const out: number[] = []
  for (let c = -1; seatX(j, c) > 1; c--) out.push(c)
  for (let c = COLS; seatX(j, c) < W - 2; c++) out.push(c)
  return out
}
/** The aisle steps between the sections: x of each aisle's middle in row `j`. */
export const aisleX = (j: number): [number, number] => [(seatX(j, -1) + seatX(j, 0)) / 2, (seatX(j, COLS - 1) + seatX(j, COLS)) / 2]

// ── rasters ───────────────────────────────────────────────────────────────────
/** What a card shows: the ground (`BG`), ink (`INK`), the stunt's trim (`TRIM`) or a shade (`SHADE`). */
export const BG = 0, INK = 1, TRIM = 2, SHADE = 3
export type Raster = Uint8Array
const blank = (): Raster => new Uint8Array(COLS * ROWS)
const put = (r: Raster, c: number, j: number, v: number) => { if (c >= 0 && c < COLS && j >= 0 && j < ROWS) r[j * COLS + c] = v }
export const codeAt = (r: Raster, c: number, j: number) => r[j * COLS + c]

/** Lines of text set at scale `s`, centred on the section, `lead` blank rows between lines. Returns the rows it took. */
function setText(r: Raster, lines: string[], s: number, lead: number, top?: number): [number, number] {
  const h = lines.length * GH * s + (lines.length - 1) * lead, j0 = top ?? Math.floor((ROWS - h) / 2)
  lines.forEach((line, n) => {
    const w = (line.length * (GW + 1) - 1) * s, c0 = Math.floor((COLS - w) / 2), y0 = j0 + n * (GH * s + lead)
    for (let i = 0; i < line.length; i++) {
      const g = bitsOf(line[i])
      for (let y = 0; y < GH * s; y++) for (let x = 0; x < GW * s; x++) if (g[Math.floor(y / s)][Math.floor(x / s)]) put(r, c0 + i * (GW + 1) * s + x, y0 + y, INK)
    }
  })
  return [j0, j0 + h - 1]
}
/** Trim rows a seat row above and below a band: the stunt's stripes, broken where the late fan sits. */
function stripes(r: Raster, top: number, bottom: number) {
  for (const j of [top - 3, bottom + 3]) for (let c = 1; c < COLS - 1; c++) put(r, c, j, TRIM)
  for (const j of [top - 5, bottom + 5]) for (let c = 1; c < COLS - 1; c += 2) put(r, c, j, TRIM)
}
/** The word on one line, or two when it is wider than the section; as big as fits. */
export function wordLines(word: string): string[] {
  const w = (s: string) => s.length * (GW + 1) - 1
  if (w(word) <= COLS - 2) return [word]
  // split at the space nearest the middle, else in the middle
  const mid = word.length / 2
  let at = -1
  for (let i = 0; i < word.length; i++) if (word[i] === ' ' && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i
  return at > 0 ? [word.slice(0, at).trim(), word.slice(at + 1).trim()] : [word.slice(0, Math.ceil(mid)), word.slice(Math.ceil(mid))]
}
export function wordRaster(word: string): Raster {
  const r = blank(), lines = wordLines(word), widest = Math.max(...lines.map(l => l.length * (GW + 1) - 1))
  const s = Math.max(1, Math.min(3, Math.floor((COLS - 2) / widest), Math.floor((ROWS - 12) / (lines.length * GH + lines.length - 1))))
  const [a, b] = setText(r, lines, s, 2)
  stripes(r, a, b)
  return r
}
/** A countdown digit, three seats to a font pixel. */
export function digitRaster(d: number): Raster {
  const r = blank()
  setText(r, [String(d)], 3, 0)
  return r
}
/** The clock on one line and the day under it. */
export function clockRaster(hhmm: string, day: string): Raster {
  const r = blank(), [a, b] = setText(r, [hhmm, day], 1, 3)
  stripes(r, a, b)
  return r
}
/**
 * A smiling face: a white disc (round on screen, so a little shorter in seats than wide, since a row is `STEP`
 * pitches tall), dark eyes and a dark smile, a trim ring round it.
 */
export function faceRaster(): Raster {
  const r = blank(), cx = (COLS - 1) / 2, cy = (ROWS - 1) / 2, R = Math.min(ROWS / 2 - 1, COLS / 2) * .98
  for (let j = 0; j < ROWS; j++) for (let c = 0; c < COLS; c++) {
    const dx = c - cx, dy = (j - cy) * STEP, d = Math.sqrt(dx * dx + dy * dy)
    if (d > R + 1.2) continue
    if (d > R) { put(r, c, j, TRIM); continue }
    put(r, c, j, INK)
    // eyes: two upright ovals; the smile: a band of the lower circle
    const ex = Math.abs(dx) - R * .36, ey = dy + R * .3
    if ((ex * ex) / 4 + (ey * ey) / 9 <= 1) put(r, c, j, SHADE)
    const sm = Math.sqrt(dx * dx + (dy + R * .12) * (dy + R * .12))
    if (dy > R * .12 && sm > R * .48 && sm < R * .64) put(r, c, j, SHADE)
  }
  return r
}
