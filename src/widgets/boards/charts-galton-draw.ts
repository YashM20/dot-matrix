/**
 * CHARTS · GALTON (#531): a scene to layers. Pegs are mid-grey sites on their coarse lattice, balls are bright, so the
 * triangle and the falling data never mix. The bins lead: stacked balls under the faint dotted curve of the bell they
 * should reach. The corners hold the readouts (balls landed, or the picked bin; the odds of a right turn and the tilt).
 * The one red: the ball the visitor dropped and the pegs it has touched, then its bin's count, once.
 */
import type { Layer, Tone } from '../../engine/types'
import { knockBoxes, knockSites } from '../../engine/layout'
import { along, type Label } from '../../engine/charts/marks'
import { labelLayer } from '../../engine/charts/paint'
import { TILE, layer, layoutFor } from '../types'
import { marching, rr } from '../dot-controls'
import { BALL, BINS, COLS, CX, D, FLOOR, PEG, PEGS, PITCH, RUN, THROAT, binX, expected, type Pt } from './charts-galton-model'
import type { Scene } from './charts-galton-run'

const T = layoutFor(TILE)
/** The readouts' hero type: 1.5 cells a pixel, 21 rows tall, so it fits the corners the triangle leaves. */
const HERO = { lattice: 1.5, smooth: true }
/** The tilt gauge: a track of dots across the right corner, the marker on it. */
export const GAUGE = { x0: 104, x1: 142, y: 48 }
/** Hit boxes (card cells): the board above the bins, and the bins. */
export const UPPER: [number, number, number, number] = [0, 8, 144, 72], LOWER: [number, number, number, number] = [0, 80, 144, 64]

export interface View extends Scene { p: number; tilt: number; pick: number; focus: { drop: boolean; tilt: boolean; bin: boolean }; clock: number }

const sites = (pts: Pt[], size: number, tone: Tone): Layer => ({ field: () => 1, sites: pts, size, tone })
/** The funnel: two walls of dots that hold the waiting balls over the throat. */
const WALL: Pt[] = [-1, 1].flatMap(s => along([[CX + s * 3.6, THROAT[1] + 1.6], [CX + s * 13, THROAT[1] - 6.4]], 2.6))
/** Where the waiting balls sit in the hopper, throat first. */
const HOPPER: Pt[] = [[0, 0], [-1.4, -2.5], [1.4, -2.5], [-2.8, -5], [0, -5], [2.8, -5]].map(([x, y]) => [THROAT[0] + x * PITCH / 1.4, THROAT[1] + y])
/** The floor: an even dotted rule under the bins, like the board's axes, so a lone ball in an outer bin reads as data. */
const FLOOR_TICKS: Pt[] = along([[binX(0) - D / 2, FLOOR + 3.4], [binX(BINS - 1) + D / 2, FLOOR + 3.4]], 2.5)
/** The bell's dotted curve at odds `p`: from bin 0's left edge to bin 12's right, only where it stands clear of the floor. */
function curve(p: number): Pt[] {
  const pts: Pt[] = []
  for (let x = binX(0) - D / 2; x <= binX(BINS - 1) + D / 2 + 1e-9; x += .5) {
    const k = (x - binX(0)) / D, n = expected(k, p)
    if (n >= 2) pts.push([x, FLOOR + BALL / 2 - (n / COLS) * PITCH])
  }
  return along(pts, 2.6)
}

/** The curve's sites above the stacks only: none inside a stack, or in the gap between two stacks below their tops. */
function underStacks(pts: Pt[], stacked: Pt[]): Pt[] {
  const top: number[] = Array(BINS).fill(Infinity), bin = (x: number) => Math.max(0, Math.min(BINS - 1, Math.round((x - binX(0)) / D)))
  for (const [x, y] of stacked) { const k = bin(x); if (y < top[k]) top[k] = y }
  const kept = pts.filter(([x, y]) => y < top[bin(x)] - BALL / 2 - 1.2)
  return knockSites(kept, stacked, BALL / 2 + .9)
}

