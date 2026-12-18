/**
 * LEVELS · the screens around the levels: the HIVE title, game over and the high-score table. The title and game over
 * stand on a ray-plane floor grid fogged into the horizon (the engine's scene3d, `src/engine/scene`).
 */
import { HENRY_LEVEL } from '../creditSources'
import { HALL_FLOOR, castHall, fog, hallCells, seam, type Hall, type HallCells } from '../../engine/scene'
import type { Field } from '../../engine/types'
import { TILE, layer, tileStyle, type WidgetPreset } from '../types'
import { scene, score, title } from './levels-kit'
import { N, T, cells, frac, sprite } from './levels-shared'

const FLOOR = HALL_FLOOR
const cast = castHall

// ── title / game over floors: a ray-plane floor grid, fogged into the horizon ───────────────────
/** Each floor hall's hits and fog per card cell (`hallCells`): the hall stands still, so a frame only scrolls the seams. */
const floorCells = new Map<Hall, HallCells>()
const gridFloor = (h: Hall, scroll: number, peak: number, mask?: (x: number, y: number) => boolean): Field => {
  let A = floorCells.get(h)
  if (!A) floorCells.set(h, (A = hallCells(h, TILE.cols, TILE.rows, 1.1)))
  const C = A
  const field = cells((px, py) => {
    if (mask?.(px, py)) return 0
    const at = C.at(px, py), hit = at < 0 ? cast(h, px, py) : C.hit[at]
    if (!hit || hit.s !== FLOOR) return 0
    const on = seam(hit.x + 50, .7, .03, hit.fp) || seam(hit.z + scroll, .8, .03, hit.fz)
    return on ? peak * (at < 0 ? fog(hit.z, h.far, 1.1) : C.fog[at]) : 0
  })
  // a floor-only hall hits nothing above its vanishing row: the sampler skips those rows (one row of slack)
  if (h.ceil === undefined && h.wall === undefined) field.bounds = [0, Math.max(0, Math.floor(h.vy) - 1), N, N]
  return field
}

// ── title: HIVE over a scrolling floor and a striped hive moon; the red cursor says press start ─
const TITLE_FLOOR: Hall = { vx: 72, vy: 98, f: 40, floor: 1, far: 16 }
const hiveMoon = cells((x, y) => {
  const d = Math.hypot(x - 72, y - 98), top = 98 - 24
  if (d > 24 || y >= 98) return 0
  const band = (y - top) / 24, gap = frac(band * 6) < band * .55
  return gap ? 0 : .5 - .25 * band
})
// zero outside the half disc (cols 48 to 96, rows 74 to 97): the sampler visits only that box, with a cell of slack
hiveMoon.bounds = [47, 73, 97, 98]
export const CURSOR = ['#...', '##..', '###.', '####', '###.', '##..', '#...']
export const lvTitle: WidgetPreset = {
  id: 'lv-title', name: 'Hive', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const on = t % 1.2 < .8
    return [
      layer(gridFloor(TITLE_FLOOR, t * 1.2, .7), 'value'), layer(hiveMoon, 'value'),
      layer(T.big('HIVE', 72, 22, { lattice: 2.5, smooth: true, align: 'center' })),
      ...(on ? [layer(T.big('PUSH START', 76, 62, { lattice: 1, align: 'center' }))] : []),
      layer(sprite(CURSOR, 1, 38, 62), 'active'),
      title('1UP'), score('HI 12800'),
    ]
  },
}

// ── game over: the floor drifts away, the red countdown is the only thing still live ───────────
const OVER_FLOOR: Hall = { vx: 72, vy: 92, f: 46, floor: 1, far: 14 }
const OVER_MOAT = (x: number, y: number) => (x > 22 && x < 122 && y > 99 && y < 129) || (x > 32 && x < 112 && y > 130)
export const lvOver: WidgetPreset = {
  id: 'lv-over', name: 'Game Over', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const n = 9 - (Math.floor(t) % 10)
    return [
      layer(gridFloor(OVER_FLOOR, -t * .35, .6, OVER_MOAT), 'value'),
      layer(T.big('GAME', 72, 20, { lattice: 2, smooth: true, align: 'center' })),
      layer(T.big('OVER', 72, 54, { lattice: 2, smooth: true, align: 'center' })),
      layer(T.big('CONTINUE?', 28, 108, { lattice: 1 }), 'idle'),
      layer(T.big(String(n), 116, 103, { lattice: 1.3, smooth: true, align: 'right' }), 'active'),
      layer(T.text('SCORE 08420', 72, 134, { align: 'center' }), 'mid'),
      title('LEVEL 07'),
    ]
  },
}

// ── high scores: the table recedes into fog; your entry is red, initials typing in ──────────────
export const TABLE: [string, string, string][] = [['2ND', 'ZAP', '10450'], ['3RD', 'KAI', '08420'], ['4TH', 'HEX', '06100'], ['5TH', 'BIT', '04730'], ['6TH', 'ION', '02200']]
/** The fade bottoms out at `mid`: text in `faint` can't be read in either theme (DESIGN.md › Don't). */
export const ROW_TONE = ['value', 'active', 'idle', 'mid', 'mid'] as const
export const lvScores: WidgetPreset = {
  id: 'lv-scores', name: 'High Scores', group: 'text', chrome: 'dots', label: '', bleed: true, animated: true, grid: TILE, style: tileStyle,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const tau = t % 6, typed = tau < 4 ? 3 : Math.floor((tau - 4) / .5), cursorOn = typed < 3 && tau % .5 < .3
    const RL = 1.3, row = (i: number) => 70 + i * 14
    return [
      title('HIGH SCORES'),
      // the leader heads the table: its row in the table's own size and columns, brightest, over its score
      layer(T.big('1ST', 14, 17, { lattice: RL }), 'value'),
      layer(T.big('ACE', 58, 17, { lattice: RL }), 'value'),
      layer(T.big('12800', 72, 30, { lattice: 2, smooth: true, face: 'condensed', align: 'center' })),
      layer(T.hrule(14, 62, 116, 2), 'faint'),
      ...TABLE.flatMap(([rank, name, pts], i) => {
        const shown = i === 1 ? name.slice(0, typed) : name
        return [
          layer(T.big(rank, 14, row(i), { lattice: RL }), ROW_TONE[i]),
          layer(T.big(shown, 58, row(i), { lattice: RL }), ROW_TONE[i]),
          layer(T.big(pts, 130, row(i), { lattice: RL, align: 'right' }), ROW_TONE[i]),
        ]
      }),
      ...(cursorOn ? [layer(T.dotLine(58 + typed * 6 * RL, row(1) + 11, 58 + typed * 6 * RL + 5 * RL - 1, row(1) + 11, { spacing: 1.3, size: 1 }), 'active')] : []),
    ]
  },
}
