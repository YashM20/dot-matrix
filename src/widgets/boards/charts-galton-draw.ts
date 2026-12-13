/**
 * CHARTS · GALTON (#531): a scene to layers. Pegs are grey pins on their coarse lattice, balls are bigger and bright,
 * so the triangle and the falling data never mix. The hopper holds the next balls in a funnel over the top peg. The
 * bins lead: stacked balls between dim dividers on a floor, under the faint dotted curve of the bell they should reach. The corners hold the readouts (balls landed, or the picked bin; the odds of a right turn and the tilt).
 * The one red: the ball the visitor dropped and the pegs it has touched, then its bin's count, once.
 */
import type { Layer, Tone } from '../../engine/types'
import { knockBoxes, knockSites } from '../../engine/layout'
import { along, type Label } from '../../engine/charts/marks'
import { labelLayer } from '../../engine/charts/paint'
import { TILE, layer, layoutFor } from '../types'
import { clear, marching, rr } from '../dot-controls'
import { BALL, BINS, COLS, CX, D, DY, FLOOR, PEG, PEGS, PITCH, ROWS, RUN, THROAT, Y0, binX, expected, type Pt } from './charts-galton-model'
import type { Scene } from './charts-galton-run'

const T = layoutFor(TILE)
/** The readouts' hero type: 1.5 cells a pixel, 21 rows tall, so it fits the corners the triangle leaves. */
const HERO = { lattice: 1.5, smooth: true }
/** The tilt gauge: a track of dots across the right corner, the marker on it, and its focus box (clear of the pegs'
 *  slope and of "% RIGHT" above). */
export const GAUGE = { x0: 114, x1: 138, y: 50 }
export const GAUGE_RING: [number, number, number, number] = [GAUGE.x0 - 4, GAUGE.y - 6, GAUGE.x1 - GAUGE.x0 + 8, 12]
/** Hit boxes (card cells): the board above the bins, and the bins. */
export const UPPER: [number, number, number, number] = [0, 8, 144, 72], LOWER: [number, number, number, number] = [0, 80, 144, 64]

export interface View extends Scene { p: number; tilt: number; pick: number; focus: { drop: boolean; tilt: boolean; bin: boolean }; clock: number }

const inBox = ([x0, y0, x1, y1]: [number, number, number, number], x: number, y: number, pad: number) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad
const sites = (pts: Pt[], size: number, tone: Tone): Layer => ({ field: () => 1, sites: pts, size, tone })
/** The hopper: the waiting balls packed in rows of 1 to 5 over the throat (throat first, so it empties from the top). */
const ROW_H = PITCH * .87
/** Balls the hopper always holds. */
const RESERVE = 10, HOPPER_ROWS = 5
export const HOPPER: Pt[] = Array.from({ length: HOPPER_ROWS }, (_, r) => r).flatMap(r => Array.from({ length: r + 1 }, (_, i): Pt => [THROAT[0] + (i - r / 2) * PITCH, THROAT[1] - r * ROW_H]))
/** The funnel's walls: two lines of dots along the pile's sides, a ball's width out, open at the throat. */
const SIDE = Math.sqrt(PITCH * PITCH / 4 + ROW_H * ROW_H), OUT = 2.6
export const WALL: Pt[] = [-1, 1].flatMap(s => {
  const nx = (s * ROW_H) / SIDE, ny = PITCH / 2 / SIDE, at = (k: number): Pt => [THROAT[0] + nx * OUT + (s * k * PITCH) / 2, THROAT[1] + ny * OUT - k * ROW_H]
  return along([at(-.5), at(HOPPER_ROWS)], 2.2)
})
/** The floor (a dotted line on whole cells under every bin) and the dividers between bins (dim, on the card grid). */
const EDGES = Array.from({ length: BINS + 1 }, (_, e) => binX(0) - D / 2 + e * D)
const FLOOR_Y = FLOOR + 3
const FLOOR_DOTS: Pt[] = Array.from({ length: (EDGES[BINS] - EDGES[0]) / 2 + 1 }, (_, i): Pt => [EDGES[0] + 2 * i, FLOOR_Y])
/** Where the bell's curve stands over bin position `k` at odds `p`: just over the top of a stack of the expected count. */
const ABOVE = BALL / 2 + 1.3
function curveY(k: number, p: number): number {
  const n = expected(k, p)
  return FLOOR + BALL / 2 - (n / COLS) * PITCH - ABOVE * Math.min(1, n / COLS)
}
/** The bell's dotted curve at odds `p`, from bin 0's left edge to bin 12's right, down to the floor at the tails. */
function curve(p: number): Pt[] {
  const pts: Pt[] = []
  for (let x = binX(0) - D / 2; x <= binX(BINS - 1) + D / 2 + 1e-9; x += .5) {
    const k = (x - binX(0)) / D
    if (expected(k, p) >= .3) pts.push([x, curveY(k, p)])
  }
  return along(pts, 2.6)
}
/** The dividers at odds `p`: each edge's dots stand from the floor up to the curve over it (two at least under the
 *  curve, none past its tails), so they follow the bell rather than hatch the empty corners. */
