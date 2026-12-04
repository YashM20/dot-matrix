/**
 * MOSAIC · X-RAY BELT (#506): the packed objects with their insides, each in its own cells from (0, 0). The bags
 * (`./mosaic-xray-bags.ts`) place them. Densities follow `./mosaic-xray-draw.ts`: metal near 1, plastic cases bright
 * at their walls and faint inside, cloth and paper faint.
 */
import { clamp, len } from '../../engine/math'
import { METAL, around, at, box, disc, dome, plate, ring, rod, spots, sprite, stroke, sum, tube, type Dense, type Pt } from './mosaic-xray-draw'

/** A camera seen from above, lens up (44 × 31): body shell, grip, battery, board, sensor, and the lens's elements. */
export const camera: Dense = sum([
  box(0, 7, 44, 24, 4, .5, .16), box(9, 0, 17, 8, 2, .45, .14), plate(14, 0, 7, 1.6, 0, .7),
  // the grip, the battery in it (dense, terminals at its end), the board and its chips
  plate(0, 7, 10, 24, 4, .1), box(2, 11, 7, 17, 1, .6, .22), rod([[5.5, 13], [5.5, 26]], 2.2, .25), plate(3, 11, 5, 1.4, 0, .5),
  plate(11, 10, 9, 18, 1, .1), plate(13, 13, 4, 4, 0, .3), plate(13, 20, 5, 3, 0, .22), disc(12, 3.5, 1.6, .5),
  // the lens: metal barrel, knurled focus ring, glass elements thick in the middle, the mount behind it
  ring(32, 19, 11.2, 1.6, .8), spots(around(32, 19, 9.3, 26), .55, .3), ring(32, 19, 7.2, 1.1, .45), ring(32, 19, 4.4, .8, .3),
  dome(32, 19, 7, .32), dome(32, 19, 3, .18),
  disc(17, 29, 1.2, .85), ring(1.2, 9, 1.3, .8, .9), ring(42.8, 9, 1.3, .8, .9),
])

/** Over-ear headphones (52 × 38): spring-steel band in its padding, the sliders, cups with driver magnets, a cable. */
export const headphones: Dense = (() => {
  const C: Pt = [26, 18], up = (a: number) => a <= 0
  const cup = (cx: number) => sum([
    box(cx - 6.5, 18, 13, 19, 6, .48, .14), ring(cx, 27.5, 7.5, 2.4, .12),
    disc(cx, 27.5, 3.1, .7), ring(cx, 27.5, 4.7, .8, .45), ring(cx, 27.5, 1.6, .5, .25),
  ])
  return sum([
    ring(...C, 18, 1.3, .9, up), ring(...C, 16, 3.6, .14, up),
    // the sliders: a bar with its notches down to each cup
    stroke([[8, 18], [7.5, 21]], 1.4, .8), stroke([[44, 18], [44.5, 21]], 1.4, .8),
    cup(7.5), cup(44.5),
    stroke([[3, 34], [2, 38]], .9, .35),
  ])
})()

/** A folded umbrella, vertical (16 × 76): shaft, ribs fanning along the folded canopy, the runner, a hooked handle. */
export const umbrella: Dense = (() => {
  const X = 8, top = 4, bot = 54
  const bulge = (y: number) => Math.sin((Math.PI * clamp((y - top) / (bot - top))) ** .9)
  const ribs: Dense = (x, y) => {
    if (y < top || y > bot) return 0
    for (const o of [-1, -.55, -.15, .3, .7, 1]) if (Math.abs(x - X - o * 5.6 * bulge(y)) < .5) return .4
    return 0
  }
  const canopy: Dense = (x, y) => {
    if (y < top || y > bot + 2) return 0
    const half = 6.4 * bulge(y) + .6, d = Math.abs(x - X)
    return d > half ? 0 : .05 + .07 * (1 - d / half) + (d > half - 1.2 ? .06 : 0)
  }
  return sum([
    canopy, ribs, rod([[X, 1], [X, 64]], 1.1, .9), plate(X - 1, 0, 2, 3, 0, .5),
    box(X - 2.2, 47, 4.4, 5, 1, .7, .55), disc(X, 38, .9, .4),
    tube([[X, 62], [X, 69], [X - 1.2, 72.5], [X - 4, 74], [X - 7, 72.5], [X - 7.6, 69.5]], 2.1, .9, .5),
  ])
})()

