/**
 * MOSAIC · the app cards: 06 MINI GAME (invaders over a starfield), 07 AI ASSISTANT (a greeting over suggestion pills
 * and a send button) and 09 DEERFLOW AGENT (a running agent with a sweeping halo and its machine stats).
 */
import { hash01 } from '../../engine/math'
import type { Field } from '../../engine/types'
import { TILE, layer, tileStyle, type WidgetPreset } from '../types'
import { HEART, INVADER } from '../sprites'
import { CAP, T, cap, capW, cells, frame, menuGlyph, num, waveGlyph, type Pt } from './mosaic-kit'

// ── 06 mini game ────────────────────────────────────────────────────────────────────────────────
const HEART_OUTLINE = ['.##..##.', '#..##..#', '#......#', '.#....#.', '..#..#..', '...##...']
const SHIP_W = [
  '........##........', '........##........', '.......####.......', '.......#..#.......', '.......####.......', '.......#..#.......', '.......####.......', '.......#..#.......',
  '.....########.....', '.....#.#..#.#.....', '.....########.....', '.....##....##.....', '.....###..###.....', '.....##....##.....',
  '###.##########.###', '#.#.#.#.##.#.#.#.#', '##################', '#.#.#.#.##.#.#.#.#', '###.##########.###', '###..###..###..###', '###.....##.....###',
]
const SHIP_R = [
  '', '', '', '', '', '', '....#........#....', '....#........#....', '', '', '.#..............#.', '.#..............#.', '.#......##......#.', '........##........',
  '', '', '........##........', '........##........', '', '', '', '.....#......#.....',
]
// seeds 24/25 picked after the hash01 switch: evenly spread, no star pairs clumping beside the invaders
const STARS: Pt[] = Array.from({ length: 34 }, (_, i) => [Math.round(hash01(i, 24) * 143), 14 + Math.round(hash01(i, 25) * 129)] as Pt)
  .filter(([x, y]) => !(x > 52 && x < 84 && y > 108) && !(x > 90 && y < 40) && !(x < 30 && y < 28))
/** Invader sprite origins (before the sway); no background star may sit in or touching one. */
const INVADERS: Pt[] = [[20, 43], [43, 55], [104, 64], [76, 47]]
const clearOfInvaders = ([x, y]: Pt) => !INVADERS.some(([ix, iy]) => x > ix - 4 && x < ix + 18 && y > iy - 3 && y < iy + 12)
const SPARKS: Pt[] = [[82, 41], [76, 47], [91, 47], [75, 57], [92, 57], [79, 62], [88, 62], [83.5, 65]]
export const miniGame: WidgetPreset = {
  id: 'mini-game', name: 'Mini Game', label: 'MINI GAME', numbered: true, group: 'scatter', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  credit: { by: ['Tomohiro Nishikado', 'Taito'], title: 'Space Invaders (1978)', source: 'https://en.wikipedia.org/wiki/Space_Invaders', note: 'the invader sprite' },
  layers: ({ t }) => {
    const sway = Math.round(Math.sin(t * 1.2) * 2), shot = (t * 18) % 22
    const invader = (x: number, y: number) => { const L = T.lattice(1.25, x + sway, y); return L.at(L.sprite(INVADER, 0, 0)) }
    const ship = T.lattice(1.3, 57, 115)
    return [
      num(miniGame), ...menuGlyph,
      // split by index first, so dropping a star never changes another star's size or tone
      layer(T.dots(STARS.filter((_, i) => i % 3).filter(clearOfInvaders), 1), 'mid'), layer(T.dots(STARS.filter((_, i) => !(i % 3)).filter(clearOfInvaders), 1.3), 'idle'),
      ...([[HEART, 0, 'active'], [HEART, 10.5, 'active'], [HEART_OUTLINE, 21, 'idle']] as const).map(([art, x, tone]) => { const L = T.lattice(1.15, x, 18); return layer(L.at(L.sprite([...art], 0, 0)), tone) }),
      layer(T.text('SCORE', 94, 20), 'idle'), layer(T.big('01260', 94, 30, { lattice: 1.25 })),
      ...INVADERS.map(([x, y], i) => layer(invader(x, y), i === 3 ? 'active' : 'value')), layer(T.dots(SPARKS.map(([x, y]) => [x + sway, y] as Pt), 1.1), 'active'),
      layer(T.dotLine(68, 81 - shot, 68, 89 - shot, { spacing: 1.2, size: 1.6 }), 'active'),
      layer(T.dotLine(68, 103 - shot, 68, 110 - shot, { spacing: 1.2, size: 1.6 }), 'active'),
      layer(ship.at(ship.sprite(SHIP_W, 0, 0))), layer(ship.at(ship.sprite(SHIP_R, 0, 0)), 'active'),
    ]
  },
}

// ── 07 AI assistant ─────────────────────────────────────────────────────────────────────────────
const pillIcon = (kind: number, cy: number): Field[] => {
  const ring = T.ring(7, cy, 3.6)
  if (kind === 1) return [T.box(3, cy - 4, 9, 9), T.dot(7, cy), T.dot(8, cy - 1)]
  if (kind === 2) return [ring, T.vrule(7, cy - 1, 3)]
  if (kind === 3) return [ring, T.dot(7, cy - 1), T.dot(6, cy), T.dot(8, cy), T.dot(7, cy + 1)]
  return [ring, T.dot(7, cy)]
}
/**
 * The row chevron: the sheet's thin open stroke as a sprite of caption dots, on the dots a caption `>` lit at (col, row)
 * (columns 1 to 4 of its 5 × 7 cell). Drawn outside the text so the card's name skips it (#413).
 */