const dividers = (p: number): Pt[] => EDGES.flatMap((x, e) => {
  const top = curveY(e - .5, p), pts: Pt[] = [], least = expected(e - .5, p) >= .3 ? 2 : 0
  for (let j = 0; j < 19 && (j < least || FLOOR_Y - 3 - 3 * j >= top); j++) pts.push([x, FLOOR_Y - 3 - 3 * j])
  return pts
})

/** The curve's sites above the stacks only: none inside a stack, or in the gap between two stacks below their tops. */
function underStacks(pts: Pt[], stacked: Pt[]): Pt[] {
  const top: number[] = Array(BINS).fill(Infinity), bin = (x: number) => Math.max(0, Math.min(BINS - 1, Math.round((x - binX(0)) / D)))
  for (const [x, y] of stacked) { const k = bin(x); if (y < top[k]) top[k] = y }
  const kept = pts.filter(([x, y]) => y < top[bin(x)] - BALL / 2 - 1.2)
  return knockSites(kept, stacked, BALL / 2 + .9)
}

/**
 * The count over a bin (the red ball's as it lands, once, else the picked bin's), in the kit's text on whole cells.
 * It stands a few rows over its pile, but never higher than TAG_TOP, a row of air under the bottom pegs. A pile tall
 * enough to reach it sits under the count, and the balls behind the count give way (#697).
 */
export interface Tag { k: number; n: number; tone: Tone; row: number; box: [number, number, number, number] }
/** The highest row a count's top may take: the bottom pegs hide card cells down to row 78, then one row of air. */
export const TAG_TOP = Math.floor(Y0 + (ROWS - 1) * DY + PEG / 2 + .25) + 2
export function tagOf(v: View): Tag | null {
  const t = v.flash && v.flash.u < .7 ? { k: v.flash.bin, n: v.flash.n, tone: 'active' as Tone } : v.pick >= 0 ? { k: v.pick, n: v.counts[v.pick], tone: 'value' as Tone } : null
  if (!t) return null
  const [w, h] = T.size(String(t.n)), row = Math.max(TAG_TOP, Math.ceil(FLOOR - Math.ceil(Math.max(1, v.counts[t.k]) / COLS) * PITCH - 8))
  const x0 = Math.round(binX(t.k) - w / 2)
  return { ...t, row, box: [x0, row, x0 + w - 1, row + h - 1] }
}
export const tagLayer = (tag: Tag): Layer => layer(T.text(String(tag.n), binX(tag.k), tag.row, { align: 'center' }), tag.tone)
/** `pts` without the sites of size `size` that would hide a cell of the count, or touch it from above or below. */
const clearOfTag = (pts: Pt[], size: number, tag: Tag | null): Pt[] => {
  if (!tag) return pts
  const [x0, y0, x1, y1] = tag.box
  return knockBoxes(pts, [[x0, y0 - 1, x1, y1 + 1]], size / 2 + .3)
}

