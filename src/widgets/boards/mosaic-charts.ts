/**
 * MOSAIC · the chart cards: 03 CODEX USAGE (tokens per bucket, the consumed share in red), 04 FITNESS RINGS (three
 * activity rings over a trend line) and 05 HENRY SLEEP (a hypnogram in stage bands).
 */
import { TAU, TILE, baked, layer, tileStyle, type WidgetPreset } from '../types'
import { N, T, along, cap, cells, dotPath, frame, menuGlyph, num, type Pt } from './mosaic-kit'

// ── 03 Codex usage ──────────────────────────────────────────────────────────────────────────────
// 16 buckets over the day: total tokens (grey) with the consumed share in red on top of it.
const TOTAL = [.2, .14, .28, .14, .33, .44, .5, .22, .26, .54, .17, .33, .76, .43, .21, .43]
const USED = [0, 0, 0, 0, .09, .28, .28, .22, .19, .27, .17, .17, .25, .43, .21, .43]
const CHART = { x0: 72, gap: 3.8, base: 119, height: 76, size: 1.4, pitch: 1.5 }
export const codexUsage: WidgetPreset = {
  id: 'codex-usage', name: 'Codex Usage', label: 'CODEX USAGE', numbered: true, group: 'chart', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => {
    // each bar is two dot columns wide, like the reference's chunky bars
    const bars = (v: number[]) => [0, CHART.pitch].map(dx => T.dotBars(v, CHART.x0 + dx, CHART.base, { gap: CHART.gap, pitch: CHART.pitch, height: CHART.height, size: CHART.size }))
    return [
      num(codexUsage), ...menuGlyph,
      layer(cap('HENRY / CODEX', 0, 27), 'active'),
      layer(T.big('2,842', 0, 42, { lattice: 2.3 })),
      layer(cap('TOKENS REMAINING', 0, 67), 'idle'),
      layer(T.big('1,158', 0, 89, { lattice: 1.4 })),
      layer(cap('CONSUMED TODAY', 0, 106), 'idle'),
      layer(T.hrule(0, 129, 64), 'faint'),
      // the chart's caption, lifted off the card's bottom edge
      layer(cap('DAILY USAGE', 0, 133), 'idle'),
      // chart: axis on the right with its scale, hour ticks below
      ...bars(TOTAL).map(b => layer(b, 'mid')), ...bars(USED).map(b => layer(b, 'active')),
      layer(T.vrule(134, 41, 80), 'faint'),
      layer(cap('6K', 143.5, 40, 'right'), 'idle'), layer(cap('3K', 143.5, 78, 'right'), 'idle'), layer(cap('0', 143.5, 116, 'right'), 'idle'),
      ...([['00', 0], ['06', 3.75], ['12', 7.5], ['18', 11.25], ['24', 15]] as const).map(([s, i]) => layer(cap(s, CHART.x0 + CHART.pitch / 2 + i * CHART.gap, 126, 'center'), 'idle')),
    ]
  },
}

