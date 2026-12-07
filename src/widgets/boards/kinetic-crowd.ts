/**
 * Kinetic board, 08 CROWD (#460): a card stunt. A stand of fans holds up cards, and together the cards show the
 * board's word. The stand and its pictures are ./kinetic-crowd-stand.ts; this file is the timing, the input and the
 * paint.
 *
 * The loop (20 s): the word, a countdown from 3, the clock and a face. A stadium wave runs across between pictures:
 * as the crest passes a column, its fans stand up and flip their cards (a dip in size and back) to the next picture.
 * Heads bob while a picture holds. One fan is always late: after every change they still hold up a red card for a
 * while (the board's one red on this card).
 *
 * Input: tap a third of the stand (or focus it and press Space) to send a wave from there; tap the late fan to put
 * them right until the next picture. On its own page the card takes a typed word, which also becomes the board's
 * word. Reduced motion holds the word with the late fan's red card; a wave the visitor starts runs the clock
 * (`playing`) until it has crossed.
 */
import type { Control } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { pick } from '../../engine/interaction/controls'
import { TAU, dsin } from '../../engine/noise/dmath'
import { loopT, parseWord, wordData, wordOf } from '../../engine/kinetic/word'
import { textOf } from '../../data/text'
import { pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { WORD, footer, keepWord, tile } from './kinetic-kit'
import { BG, COLS, INK, ROWS, ROWS_OF, SHADE, TRIM, aisleX, clockRaster, codeAt, digitRaster, faceRaster, fanAt, seatX, sideCols, wordRaster, type Raster } from './kinetic-crowd-stand'
import { groundLayers } from './kinetic-crowd-ground'
import { TIER_COUNT, tierLayers, tierX } from './kinetic-crowd-tier'

// ── the loop ──────────────────────────────────────────────────────────────────
export const PERIOD = 20
type Pic = { kind: 'word' } | { kind: 'count'; n: number } | { kind: 'clock' } | { kind: 'face' }
/** The pictures and when each starts; `wave`: a stadium wave brings it in (else a quick ripple from the middle). */
export const SCENES: { at: number; pic: Pic; wave: boolean; name: string }[] = [
  { at: 0, pic: { kind: 'word' }, wave: true, name: 'WORD' },
  { at: 7, pic: { kind: 'count', n: 3 }, wave: true, name: 'COUNT 3' },
  { at: 8.25, pic: { kind: 'count', n: 2 }, wave: false, name: 'COUNT 2' },
  { at: 9.5, pic: { kind: 'count', n: 1 }, wave: false, name: 'COUNT 1' },
  { at: 10.75, pic: { kind: 'clock' }, wave: true, name: 'CLOCK' },
  { at: 15.25, pic: { kind: 'face' }, wave: true, name: 'FACE' },
]
/** The rest pose: the word in, the wave gone, the late fan still red. Reduced motion holds it. */
export const REST = 3.25
/** Seats a second the crest crosses; the crest's half width (seats); how long a flip takes once the crest is on a seat. */
const SPEED = 34, HALF = 3.2, RIPPLE = 70
/** The late fan: their seat, and how long after their column flips they catch up on their own. */
export const LATE = { j: ROWS - 4, c: 30, by: 2.75 }
export const sceneAt = (lt: number) => { let i = 0; while (i + 1 < SCENES.length && lt >= SCENES[i + 1].at) i++; return i }
/** When column `c` flips to scene `i`'s picture, seconds after the scene starts. */
const delay = (i: number, c: number) => (SCENES[i].wave ? (c + HALF) / SPEED : Math.abs(c - (COLS - 1) / 2) / RIPPLE)

// ── input ─────────────────────────────────────────────────────────────────────
const third = COLS / 3
const SECTIONS = ['left', 'middle', 'right']
const late = (): [number, number] => [seatX(LATE.j, LATE.c), ROWS_OF[LATE.j].y]
export const CONTROLS: Control[] = [
  ...SECTIONS.map((s, i): Control => ({ key: `sec${i}`, kind: 'button', box: [i * 48, 24, 48, 86], label: `Start a wave from the ${s}` })),
  { key: 'late', kind: 'button', box: [Math.round(late()[0]) - 5, Math.round(late()[1]) - 5, 10, 10], label: 'Wake the late fan' },
]
/** Visitor state: waves under way, a press on a still waiting for the clock, the late fan put right, the word. */
const S = {
  lastT: -Infinity, lastDown: -Infinity, held: {} as Record<string, boolean>,
  waves: [] as { at: number; from: number }[], wait: [] as number[], fixed: null as null | { t: number; still: boolean },
  word: '', prev: '', wordAt: -Infinity, raised: 0,
}
export function resetCrowd() {
  Object.assign(S, { lastT: -Infinity, lastDown: -Infinity, held: {}, waves: [], wait: [], fixed: null, word: '', prev: '', wordAt: -Infinity, raised: 0 })
}
/** How long a visitor's wave lasts: from its section to the far end of the stand. */
const LIFE = (COLS + 2 * HALF) / SPEED + .4
/** Which near-tier fans have their arms up this frame (bit `n` for fan `n`). */
export const tierRaised = () => S.raised
export const crowdPlaying = () => S.wait.length > 0 || S.waves.some(w => S.lastT - w.at < LIFE)

/** The presses this frame (control keys). In a still the clock stands, so there a press is a button's value going up. */
function presses(ctx: WidgetContext, still: boolean): string[] {
  const out: string[] = [], ps = ctx.pointers ?? []
  let newest = S.lastDown
  for (const p of ps) if (p.tDown > S.lastDown && p.tDown > 0) {
    if (!still) { const k = pick(CONTROLS, p.x, p.y); if (k) out.push(k) }
    newest = Math.max(newest, p.tDown)
  }
  S.lastDown = newest
  const recent = !still && ps.some(p => p.down || ctx.t - p.tDown < .35)
  for (const c of CONTROLS) {
    const on = (ctx.data[c.key] ?? 0) >= .5, mine = ctx.focus === c.key || ctx.pressed === c.key
    if (on && !S.held[c.key] && mine && !recent && !out.includes(c.key)) out.push(c.key)
    S.held[c.key] = on
  }
  return out
}
function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t
  if (!still) {
    if (t === 0 && S.lastT > .5) return
    if (t < S.lastT - .5) resetCrowd()
    for (const from of S.wait) S.waves.push({ at: t, from })
    S.wait = []
    S.waves = S.waves.filter(w => t - w.at < LIFE)
    S.lastT = t
  }
  for (const k of presses(ctx, still)) {
    if (k === 'late') S.fixed = { t, still }
    else { const from = (+k.slice(3) + .5) * third; if (still) S.wait.push(from); else S.waves.push({ at: t, from }) }
  }
}