export function drawGalton(v: View): Layer[] {
  const out: Layer[] = [], top = (k: number) => FLOOR - Math.ceil(Math.max(1, v.counts[k]) / COLS) * PITCH - 8
  // the count over a bin: the red ball's as it lands (once), else the picked bin's
  const tag = v.flash && v.flash.u < .7 ? { k: v.flash.bin, n: v.flash.n, tone: 'active' as Tone } : v.pick >= 0 ? { k: v.pick, n: v.counts[v.pick], tone: 'value' as Tone } : null
  const tagBox: [number, number, number, number][] = tag ? [[binX(tag.k) - 6, top(tag.k), binX(tag.k) + 6, top(tag.k) + 6]] : []
  const lit = new Set(v.red?.pegs.map(q => `${q[0]},${q[1]}`))
  out.push(sites(PEGS.filter(q => !lit.has(`${q[0]},${q[1]}`)), PEG, 'mid'), sites(WALL, 1.6, 'mid'))
  if (v.red) out.push(sites(v.red.pegs, PEG, 'active'))
  out.push(sites(HOPPER.slice(0, Math.min(HOPPER.length, v.waiting)), BALL, 'value'), sites(FLOOR_TICKS, 1, 'mid'))
  // the curve gives way where the stacks reach it, so it reads as the target over them
  out.push(sites(knockBoxes(underStacks(curve(v.p), v.stacked), tagBox, 2), 1.2, 'mid'))
  out.push(sites(v.stacked, BALL, 'value'), sites(v.flying, BALL, 'value'))
  if (v.red) out.push(sites([v.red.at], BALL, 'active'))
  if (tag) out.push(layer(T.text(String(tag.n), binX(tag.k), top(tag.k), { align: 'center' }), tag.tone))
  out.push(...readouts(v))
  if (v.focus.drop) out.push(marching(rr(CX - 18, 6, 36, 14, 4), v.clock, 0))
  if (v.focus.tilt) out.push(marching(rr(GAUGE.x0 - 3, GAUGE.y - 4, GAUGE.x1 - GAUGE.x0 + 6, 8, 4), v.clock, 0))
  if (v.focus.bin) out.push(marching(rr(3, 82, 138, 61, 4), v.clock, 0))
  return out
}

function readouts(v: View): Layer[] {
  const pct = Math.round(v.p * 100), k = v.pick
  const left: Label[] = k >= 0
    ? [{ text: String(v.counts[k]), col: 0, row: 10, tone: 'value', ...HERO }, { text: `BIN ${k + 1}`, col: 0, row: 35, tone: 'value' }, { text: `BELL ${Math.round(expected(k, v.p))}`, col: 0, row: 44, tone: 'mid' }]
    : [{ text: String(v.landed), col: 0, row: 10, tone: 'value', ...HERO }, { text: `OF ${RUN}`, col: 0, row: 35, tone: 'mid' }]
  const right: Label[] = [
    { text: String(pct), col: 143, row: 10, tone: 'value', align: 'right', ...HERO },
    { text: '% RIGHT', col: 143, row: 35, tone: 'mid', align: 'right' },
  ]
  // the gauge: the board's lean, the marker sliding the way the balls will drift
  const track: Pt[] = [], n = 13, mx = GAUGE.x0 + ((v.tilt + 1) / 2) * (GAUGE.x1 - GAUGE.x0)
  for (let i = 0; i < n; i++) track.push([GAUGE.x0 + (i * (GAUGE.x1 - GAUGE.x0)) / (n - 1), GAUGE.y])
  return [
    ...[...left, ...right].map(l => labelLayer(l, TILE)),
    sites(knockSites(track, [[mx, GAUGE.y]], 2.6), 1.2, 'mid'), sites([[mx, GAUGE.y]], BALL, 'value'),
  ]
}