/** A vacuum flask (24 × 64): two steel walls (two pairs of bright edges), the coffee inside up to its level, a threaded cap. */
export const thermos: Dense = (() => {
  const CX = 12, wall = (dx: number, r: number, t: number) => {
    const ri = r - t
    return Math.abs(dx) >= r ? 0 : (Math.sqrt(r * r - dx * dx) - (Math.abs(dx) < ri ? Math.sqrt(ri * ri - dx * dx) : 0)) / (2 * Math.sqrt(r * t))
  }
  const body: Dense = (x, y) => {
    if (y < 12 || y > 63) return 0
    const dx = x - CX, end = clamp((63 - y) / 3.5), r = 12 * Math.sqrt(end), ri = 10.4 * Math.sqrt(end)
    let d = .95 * (wall(dx, r, .8) + wall(dx, ri, .7))
    if (y > 20 && Math.abs(dx) < ri - .7) d += .2 * Math.sqrt(1 - (dx / ri) ** 2)
    // the bottom: both walls turn in, so the base reads as a bright curve
    if (y > 59.5 && Math.abs(dx) < r) d += .25
    return d
  }
  return sum([
    body, box(3, 0, 18, 11, 3, .5, .26), ...[3, 5, 7, 9].map(y => stroke([[4, y], [20, y]], .6, .14)),
    box(5, 9.5, 14, 3, 1, .6, .4),
  ])
})()

/** A laptop, lid shut (68 × 46): aluminium edge, board, CPU and heat pipe to the fan, fan blades, two battery packs, screws. */
export const laptop: Dense = (() => {
  const fan: Dense = (x, y) => {
    const dx = x - 55, dy = y - 13, r = len(dx, dy)
    if (r > 8.2) return 0
    if (r > 7.2) return .45
    if (r < 2.4) return .5
    const a = Math.atan2(dy, dx) - r * .16
    return Math.abs(Math.sin(a * 3.5)) < .45 ? .4 : .02
  }
  const keys: Dense = (x, y) => (x > 5 && x < 50 && y > 24 && y < 27 && (Math.round(x) % 3 === 0) ? .06 : 0)
  return sum([
    box(0, 0, 68, 46, 3, .5, .1), plate(5, 4, 42, 19, 1, .09),
    box(20, 7, 9, 9, 1, .5, .35), tube([[29, 11], [40, 9], [47, 10], [49, 12]], 1.5, .55, .6), fan,
    plate(8, 7, 4, 10, 0, .26), plate(13, 7, 4, 10, 0, .26), plate(32, 15, 7, 5, 0, .2),
    keys,
    // two battery packs, three round cells in each: every cell thickest down its middle, bright caps at its ends
    ...[4, 45].flatMap(x => [box(x, 29, 19, 14, 1.5, .4, .05), ...[33, 36.5, 40].flatMap(y => [rod([[x + 2.5, y], [x + 16.5, y]], 1.6, .42), plate(x + 1.5, y - 1, 1.4, 2, 0, .4), plate(x + 16.2, y - 1, 1.4, 2, 0, .4)])]),
    box(25, 30, 18, 13, 2, .22, .07),
    ...[[3, 3], [34, 2.5], [65, 3], [3, 43], [34, 43.5], [65, 43]].map(([x, y]) => disc(x, y, 1, .9)),
    plate(9, 0, 13, 2, 0, .6), plate(46, 0, 13, 2, 0, .6),
  ])
})()