// ── a frame ───────────────────────────────────────────────────────────────────
const rasters = new Map<string, Raster>()
const cached = (key: string, make: () => Raster) => { let r = rasters.get(key); if (!r) { if (rasters.size > 24) rasters.clear(); rasters.set(key, (r = make())) } return r }
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
function rasterOf(pic: Pic, word: string): Raster {
  if (pic.kind === 'word') return cached(`w${word}`, () => wordRaster(word))
  if (pic.kind === 'count') return cached(`n${pic.n}`, () => digitRaster(pic.n))
  if (pic.kind === 'face') return cached('face', faceRaster)
  const d = new Date(), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, day = `${DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}`
  return cached(`c${hm}${day}`, () => clockRaster(hm, day))
}
/** A flip u in [0, 1): the card's size dips to a sliver at the middle and comes back. */
const dip = (u: number) => (u <= 0 || u >= 1 ? 1 : .25 + .75 * Math.abs(1 - 2 * u))
/** A per-seat phase for the bob, from a small integer hash. */
const phase = (j: number, c: number) => (((j * 73856093) ^ (c * 19349663)) >>> 0) % 628 / 100
/** Card tones by index, and each raster code's index. */
const CARD_TONES: Tone[] = ['faint', 'mid', 'value', 'active']
const TONE: Record<number, number> = { [BG]: 0, [INK]: 2, [TRIM]: 1, [SHADE]: 0 }, RED = 3
type Pt = [number, number]
/** Seat x by row (section seats, then the next sections'), each seat's bob phase, and the aisle steps: fixed, built once. */
const SEAT_XS = ROWS_OF.map((_, j) => Array.from({ length: COLS }, (_, c) => seatX(j, c)))
const SIDE_XS = ROWS_OF.map((_, j) => sideCols(j).map(c => seatX(j, c)))
const PHASES = ROWS_OF.map((_, j) => Array.from({ length: COLS + SIDE_XS[j].length }, (_, c) => phase(j, c)))
/** Each near-tier fan's span of section columns (its 12 cells either side of its middle, on the front row, so a fan cheers a little before and after the crest). */
const TIER_SPANS = Array.from({ length: TIER_COUNT }, (_, n) => [-12, 12].map(d => Math.max(0, Math.min(COLS - 1, Math.round((tierX(n) + d - seatX(ROWS - 1, 0)) / ROWS_OF[ROWS - 1].p)))))
const FANS = ROWS_OF.map((_, j) => [...Array.from({ length: COLS }, (_, c) => fanAt(j, c)), ...sideCols(j).map(c => fanAt(j, c))])
const STAIRS: Layer[] = [...new Set(ROWS_OF.map(r => r.head))].map(size => ({
  field: () => .5, size, tone: 'faint',
  sites: ROWS_OF.flatMap((row, j) => (row.head === size ? aisleX(j).map((x): Pt => [x, row.y + row.p * .7]) : [])),
}))
/** A card's site size: its row's, and a quarter step bigger for a white card, so the strokes of the picture nearly join. */
const cardSize = (j: number, tone: number) => ROWS_OF[j].card + (tone === 2 ? .25 : 0)
/** Positions in eighths of a cell, so a frame one loop later lands on the same dots. */
const eighth = (v: number) => Math.round(v * 8) / 8
/**
 * Heads sit on quarter cells: a whole number of hundredths, so the sampler's site merge never meets a rounding tie
 * (an odd eighth is one, and takes its slow path).
 */
