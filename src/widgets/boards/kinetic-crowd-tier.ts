/**
 * Kinetic board, 08 CROWD (#460, #513), part 4: the near tier. A rank of fans at the front rail, close enough to
 * read as people at any card size: hand-set busts on a 2-cell lattice (head, shoulders, a head turned, an arm up, a
 * cap, a scarf held high). They join the stadium wave: as the crest passes a fan, both arms go up.
 */
import type { Field, Layer } from '../../engine/types'

/** Lattice (card cells per dot), the tier's top lattice row, its fans' lattice x and their pitch. */
const K = 2, TOP = 53, X0 = 1, PITCH = 7, COUNT = 10
/**
 * Bust rows, top down; `#` the fan, `s` a scarf (a step brighter). Every pose is 6 dots wide and 8 rows tall: a head,
 * a gap for the neck, then the shoulders, so a fan reads as a person even at a glance.
 */
const POSES = {
  plain: ['......', '......', '..##..', '..##..', '......', '.####.', '######', '######'],
  turn: ['......', '......', '...##.', '...##.', '......', '.####.', '######', '######'],
  cap: ['......', '..###.', '..##..', '..##..', '......', '.####.', '######', '######'],
  one: ['.....#', '.....#', '..##.#', '..##.#', '....#.', '.####.', '######', '######'],
  arms: ['#....#', '#....#', '#.##.#', '#.##.#', '.#..#.', '.####.', '######', '######'],
  scarf: ['ssssss', '#....#', '#.##.#', '#.##.#', '.#..#.', '.####.', '######', '######'],
} as const
type Pose = keyof typeof POSES
/** Each fan's own pose; `up`: stands a row taller (only a pose with nothing in its top row). */
const FANS: { pose: Pose; up: number }[] = [
  { pose: 'plain', up: 0 }, { pose: 'scarf', up: 0 }, { pose: 'cap', up: 1 }, { pose: 'one', up: 0 }, { pose: 'turn', up: 1 },
  { pose: 'cap', up: 0 }, { pose: 'plain', up: 0 }, { pose: 'one', up: 0 }, { pose: 'turn', up: 0 }, { pose: 'plain', up: 1 },
]
/** Lattice rows the tier spans, and its lattice width. */
const ROWS = 8, COLS = 72
/** Card x of fan `n`'s middle, so the stand's wave can find them. */
export const tierX = (n: number) => (X0 + n * PITCH + 3) * K
export const TIER_COUNT = COUNT

const masks = new Map<number, Uint8Array>()
/** The tier as a lattice mask (1 fan, 2 scarf), for the fans whose arms the wave holds up (bit `n` of `raised`). */
function mask(raised: number): Uint8Array {
  let m = masks.get(raised)
  if (m) return m
  m = new Uint8Array(ROWS * COLS)
  FANS.forEach(({ pose, up }, n) => {
    // a raised fan takes the arms pose (a scarf stays up); a standing fan is a row taller, the body stretched
    const lift = raised >> n & 1, rows = POSES[lift && pose !== 'scarf' ? 'arms' : pose], x0 = X0 + n * PITCH, dy = lift ? 0 : up
    const put = (line: string, r: number) => { for (let c = 0; c < line.length; c++) if (line[c] !== '.') m![r * COLS + x0 + c] = line[c] === 's' ? 2 : 1 }
    rows.forEach((line, r) => { if (r - dy >= 0) put(line, r - dy) })
    if (dy) put(rows[ROWS - 1], ROWS - 1)
  })
  if (masks.size > 64) masks.clear()
  masks.set(raised, m)
  return m
}
const at = (m: Uint8Array, code: number, value: number): Field => (u, v) => {
  const c = Math.round(u * (COLS - 1)), r = Math.round(v * (COLS - 1)) - TOP
  return r >= 0 && r < ROWS && c >= 0 && c < COLS && m[r * COLS + c] === code ? value : 0
}
/** The tier's layers: the fans in the near tone, scarves a step brighter. */
export function tierLayers(raised: number): Layer[] {
  const m = mask(raised), lat = { lattice: K, origin: [0, 0] as [number, number] }
  return [{ field: at(m, 1, 1), ...lat, tone: 'mid' }, { field: at(m, 2, 1), ...lat, tone: 'idle' }]
}