export function drawGalton(v: View): Layer[] {
  const out: Layer[] = [], tag = tagOf(v)
  const lit = new Set(v.red?.pegs.map(q => `${q[0]},${q[1]}`))
  out.push(sites(PEGS.filter(q => !lit.has(`${q[0]},${q[1]}`)), PEG, 'idle'), sites(WALL, 2, 'idle'))
  if (v.red) out.push(sites(v.red.pegs, PEG, 'active'))
  // the hopper drains with the run but keeps a reserve, so there is always a next ball to drop and the funnel reads
  out.push(sites(HOPPER.slice(0, Math.min(HOPPER.length, v.waiting + RESERVE)), BALL, 'value'))
  // the curve gives way where the stacks reach it, so it reads as the target over them; the dividers give way to the curve
  const bell = knockBoxes(underStacks(curve(v.p), v.stacked), tag ? [tag.box] : [], 2)
  out.push(sites(FLOOR_DOTS, 1.2, 'mid'), sites(clearOfTag(knockSites(dividers(v.p), bell, 1.8), 1.2, tag), 1.2, 'faint'), sites(bell, 1.5, 'mid'))
  // balls pass behind the count, and a pile that reaches it stands under it
  out.push(sites(clearOfTag(v.stacked, BALL, tag), BALL, 'value'), sites(clearOfTag(v.flying, BALL, tag), BALL, 'value'))
  if (v.red) out.push(sites(clearOfTag([v.red.at], BALL, tag), BALL, 'active'))
  if (tag) out.push(tagLayer(tag))
  out.push(...readouts(v))
  if (v.focus.drop) out.push(marching(rr(CX - 14, 2, 28, 19, 4), v.clock, 0))
  if (v.focus.tilt) out.push(marching(rr(...GAUGE_RING, 4), v.clock, 0))
  // the bins' focus ring runs along row 82, so it gives way round a count that stands at the top of a tall pile
  if (v.focus.bin) out.push(marching(tag ? clear(rr(3, 82, 138, 61, 4), ([x, y]) => !inBox(tag.box, x, y, 2)) : rr(3, 82, 138, 61, 4), v.clock, 0))
  return out
}

export function readouts(v: View): Layer[] {
  const pct = Math.round(v.p * 100), k = v.pick
  const left: Label[] = k >= 0
    ? [{ text: String(v.counts[k]), col: 0, row: 10, tone: 'value', ...HERO }, { text: `BIN ${k + 1}`, col: 0, row: 35, tone: 'value' }, { text: `BELL ${Math.round(expected(k, v.p))}`, col: 0, row: 44, tone: 'mid' }]
    : [{ text: String(v.landed), col: 0, row: 10, tone: 'value', ...HERO }, { text: `OF ${RUN}`, col: 0, row: 35, tone: 'mid' }]
  const right: Label[] = [
    { text: String(pct), col: 143, row: 10, tone: 'value', align: 'right', ...HERO },
    { text: '% RIGHT', col: 143, row: 35, tone: 'mid', align: 'right' },
  ]
  // the gauge: the board's lean, the marker sliding the way the balls will drift
  const track: Pt[] = [], n = 9, mx = GAUGE.x0 + ((v.tilt + 1) / 2) * (GAUGE.x1 - GAUGE.x0)
  for (let i = 0; i < n; i++) track.push([GAUGE.x0 + (i * (GAUGE.x1 - GAUGE.x0)) / (n - 1), GAUGE.y])
  return [
    ...[...left, ...right].map(l => labelLayer(l, TILE)),
    sites(knockSites(track, [[mx, GAUGE.y]], 2.6), 1.2, 'mid'), sites([[mx, GAUGE.y]], BALL, 'value'),
  ]
}