// ── 04 fitness rings ────────────────────────────────────────────────────────────────────────────
const FLAME = ['....#....', '....##...', '...#.#...', '..#...#..', '.#....#.#', '.#.....##', '#...#...#', '#..#.#..#', '#..#..#.#', '.#..##.#.', '..#####..']
const SHOE = ['..##.......', '..#.#......', '..#..##....', '.#.....###.', '.#........#', '#.........#', '###########']
const DUMBBELL = ['..##...##..', '.#.#...#.#.', '#..#...#..#', '#..#####..#', '#..#...#..#', '.#.#...#.#.', '..##...##..']
const TREND: Pt[] = [[0, 120], [8, 117.5], [15, 115], [23, 110], [30, 113], [36, 113.5], [43, 117], [49, 118], [57, 113], [63, 112], [68, 109], [74, 114], [80, 116], [86, 116], [92, 110], [98, 105.5], [104, 103], [112, 105], [118, 105], [126, 107], [131, 108], [137, 107]]
const RING_C: Pt = [33.5, 61]
/** The dim red wash fading out below the trend line. */
const TREND_WASH = baked(TILE, cells((x, y) => { const d = y - along(TREND, x); return d > 1.5 ? .32 * (1 - d / 16) : 0 }, [0, 100, N, 127]))
export const fitnessRings: WidgetPreset = {
  id: 'fitness-rings', name: 'Fitness Rings', label: 'FITNESS RINGS', numbered: true, group: 'polar', chrome: 'dots', grid: TILE, style: tileStyle,
  defaults: { move: 0.5, exercise: 0.58, stand: 0.5 },
  layers: ({ data }) => {
    const ring = (r: number, spacing: number, size: number, fill: number, tone: 'active' | 'value') => [
      layer(T.dotRing(...RING_C, r, { spacing, size: 1.5 }), 'faint'),
      layer(T.dotRing(...RING_C, r, { spacing, size, sweep: TAU * fill }), tone),
    ]
    return [
      num(fitnessRings), ...menuGlyph,
      ...ring(33, 3.6, 2.85, data.move, 'active'), ...ring(23.5, 3.6, 2.85, data.exercise, 'active'), ...ring(13.5, 2.2, 1.7, data.stand, 'value'),
      layer(T.sprite(FLAME, 73, 26), 'active'), layer(T.big('1,234', 86, 27, { lattice: 1.15 })), layer(cap('CAL', 125, 31), 'idle'),
      layer(T.sprite(SHOE, 72, 51), 'idle'), layer(T.big('8,935', 86, 50, { lattice: 1.15 })), layer(cap('MOVE', 125, 54), 'idle'),
      layer(T.sprite(DUMBBELL, 72, 74), 'idle'), layer(T.big('62', 86, 73, { lattice: 1.15 })), layer(cap('TRAIN', 104, 77), 'idle'),
      // the trend line with a dim red wash fading out below it
      layer(TREND_WASH, 'active'),
      layer(dotPath(TREND, 1.7, 1.35), 'active'),
      layer(T.hrule(0, 129, 144, 2), 'faint'),
      ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => layer(T.text(d, 2 + i * 22.2, 136, { align: 'center' }), i === 6 ? 'active' : 'idle')),
    ]
  },
}

// ── 05 Henry sleep ──────────────────────────────────────────────────────────────────────────────
// Hypnogram blocks [x0, x1) per stage band, read off the reference.
const REM: Pt[] = [[5, 15], [39, 52], [73, 78], [121, 126]]
const CORE: Pt[] = [[0, 5], [16, 44], [53, 58], [63, 72], [78, 86], [88, 94], [95, 101], [106, 122], [127, 135], [136, 144]]
const DEEP: Pt[] = [[15, 25], [58, 63], [83, 88], [101, 106]]
/** One stage band: each block a fill of big dots on a 2-cell lattice, one lattice for the whole band so blocks line up. */
const band = (spans: Pt[], row: number, h: number) => T.fillOn(2, (x, y) => y >= row && y < row + h - .5 && spans.some(([a, b]) => x >= a && x < b), [0, row, 143, row + h - 1])
/** A legend key: one dot. */
const key = (col: number) => T.dots([[col + 1.5, 47.5]], 4.2)
const STATS = [['DEEP', '1:46'], ['CORE', '4:35'], ['REM', '1:32'], ['AWAKE', '0:14']]
export const henrySleep: WidgetPreset = {
  id: 'henry-sleep', name: 'Henry Sleep', label: 'HENRY SLEEP', numbered: true, group: 'chart', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => [
    num(henrySleep), ...menuGlyph,
    layer(T.big('8:07', 0, 22, { lattice: 2 })), layer(cap('HR', 48, 31), 'idle'),
    layer(key(0), 'active'), layer(cap('DEEP', 7, 45.5), 'idle'),
    layer(key(40), 'value'), layer(cap('CORE', 47, 45.5), 'idle'),
    layer(key(78), 'mid'), layer(cap('REM', 85, 45.5), 'idle'),
    layer(T.hrule(113, 48, 6), 'value'), layer(cap('AWAKE', 143.5, 45.5, 'right'), 'idle'),
    layer(band(REM, 65, 11), 'mid'), layer(band(CORE, 77, 12), 'value'), layer(band(DEEP, 89, 11), 'active'),
    layer(cap('23:41', 0, 104), 'idle'), layer(cap('07:48', 143.5, 104, 'right'), 'idle'),
    layer(frame(0, 115, 144, 29, 4), 'faint'),
    ...STATS.flatMap(([k, v], i) => [
      layer(cap(k, 5 + Math.round(i * 35.5), 121), i === 0 ? 'active' : 'idle'),
      layer(T.big(v, 5 + Math.round(i * 35.5), 130.5, { lattice: 1.15 }), i === 0 ? 'active' : 'value'),
      ...(i ? [layer(T.vrule(Math.round(i * 35.5), 120, 20), 'faint')] : []),
    ]),
  ],
}
