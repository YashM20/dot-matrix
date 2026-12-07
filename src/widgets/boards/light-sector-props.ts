/**
 * LIGHT · SECTOR LIGHT (#533): the hand-made bitmaps, one character per lattice cell (2 card cells).
 *
 * The lighthouse: a vent ball and a domed roof, the glazed lantern room with its lamp and mullions, the gallery's
 * rail and deck on a corbel, then the tapered tower in day-mark bands down to a plinth. The boat: a small fishing
 * boat, bow to the right, with a lit wheelhouse, a mast and its masthead light. It rides the swell on its own dot
 * sites, so it can bob and pitch by fractions of a cell.
 */
import type { Layer } from '../../engine/types'

/** The lighthouse's centre column and the lattice row of its top line. */
export const TX = 15, TOP_ROW = 8
/** The lamp's centre in lattice cells: the beams leave from here. */
export const LAMP_AT: [number, number] = [TX, 13]
/**
 * The head of the lighthouse, centred on TX. v vent, r roof, g mullion, L lamp, . glass (the lamp's glow shows
 * through), p rail, d deck, c corbel.
 */
const HEAD = [
  '      v      ',
  '     rrr     ',
  '    rrrrr    ',
  '   rrrrrrr   ',
  '   g.LLL.g   ',
  '   g.LLL.g   ',
  '   g.LLL.g   ',
  '  ppppppppp  ',
  '  p p p p p  ',
  ' ddddddddddd ',
  '   ccccccc   ',
]
/** Cells round the head (roof, vent, gallery) one cell clear of it, not over the glass or the tower. */
export const HEAD_MOAT: [number, number][] = (() => {
  const w = HEAD[0].length, x0 = TX - (w - 1) / 2, solid = (i: number, j: number) => { const c = HEAD[j]?.[i]; return c !== undefined && c !== ' ' }
  const out: [number, number][] = []
  for (let j = -1; j <= HEAD.length; j++) for (let i = -1; i <= w; i++) {
    if (solid(i, j) || HEAD[j]?.[i] === '.') continue
    let near = false
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (solid(i + di, j + dj) && HEAD[j + dj][i + di] !== 'L') near = true
    if (near) out.push([x0 + i, TOP_ROW + j])
  }
  return out
})()
/** The head's cells of one kind (a HEAD character), as lattice cells. */
const headCells = (ch: string): [number, number][] => {
  const out: [number, number][] = [], x0 = TX - (HEAD[0].length - 1) / 2
  HEAD.forEach((row, j) => [...row].forEach((c, i) => { if (c === ch) out.push([x0 + i, TOP_ROW + j]) }))
  return out
}
/** The lantern room's glass and its mullions: a flash lights the glass and blooms over the mullions. */
export const GLASS = headCells('.'), MULLIONS = headCells('g')
/**
 * The lantern room's sides on the glass rows: the glazing frame and the dark outline beyond it, both sides. A beam
 * leaving through them paints over them (the scene keeps the brighter), so the cone starts at the glass.
 */
export const LANTERN_SIDES: [number, number][] = (() => {
  const out: [number, number][] = [], w = HEAD[0].length, x0 = TX - (w - 1) / 2
  HEAD.forEach((row, j) => {
    const g = row.indexOf('g'), l = row.lastIndexOf('g')
    if (g >= 0) for (const x of [g - 1, g, l, l + 1]) out.push([x0 + x, TOP_ROW + j])
  })
  return out
})()
/** Tower rows below the head: half width per row (cells) and its day-mark band (0 white, 1 dark). */
const TOWER_FROM = TOP_ROW + HEAD.length, TOWER_TO = 40
/** One lit cell of a prop: lattice cell, value, and its tone code (the scene's ladder). */
export type Cell = [x: number, y: number, v: number, tone: number]
export const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6
/** The tower's half width at a row below the head. */
const halfWidth = (y: number) => 2.6 + 2.2 * ((y - TOWER_FROM) / (TOWER_TO - TOWER_FROM))
/** One clear cell either side of the tower: its outline stays dark against the mist and the headland. */
export const TOWER_MOAT: [number, number][] = []
for (let y = TOWER_FROM; y <= TOWER_TO; y++) TOWER_MOAT.push([Math.round(TX - halfWidth(y)) - 1, y], [Math.round(TX + halfWidth(y)) + 1, y])