/** One key: a head with its hole at (hx, hy), the blade along (dx, dy) with cut bitting on one side. */
const key = (hx: number, hy: number, dx: number, dy: number, cuts: number[]): Dense => (x, y) => {
  const u = (x - hx) * dx + (y - hy) * dy, v = (x - hx) * -dy + (y - hy) * dx, r = len(x - hx, y - hy)
  if (r <= 4) return r < 1.3 ? 0 : r > 3.2 ? METAL : .8
  if (u < 3.6 || u > 18) return 0
  const depth = u > 16 ? 1.6 - (u - 16) * .5 : 1.2 + .7 * cuts[Math.min(cuts.length - 1, Math.floor((u - 4) / 2))]
  return v > -1.1 && v < depth ? (Math.abs(v - .2) < .3 ? .7 : METAL) : 0
}
/** A bunch of keys on a ring (30 × 34), with a plastic fob holding a coin cell. */
export const keys: Dense = sum([
  ring(21, 7, 5, 1.3, METAL),
  key(13, 11, -.7, .7, [0, 1, .3, .8, .1, .6]), key(18.5, 15.5, -.2, .98, [.7, .2, 1, .4, .9, 0]),
  box(23, 13, 7, 13, 3, .45, .14), disc(26.5, 19, 2.4, .8), ring(26.5, 15, 1.1, .6, .5),
])

// ── clutter ─────────────────────────────────────────────────────────────────────────────────────────────────────
// The small stuff in the gaps (#514): hand-made bitmaps on the coarse lattice (`sprite`, one character per 2 × 2
// cells), so each piece reads as itself at card size. Place them at even bag cells, so their sites sit on the lattice.
/**
 * A cable coiled up (36 × 26): two round turns, the inner end crossing the outer turn (a step up there), then running
 * down and right to its USB plug: the plastic grip and the metal shell.
 */
export const coil: Dense = sprite([
  '   OOOOO          ',
  '  OO   OO         ',
  ' O  OOO  O        ',
  ' O OO OO O        ',
  'O  O   O  O       ',
  'O  O   O  O       ',
  ' O O   O O        ',
  ' O  OOOO O        ',
  '  O     #         ',
  '   OOOOO O        ',
  '          O  OO## ',
  '           OOOO#. ',
  '             OO## ',
])
/** One coin (10 × 10): a bright rim round a thin face. */
export const coin: Dense = sprite([' OOO ', 'O...O', 'O...O', 'O...O', ' OOO '])
/** Two coins (14 × 18), one slid half off the other: a step up where they lie on each other. */
export const coins: Dense = sum([coin, at(4, 8, coin)])
/** A ballpoint pen, tip down (8 × 46): the cap and its metal clip, the cap's rim, the barrel, the grip, the metal tip. */
export const pen: Dense = sprite([
  ' OO ', 'OOO#', 'OOO#', 'OOO#', 'OOO#', '### ',
  ...Array.from({ length: 12 }, () => 'OOO '),
  'O#O ', 'OOO ', 'O#O ', ' O  ', ' #  ',
])
/** A shirt laid flat (34 × 18): its outline round the shoulders and sleeves, the cloth, the collar and two buttons. */
export const shirt: Dense = sprite([
  '  OOOOO#.#OOOOO  ',
  ' OoooooO#OoooooO ',
  'OoooooooOoooooooO',
  'OoooOoooooooOoooO',
  ' OOOOoooooooOOOO ',
  '    Oooo#oooO    ',
  '    OoooooooO    ',
  '    Oooo#oooO    ',
  '    OOOOOOOOO    ',
])
/** A charger brick (16 × 11): case, transformer core, the two pins. */
export const charger: Dense = sum([box(0, 0, 16, 11, 2, .5, .3), plate(4, 2.5, 6, 6, 1, .35), plate(15, 2.5, 3, 1.4, 0, .9), plate(15, 7, 3, 1.4, 0, .9)])
/** A phone (19 × 36): case, battery, board, the camera's lens rings. */
export const phone: Dense = sum([
  box(0, 0, 19, 36, 3.5, .52, .12), box(2.5, 11, 14, 20, 1, .5, .34), plate(2.5, 3, 14, 7, 1, .16),
  ring(5.5, 5.5, 2, .8, .7), ring(10, 5.5, 2, .8, .7), disc(14, 5.5, .9, .5), plate(7, 33, 5, 1.4, 0, .6),
])
/** An earbuds case (18 × 13): its shell, the two buds and their magnets, the battery. */
export const earbuds: Dense = sum([
  box(0, 0, 18, 13, 6, .46, .12), dome(5.5, 6.5, 3.6, .28), dome(12.5, 6.5, 3.6, .28),
  disc(5.5, 6.5, 1.2, .55), disc(12.5, 6.5, 1.2, .55), plate(6, 10.4, 6, 1.6, 0, .4),
])
