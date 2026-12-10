/**
 * DESK · the typewriter's machine (#673), no drawing: what a key press does to the page and where the moving parts
 * are at board time t. The card (`./desk-typewriter.ts`) keeps one of these and draws `viewAt`.
 *
 * A stroke is a letter, a backspace or a return. Strokes queue like a real machine's: one waits for the one before it
 * to finish (`GAP`), so only the newest stroke is ever in motion. A letter's typebar rises, hits the paper `HIT` after
 * the press (the letter is on the page from then on), and falls; the carriage then steps one letter to the left.
 * Backspace steps it back one letter and erases nothing, so the next letter strikes over the old one. A return (Enter,
 * or the line full at `LINE` letters) rings the bell once, glides the carriage back to the margin and feeds the paper
 * up a line.
 *
 * Without input the card types the demo, a pure function of t (`demoAt`). Everything here is plain data and pure
 * functions of it; strokes at -Infinity are long done (a still: letters in place, no glide).
 */
import { ease } from './desk-kit'

/** Letters a line holds (the whole line stays on the card at every carriage position); lines the page keeps. */
export const LINE = 12, KEEP = 6
/** Seconds: the typebar's hit after a press and its whole swing; the carriage's step; the return's glide and line feed; the bell. */
export const HIT = .05, STRIKE = .13, ADV = .08, RET = .36, FEED = .22, BELL = .5
/** Seconds a stroke waits after the one before it, by that one's kind. */
const GAP = { ch: .1, bs: .1, ret: .42 } as const
/** Strokes that may wait in the queue; a press past it is dropped, as a jammed machine would. */
const QUEUE = 24

export type Kind = keyof typeof GAP
export interface Stroke { kind: Kind; ch: string; red: boolean; at: number }
/** A letter on the page: its column on its line, struck in the ribbon's red or black half. */
export interface Glyph { ch: string; col: number; red: boolean }
/** The page: its lines (the last is the one under the type guide), the carriage's column, letters typed in all. */
export interface Page { lines: Glyph[][]; col: number; typed: number }
/** `base`: the page with every settled stroke in; `strokes`: the rest, in order; `tail`: the column once they are all in. */
export interface Machine { base: Page; strokes: Stroke[]; tail: number }

export const blank = (): Page => ({ lines: [[]], col: 0, typed: 0 })
export const machine = (base = blank()): Machine => ({ base, strokes: [], tail: base.col })
const copy = (p: Page): Page => ({ lines: p.lines.map(l => l.slice()), col: p.col, typed: p.typed })

/** The stroke's effect on `p` (in place). */
function apply(p: Page, s: Stroke) {
  if (s.kind === 'ch') { p.lines[p.lines.length - 1].push({ ch: s.ch, col: p.col, red: s.red }); p.col = Math.min(LINE, p.col + 1); p.typed++ }
  else if (s.kind === 'bs') p.col = Math.max(0, p.col - 1)
  else { p.lines.push([]); p.col = 0; if (p.lines.length > KEEP) p.lines.splice(0, p.lines.length - KEEP) }
}

/**
 * Press on `m` at board time t (-Infinity: at once): a letter `ch`, a backspace or a return. A letter that fills the line
 * brings a return after it. Backspace at the margin does nothing. False when the press was dropped.
 */
export function press(m: Machine, kind: Kind, t: number, ch = '', red = false): boolean {
  if (m.strokes.filter(s => s.at > t).length >= QUEUE) return false
  if (kind === 'bs' && m.tail === 0) return false
  const push = (k: Kind, c = '') => {
    const prev = m.strokes[m.strokes.length - 1]
    m.strokes.push({ kind: k, ch: c, red, at: prev ? Math.max(t, prev.at + GAP[prev.kind]) : t })
  }
  push(kind, ch)
  m.tail = kind === 'ch' ? m.tail + 1 : kind === 'bs' ? m.tail - 1 : 0
  if (m.tail >= LINE) { push('ret'); m.tail = 0 }
  return true
}

/** Moves strokes long done into `base` (a live frame only; what `viewAt` draws stays the same). */
export function settle(m: Machine, t: number) {
  let n = 0
  while (n < m.strokes.length && m.strokes[n].at + 1 < t) apply(m.base, m.strokes[n++])
  if (n) m.strokes.splice(0, n)
}

/** What the card draws at t. */
export interface View {
  page: Page
  /** The carriage in letter columns, gliding (the column under the type guide). */
  carriage: number
  /** How far the newest line feed has gone, 0 to 1 (1: done). */
  feed: number
  /** Seconds since the bell rang (Infinity: long ago). */
  bell: number
  /** The typebar in flight: the letter and how far up it is, 0 to 1 (1: on the paper). */
  bar: { ch: string; k: number } | null
}
const hitOf = (s: Stroke) => s.at + (s.kind === 'ch' ? HIT : 0)

export function viewAt(m: Machine, t: number): View {
  const page = copy(m.base)
  let carriage = page.col, feed = 1, bell = Infinity, bar: View['bar'] = null
  for (const s of m.strokes) {
    if (s.kind === 'ch' && s.ch !== ' ' && t >= s.at && t < s.at + STRIKE) {
      const u = t - s.at
      bar = { ch: s.ch, k: u < HIT ? ease(u / HIT) : 1 - ease((u - HIT) / (STRIKE - HIT)) }
    }
    if (hitOf(s) > t) break
    const from = page.col
    apply(page, s)
    const u = t - hitOf(s)
    if (s.kind === 'ret') {
      carriage = from + (page.col - from) * ease(u / RET)
      feed = ease(u / FEED); bell = u
    } else { carriage = from + (page.col - from) * ease((u - .01) / ADV); feed = 1 }
  }
  return { page, carriage, feed, bell, bar }
}

// ── the demo ─────────────────────────────────────────────────────────────────
/** The demo's lines, a pangram typed one line every `WORD` seconds. */
export const DEMO = ['THE QUICK', 'BROWN FOX', 'JUMPS OVER', 'THE LAZY DOG']
export const WORD = 4.5, DEMO_LOOP = DEMO.length * WORD
const LEAD = .4
/** A typist's pace: a little uneven, the same every loop. */
const paceAt = (i: number) => LEAD + i * .16 + ((i * 7) % 3) * .025
/** The still: the third line typed, before its return. */
export const TYPE_STILL = 2 * WORD + paceAt(DEMO[2].length - 1) + .3

const mod = (a: number, n: number) => ((a % n) + n) % n
/** The demo at board time t: earlier lines on the page, this loop's line typing. A pure function of t. */
export function demoAt(t: number): Machine {
  const n = Math.floor(t / WORD), base = blank()
  base.lines = Array.from({ length: KEEP - 1 }, (_, j) => {
    const s = DEMO[mod(n - (KEEP - 1) + j, DEMO.length)]
    return [...s].map((ch, col): Glyph => ({ ch, col, red: false }))
  })
  base.lines.push([])
  // letters typed in all loops before this one, so the spools turn on without a jump
  base.typed = Math.floor(n / DEMO.length) * DEMO.join('').length + DEMO.slice(0, mod(n, DEMO.length)).join('').length
  const m = machine(base), line = DEMO[mod(n, DEMO.length)], t0 = n * WORD
  ;[...line].forEach((ch, i) => press(m, 'ch', t0 + paceAt(i), ch))
  if (m.tail) press(m, 'ret', t0 + paceAt(line.length) + .3)
  return m
}