/** The lighthouse's cells; `red` lights the lamp in the accent. Glass cells are left out: the glow shows there. */
export function lighthouse(red: boolean): Cell[] {
  const out: Cell[] = [], w = HEAD[0].length, x0 = TX - (w - 1) / 2
  HEAD.forEach((row, j) => [...row].forEach((c, i) => {
    const x = x0 + i, y = TOP_ROW + j
    if (c === 'L') out.push([x, y, 1, red ? RED : VALUE])
    else if (c === 'v') out.push([x, y, .7, MID])
    else if (c === 'r') out.push([x, y, .85, x > TX ? IDLE : MID])
    else if (c === 'g') out.push([x, y, .7, MID])
    else if (c === 'p') out.push([x, y, .75, IDLE])
    else if (c === 'd') out.push([x, y, .9, IDLE])
    else if (c === 'c') out.push([x, y, .8, MID])
  }))
  for (let y = TOWER_FROM; y <= TOWER_TO; y++) {
    const hw = halfWidth(y), band = y >= TOWER_TO - 1 ? 2 : Math.floor((y - TOWER_FROM) / 4) % 2
    for (let x = Math.round(TX - hw); x <= Math.round(TX + hw); x++) {
      // round: the lit side faces the light on the right, the far side falls a step
      const side = (x - (TX - hw)) / (2 * hw)
      if (band === 2) out.push([x, y, .8, MID])
      else if (band === 1) out.push([x, y, .82, side > .7 ? IDLE : MID])
      else out.push([x, y, .92, side > .72 ? VALUE : side < .2 ? MID : IDLE])
    }
  }
  return out
}

/**
 * The boat, bow right. v masthead light, i mast, c wheelhouse, w its lit windows, h gunwale and bow, H hull,
 * f the keel's shadow. The waterline is row WATER, its centre column MID_COL.
 */
const BOAT = [
  '..............v..........',
  '..............i..........',
  '..............i..........',
  '..............i..........',
  '......ccccccc.i..........',
  '......cwwcwwc.i..........',
  '......cwwcwwc.i.......hhh',
  'hhhhhhhhhhhhhhhhhhhhhhhhh',
  '.HHHHHHHHHHHHHHHHHHHHHHH.',
  '..HHHHHHHHHHHHHHHHHHHHH..',
  '...HHHHHHHHHHHHHHHHHHH...',
  '.....fffffffffffffff.....',
]
export const BOAT_W = BOAT[0].length, BOAT_H = BOAT.length, WATER = 10, MID_COL = 12
const PARTS: [string, number, Layer['tone'], number][] = [
  ['f', .55, 'faint', 2], ['H', .95, 'mid', 2], ['h', .9, 'idle', 2], ['c', .85, 'idle', 2], ['i', .8, 'idle', 2], ['w', .95, 'value', 2], ['v', 1, 'value', 2.6],
]
/** Boat cells by part, relative to the waterline centre (lattice cells). */
const OFFSETS = PARTS.map(([ch]) => {
  const pts: [number, number][] = []
  BOAT.forEach((row, j) => [...row].forEach((c, i) => { if (c === ch) pts.push([i - MID_COL, j - WATER]) }))
  return pts
})
/** Lattice cells within one cell of the boat (relative): the sea is cleared there, so the hull keeps a dark edge. */
export const BOAT_MOAT: [number, number][] = (() => {
  const out: [number, number][] = []
  for (let j = -1; j <= BOAT_H; j++) for (let i = -1; i <= BOAT_W; i++) {
    let near = false
    for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1; di++) if ((BOAT[j + dj]?.[i + di] ?? '.') !== '.') { near = true; break }
    if (near) out.push([i - MID_COL, j - WATER])
  }
  return out
})()
const one = () => 1
/** The body's parts grouped by tone, one site layer each at the group's top value, then the masthead light. */
const TONED = (['faint', 'mid', 'idle', 'value'] as const).map(tn => {
  const ks = PARTS.flatMap(([, , t, size], k) => (t === tn && size === 2 ? [k] : []))
  const v = Math.max(0, ...ks.map(k => PARTS[k][1]))
  return { tn, pts: ks.flatMap(k => OFFSETS[k]), field: () => v }
}).filter(g => g.pts.length)
const LIGHT = PARTS.length - 1
/**
 * The boat as site layers, one per tone, and the masthead light: waterline centre at (x, y) in lattice cells
 * (fractions allowed), pitched by `pitch` radians round the waterline. Lattice cell c sits at card cell 2c + .5.
 */
export function boatLayers(x: number, y: number, pitch: number): Layer[] {
  const cs = Math.cos(pitch), sn = Math.sin(pitch)
  const site = ([dx, dy]: [number, number]): [number, number] => [2 * (x + dx * cs - dy * sn) + .5, 2 * (y + dx * sn + dy * cs) + .5]
  return [
    ...TONED.map(({ tn, pts, field }): Layer => ({ field, sites: pts.map(site), size: 2, tone: tn })),
    { field: one, sites: OFFSETS[LIGHT].map(site), size: PARTS[LIGHT][3], tone: 'value' },
  ]
}