const CHEVRON: Pt[] = [[1, 0], [2, 1], [3, 2], [4, 3], [3, 4], [2, 5], [1, 6]]
const chevron = (col: number, row: number) => T.dots(CHEVRON.map(([i, j]): Pt => [col + (i + .5) * CAP - .5, row + (j + .5) * CAP - .5]), CAP)
const SEND: Pt = [133, 133], SEND_BOX = [124, 124, 142, 142] as const
const SUGGESTIONS = ['SUMMARIZE MY DAY', 'CHECK MY CALENDAR', 'ANALYZE MY WORKOUT', 'DRAFT PROJECT UPDATE']
export const aiAssistant: WidgetPreset = {
  id: 'ai-assistant', name: 'AI Assistant', label: 'AI ASSISTANT', numbered: true, group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle,
  layers: () => [
    num(aiAssistant), ...menuGlyph,
    layer(T.big('HELLO,', 2, 20, { lattice: 1.2 })), layer(T.big('HENRY', 2 + 42 * 1.2, 20, { lattice: 1.2 }), 'active'),
    layer(cap('HOW CAN I HELP TODAY?', 2, 33), 'idle'),
    ...SUGGESTIONS.flatMap((s, i) => {
      const y = 47 + i * 18.5, cy = Math.round(y + 8)
      return [
        // a cell in at the top and bottom, so neighbouring pills keep 5 empty rows and never read as a doubled line
        layer(frame(0, Math.round(y) + 1, 144, 15, 7), 'faint'),
        ...pillIcon(i, cy).map(f => layer(f, 'idle')),
        layer(cap(s, 15, cy - 2.5), 'value'), layer(chevron(137, cy - 2.5), 'idle'),
      ]
    }),
    layer(frame(0, 123, 144, 21, 9), 'faint'),
    layer(cap('ASK ANYTHING...', 5, 131), 'mid'),
    // the send button: a red disc of big dots, the up arrow drawn on the same sites in white
    layer(T.fillOn(2, (x, y) => Math.hypot(x - SEND[0], y - SEND[1]) <= 8.6, SEND_BOX), 'active'),
    layer(T.fillOn(2, (x, y) => (Math.abs(x - SEND[0]) < .1 && Math.abs(y - SEND[1]) <= 4.1) || (y - SEND[1] + 4 - Math.abs(x - SEND[0]) > -.1 && y - SEND[1] + 4 - Math.abs(x - SEND[0]) < .1 && Math.abs(x - SEND[0]) <= 4.1), SEND_BOX)),
  ],
}

// ── 09 DeerFlow agent ───────────────────────────────────────────────────────────────────────────
const DEER_HEAD = [
  '.#...........#.', '.#.#.......#.#.', '.#.#.......#.#.', '##.#.#...#.#.##', '.####.#.#.####.', '....##...##....', '.....#####.....',
  '....#######....', '....##.#.##....', '.....#####.....', '.....#####.....', '......###......', '......###......', '.......#.......',
]
const DEER_C: Pt = [111, 50]
const CPU = [['CPU', '18%'], ['MEM', '42%'], ['NET', '23 KB/S'], ['TEMP', '37°C']]
const CPU_X = [0, 34, 68, 120]
export const deerflowAgent: WidgetPreset = {
  id: 'deerflow-agent', name: 'DeerFlow Agent', label: 'DEERFLOW AGENT', numbered: true, group: 'composite', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  defaults: { progress: 0.72 },
  layers: ({ data, t }) => {
    // two dotted halos with a brightness sweep running around them
    const sweep = (phase: number) => cells((x, y) => { const a = Math.atan2(x - DEER_C[0], DEER_C[1] - y); return .35 + .65 * (.5 + .5 * Math.cos(a - t * 1.2 - phase)) })
    const head = T.lattice(1.8, DEER_C[0] - 13.5, DEER_C[1] - 12)
    const dots = Math.floor(t * 2) % 4
    return [
      num(deerflowAgent), ...waveGlyph,
      layer(T.big('ACTIVE', 0, 28, { lattice: 2 }), 'active'),
      layer(cap('RUNNING AGENT', 1, 53), 'value'),
      ...Array.from({ length: dots }, (_, i) => layer(T.dots([[1 + capW('RUNNING AGENT') + 2.5 + i * 2.6, 57.5]], .9), 'value')),
      layer({ ...T.dotRing(...DEER_C, 27, { spacing: 4.2, size: 1.7 }), field: sweep(0) }, 'active'),
      layer({ ...T.dotRing(...DEER_C, 21.5, { spacing: 4.2, size: 1.3 }), field: sweep(1.4) }, 'active'),
      layer(head.at(head.sprite(DEER_HEAD, 0, 0)), 'active'),
      layer(cap('TASK PROGRESS', 1, 92), 'idle'), layer(T.big(`${Math.round(data.progress * 100)}%`, 143.5, 90, { lattice: 1.15, align: 'right' })),
      layer(T.dotLine(1.5, 104.5, 142, 104.5, { spacing: 1.4, size: 2.2 }), 'faint'),
      layer(T.dotLine(1.5, 104.5, 1.5 + 140.5 * data.progress, 104.5, { spacing: 1.4, size: 2.2 }), 'active'),
      layer(T.hrule(0, 115, 144), 'faint'),
      ...CPU.flatMap(([k, v], i) => [
        layer(cap(k, CPU_X[i] + 1, 124), 'idle'), layer(T.text(v, CPU_X[i] + 1, 134)),
        ...(i ? [layer(T.vrule(CPU_X[i] - (i === 3 ? 5 : 4), 122, 21), 'faint')] : []),
      ]),
    ]
  },
}