const quarter = (v: number) => Math.round(v * 4) / 4
/** A head's bob: eight beats a loop, each fan on its own phase. */
const bob = (p: number, t: number, ph: number) => eighth(.1 * p * dsin(t * TAU * 8 / PERIOD + ph))
/** How tall a site of size `s` draws at value `v` (card cells), from the tile style's dot sizes. */
const drawn = (s: number, v: number) => s * (tileStyle.sizeMin + (tileStyle.sizeMax - tileStyle.sizeMin) * v)
/**
 * Each fan's head, the parts that never move, built once: its x (turned a little for some), how far over its card's
 * top edge it sits (higher for a standing fan), and its row's head group.
 */
const HEAD_X = ROWS_OF.map((row, j) => FANS[j].map((f, n) => quarter((n < COLS ? SEAT_XS[j][n] : SIDE_XS[j][n - COLS]) + f.turn * row.p * .14)))
const HEAD_UP = ROWS_OF.map((row, j) => FANS[j].map(f => drawn(row.head, row.depth) * .3 + (f.stand ? row.p * .22 : 0)))
const HEAD_KEY = ROWS_OF.map(row => Math.round(row.head * 4) * 6 + Math.round(row.depth * 5))

/** The word to show; a typed one goes to the board and the link from live frames only (#570). */
function word(ctx: WidgetContext, live: boolean): string {
  const typed = parseWord(textOf(ctx.data.cheer))
  if (typed) { if (live) keepWord({ ...ctx.data, ...wordData(typed) }); return typed }
  return wordOf(ctx.data)
}

