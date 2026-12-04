/**
 * Kinetic board, 08 CROWD (#460, #513), part 4: the near tier. A rank of fans at the front rail, close enough to
 * read as people at any card size: hand-set busts on a 2-cell lattice (a head, a gap for the neck, shoulders; a head
 * turned, a cap, an arm up, a scarf held high). They join the stadium wave: as the crest passes a fan, both arms go up.
 */
import type { Layer } from '../../engine/types'
import { strip } from './kinetic-crowd-ground'

/**
 * Lattice (card cells per dot), the tier's top card row, its fans' lattice x and their pitch: three dots between two
 * bodies, so two neighbours with their hands up still keep a dot of air between their hands.
 */
const K = 2, TOP = 107, X0 = 2, PITCH = 9, COUNT = 8
/**
 * Bust rows, top down; `#` the fan, `s` a scarf. Every pose is 8 dots wide (a fan's 6 and the gap either side, where
 * raised hands reach) and 8 rows tall. An arm climbs from the shoulder out to the hand in steps whose dots meet
 * along a side, so it reads as an arm reaching up and out, never as a post or a pole of loose dots.
 */
const POSES = {
  plain: ['........', '........', '...##...', '...##...', '........', '..####..', '.######.', '.######.'],
  turn: ['........', '........', '....##..', '....##..', '........', '..####..', '.######.', '.######.'],
  cap: ['........', '...###..', '...##...', '...##...', '........', '..####..', '.######.', '.######.'],
  one: ['.......#', '......##', '...##.#.', '...##.#.', '.....##.', '..####..', '.######.', '.######.'],
  arms: ['#......#', '##....##', '.#.##.#.', '.#.##.#.', '.##..##.', '..####..', '.######.', '.######.'],
  scarf: ['ssssssss', '##....##', '.#.##.#.', '.#.##.#.', '.##..##.', '..####..', '.######.', '.######.'],
} as const
type Pose = keyof typeof POSES
/** Each fan's own pose; `up`: stands a row taller. */
const FANS: { pose: Pose; up: number }[] = [
  { pose: 'plain', up: 0 }, { pose: 'scarf', up: 0 }, { pose: 'cap', up: 1 }, { pose: 'one', up: 0 },
  { pose: 'turn', up: 1 }, { pose: 'plain', up: 0 }, { pose: 'one', up: 0 }, { pose: 'cap', up: 0 },
]
/** Lattice rows the tier spans (a pose's 8 and one over them for a standing fan), and its lattice width. */
const ROWS = 9, COLS = 72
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
    // a raised fan takes the arms pose (a scarf stays up), standing fans stay standing; a standing fan's body stretches
    const rows = POSES[raised >> n & 1 && pose !== 'scarf' ? 'arms' : pose], x0 = X0 + n * PITCH - 1
    const put = (line: string, r: number) => { for (let c = 0; c < line.length; c++) if (line[c] !== '.') m![r * COLS + x0 + c] = line[c] === 's' ? 2 : 1 }
    rows.forEach((line, r) => put(line, 1 + r - up))
    if (up) put(rows[rows.length - 1], ROWS - 1)
  })
  if (masks.size > 64) masks.clear()
  masks.set(raised, m)
  return m
}
/**
 * The tier's layers: the fans a step under full (in the light theme they stay lighter than the word), the scarves at
 * full in the same tone, so they read on the fan in both themes.
 */
export function tierLayers(raised: number): Layer[] {
  const m = mask(raised)
  return [{ ...strip(TOP, ROWS, (c, r) => (m[r * COLS + c] === 1 ? .8 : m[r * COLS + c] === 2 ? 1 : 0)), tone: 'mid' }]
}
