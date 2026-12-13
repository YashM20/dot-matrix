/**
 * DESK · the typewriter's machine (#673): the page, the carriage, the line feed and the bell, as times. A key goes in
 * with `key(m, k, at)`; where everything stands at board time t is read with `carriageAt`, `feedAt` and the strikes'
 * own times, so one machine draws every frame of what it was asked to do.
 *
 * A letter strikes at the type guide and the carriage steps one column left; Backspace steps it back one, erasing
 * nothing (a letter typed there strikes over the one before). Enter, or a letter in the last column, rings the bell
 * and returns the carriage with a line feed: the paper turns up a line. Keys queue like the real thing: one waits for
 * the mechanism (`free`) before it goes.
 *
 * The demo (`demoAt`) types a few lines of a letter, one per `LOOP`, a pure function of t.
 */
import { BACK, ENTER } from '../../data/keystrokes'

/** Columns a line holds; lines the page keeps. */
export const COLS = 11, KEEP = 8
/** Seconds: a typebar's swing; a carriage step; the return's glide (and a step more per column) and the feed; the bell's ring. */
export const STRIKE = .11, STEP = .07, RETURN = .18, PER_COL = .025, FEED = .24, RING = .6
/** Seconds the mechanism takes a key before the next can go: a letter or a Backspace; a return, after its glide. */
const BUSY = .08

/** A letter on the page: its column, glyph, ribbon half and the board time it strikes (-Infinity: long done). */
export interface Strike { col: number; ch: string; red: boolean; at: number }
/** A move of the carriage (columns, + to the left) or a line feed (d = 1), started at `at`, taking `dur`. */
export interface Move { d: number; at: number; dur: number }
export interface Machine {
  /** The page's lines, oldest first; the last is the line under the type guide. */
  lines: Strike[][]
  /** The column the carriage stands at once every key so far is done. */
  col: number
  /** Board time the mechanism takes the next key. */
  free: number
  moves: Move[]; feeds: Move[]; bells: number[]
  /** The last key was a return: a still shows the bell as just rung. */
  rang: boolean
}
export const blank = (): Machine => ({ lines: [[]], col: 0, free: -Infinity, moves: [], feeds: [], bells: [], rang: false })

const ease = (p: number) => { const q = Math.min(1, Math.max(0, p)); return q * q * (3 - 2 * q) }
/** What is still to come of a run of moves at t. */
const ahead = (ms: readonly Move[], t: number) => { let s = 0; for (const m of ms) s += m.d * (1 - ease((t - m.at) / m.dur)); return s }
/** The carriage's column at t (fractional while it moves). */
export const carriageAt = (m: Machine, t: number) => m.col - ahead(m.moves, t)
/** The line under the type guide at t, as an index into `lines` (fractional while the paper turns up). */
export const feedAt = (m: Machine, t: number) => m.lines.length - 1 - ahead(m.feeds, t)

/** The carriage back to column 0 and the paper up a line, the bell first. */
function carriageReturn(m: Machine, at: number) {
  m.bells.push(at)
  const glide = RETURN + PER_COL * m.col
  if (m.col) m.moves.push({ d: -m.col, at: at + .05, dur: glide })
  m.feeds.push({ d: 1, at: at + .05, dur: FEED })
  m.lines.push([]); m.col = 0; m.rang = true
  if (m.lines.length > KEEP) m.lines.splice(0, m.lines.length - KEEP)
  m.free = at + .05 + Math.max(glide, FEED)
}

/** Key `k` (a letter of the font, `BACK` or `ENTER`) typed at board time t; `red`: the ribbon's red half is up. */
export function key(m: Machine, k: string, t: number, red = false) {
  const at = Math.max(t, m.free)
  if (k === ENTER) { carriageReturn(m, at); return }
  m.rang = false
  if (k === BACK) {
    if (m.col > 0) { m.moves.push({ d: -1, at, dur: STEP }); m.col--; m.free = at + BUSY }
    return
  }
  m.lines[m.lines.length - 1].push({ col: m.col, ch: k, red, at })
  m.moves.push({ d: 1, at: at + .04, dur: STEP }); m.col++; m.free = at + BUSY
  // the last column: the bell and the return come on their own
  if (m.col >= COLS) carriageReturn(m, at + .16)
}

/** Drops moves, feeds and bells done by t (a live frame's housekeeping). */
export function settle(m: Machine, t: number) {
  const done = (x: Move) => x.at + x.dur < t
  m.moves = m.moves.filter(x => !done(x)); m.feeds = m.feeds.filter(x => !done(x)); m.bells = m.bells.filter(b => b + RING >= t)
}
/** The machine as it stands at t, every time in it long done: what a still keeps. */
export function settled(m: Machine, t: number): Machine {
  return {
    lines: m.lines.map(l => l.filter(s => s.at <= t).map(s => ({ ...s, at: -Infinity }))),
    col: m.col, free: -Infinity, moves: [], feeds: [], bells: [], rang: m.rang,
  }
}

// ── the demo ──────────────────────────────────────────────────────────────────
/** A short letter, a line per loop; the lines that fill all eleven columns return on their own. */
export const DEMO = ['DEAR DESK,', 'THE KEYS GO', 'CLACK CLACK', 'AND AT THE', 'END, A BELL', 'RINGS: DING', 'NEW LINE.', 'YOUR TURN.']
/** Seconds a line takes, typing and resting; the first key's time into it. */
export const LOOP = 3.8, LEAD = .5
/** Seconds the loop is shifted, so t = 0 (and the still) catches the second line nearly typed. */
export const SHIFT = LOOP + LEAD + 1.75
export const TYPE_STILL = 0
const mod = (a: number, n: number) => ((a % n) + n) % n
/** Seconds after the line starts that key i of `line` goes: an uneven hand, a beat longer before a word. */
const keyTimes = (line: string, n: number) => {
  let at = LEAD
  return [...line].map((ch, i) => { const t = at; at += .17 + .02 * ((i * 7 + n * 3) % 4) + (ch === ' ' ? .08 : 0); return t })
}

/** The demo at board time t: the letter so far, its current line typed up to t. A pure function of t. */
export function demoAt(t: number): Machine {
  const n = Math.floor((t + SHIFT) / LOOP), t0 = n * LOOP - SHIFT, line = DEMO[mod(n, DEMO.length)]
  const m = blank()
  m.lines = Array.from({ length: KEEP - 1 }, (_, j) => {
    const past = DEMO[mod(n - (KEEP - 1) + j, DEMO.length)]
    return [...past].map((ch, col): Strike => ({ col, ch, red: false, at: -Infinity }))
  }).concat([[]])
  const times = keyTimes(line, n)
  times.forEach((u, i) => { if (t0 + u <= t) key(m, line[i], t0 + u) })
  // a short line ends on Enter, a beat after its last key
  const end = t0 + times[times.length - 1] + .4
  if (line.length < COLS && end <= t) key(m, ENTER, end)
  return m
}