export function crowdLayers(ctx: WidgetContext): Layer[] {
  const rm = !!ctx.reducedMotion, still = rm && !ctx.playing, live = !pureDraw(ctx)
  // a pure draw (#565) reads the visitor's waves and word as they stand and keeps nothing
  if (live) input(ctx, still)
  const w = word(ctx, live), t = ctx.t
  // a changed word flips in on its own wave (the first frame just takes the word)
  let prev = S.prev, wordAt = S.wordAt
  if (w !== S.word) { prev = S.word || w; wordAt = still || !S.word ? -Infinity : t; if (live) Object.assign(S, { prev, wordAt, word: w }) }
  // decoration (the loop, the bob) holds under reduced motion; the visitor's waves run on the host's clock
  const lt = rm ? REST : loopT(t + REST, PERIOD), bobT = rm ? 0 : t
  const i = sceneAt(lt), since = lt - SCENES[i].at, prevI = (i + SCENES.length - 1) % SCENES.length
  const now = rasterOf(SCENES[i].pic, w), before = rasterOf(SCENES[prevI].pic, w)
  const fresh = rasterOf({ kind: 'word' }, prev)
  const fixed = S.fixed && (S.fixed.still ? rm : !rm && sceneKey(S.fixed.t) === sceneKey(t)) ? S.fixed : null
  // sites by site size (quarter steps, so a handful of groups, back rows first), card tone and value level
  const cards: Pt[][] = [], heads: Pt[][] = []
  const card = (j: number, tone: number, v: number, x: number, y: number) => {
    const k = (Math.round(cardSize(j, tone) * 4) * CARD_TONES.length + tone) * 6 + Math.round(v * 5)
    ;(cards[k] ??= []).push([x, y])
  }
  let red = false
  const lifts = new Float32Array(COLS)
  const wordScene = SCENES[i].pic.kind === 'word' && t - wordAt < LIFE, wave = SCENES[i].wave && !rm
  for (let j = 0; j < ROWS; j++) {
    // each fan's head sits over their card's top edge, higher when they stand or the wave lifts them
    const row = ROWS_OF[j], xs = SEAT_XS[j], ph = PHASES[j], hs = (heads[HEAD_KEY[j]] ??= []), hx = HEAD_X[j], hu = HEAD_UP[j]
    for (let c = 0; c < COLS; c++) {
      // the picture: which side of this scene's flip the column is on, and the dip
      const u = rm ? 1 : (since - delay(i, c)) * (SCENES[i].wave ? SPEED / (2 * HALF) : 4)
      let code = codeAt(u >= .5 ? now : before, c, j), v = rm ? 1 : dip(u), lift = wave ? Math.max(0, 1 - Math.abs(since * SPEED - HALF - c) / HALF) : 0
      // a new word on the word scene flips in on its own wave
      if (wordScene) {
        const k = ((t - wordAt) * SPEED - HALF - c) / (2 * HALF) + .5
        if (k < .5) code = codeAt(fresh, c, j)
        v = Math.min(v, dip(k)); lift = Math.max(lift, 1 - Math.abs((t - wordAt) * SPEED - HALF - c) / HALF)
      }
      for (const wv of S.waves) {
        const d = Math.abs(Math.abs(c - wv.from) - (t - wv.at) * SPEED) / HALF
        if (d < 1) { lift = Math.max(lift, 1 - d); v = Math.min(v, dip(.5 + d / 2)) }
      }
      let tone = TONE[code]
      if (j === LATE.j && c === LATE.c) {
        const fix = fixed ? (rm ? 1 : (t - fixed.t) * 3) : -1
        if (fixed && fix < 1) v = Math.min(v, dip(fix))
        if (!fixed && (rm || since < delay(i, c) + LATE.by)) { tone = RED; v = 1; red = true }
      }
      // the ground's cards fade with depth; the picture's cards stay full, so it reads on every row
      if (tone === 0) v = Math.min(v, row.depth)
      lifts[c] = lift
      const y = row.y - eighth(lift * row.p * .7)
      card(j, tone, v, xs[c], y)
      hs.push([hx[c], quarter(y - drawn(cardSize(j, tone), v) / 2 - hu[c] - lift * row.p * .2 + (lift ? 0 : bob(row.p, bobT, ph[c])))])
    }
    // the next sections hold no card: a fan there is a head over a pair of shoulders
    const side = SIDE_XS[j], y = row.y + eighth(row.p * .15), top = y - drawn(row.card, row.depth) / 2
    for (let n = 0; n < side.length; n++) {
      card(j, 0, row.depth, side[n], y)
      hs.push([hx[COLS + n], quarter(top - hu[COLS + n] + bob(row.p, bobT, ph[COLS + n]))])
    }
  }
  // a near-tier fan's arms go up while the wave is over any column in front of them
  let raised = 0
  TIER_SPANS.forEach(([a, b], n) => { for (let c = a; c <= b; c++) if (lifts[c] > .1) { raised |= 1 << n; break } })
  if (live) S.raised = raised
  const out: Layer[] = [...groundLayers(), ...tierLayers(raised)]
  // heads first, so a card held up covers the chin under it
  heads.forEach((sites, k) => { if (sites) out.push({ field: flat((k % 6) / 5), sites, size: Math.floor(k / 6) / 4, tone: 'mid' }) })
  cards.forEach((sites, k) => {
    if (!sites) return
    const size = Math.floor(k / (CARD_TONES.length * 6)) / 4, tone = CARD_TONES[Math.floor(k / 6) % CARD_TONES.length]
    out.push({ field: flat((k % 6) / 5), sites, size, tone })
  })
  out.push(...STAIRS)
  const left = SCENES[i].pic.kind === 'word' ? w : SCENES[i].name
  return [...out, ...footer(lt / PERIOD, left.length > 14 ? `${left.slice(0, 13)}.` : left, red ? '1 LATE' : 'ALL IN')]
}
const sceneKey = (t: number) => Math.floor((t + REST) / PERIOD) * SCENES.length + sceneAt(loopT(t + REST, PERIOD))
const flats = new Map<number, Field>()
const flat = (v: number): Field => { let f = flats.get(v); if (!f) flats.set(v, (f = () => v)); return f }

export const ktCrowd: WidgetPreset = {
  id: 'kt-crowd', name: 'Card Stunt', label: 'CROWD', numbered: true, ...tile, defaults: WORD,
  // the cards are rounded squares (n ≈ 4.7); a big site eases toward a circle, so they keep their corners at every size
  style: { ...tileStyle, cornerRoundness: .3 },
  controls: CONTROLS, playing: crowdPlaying,
  typing: { key: 'cheer', label: 'Your word', placeholder: 'Type a word', max: 12 },
  layers: crowdLayers,
}
