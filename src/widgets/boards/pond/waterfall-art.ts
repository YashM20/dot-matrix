/**
 * 10 WATERFALL (#634): the scene, painted once per frame into a 72 × 66 pixel buffer that the card samples on a
 * 2-cell lattice (`./waterfall.ts`). It follows step 6 of solutionb's 8-frame tutorial sheet, and its steps are the
 * paint order here:
 * 1. Block in: the pool, two rock ledges with grass tufts, the river at the top and the fall between the rocks.
 * 2. Shade the fall in tall strips: deep, mid and light columns, light under the lip and in the spray at the foot.
 * 3. Light the lip and the foam, put the pool's sheen and the fall's reflection on the water.
 * 4. Slide streaks down the fall: three sets that move 4, 5 and 7 pixels a frame. Each set repeats every 32, 40
 *    and 28 rows, and 8 frames move them a whole number of repeats, so frame 8 is frame 0 again.
 * 5. Roll the foam: four splash drawings, each held two frames, at five places along the foot, out of step.
 * 6. Curl the lip (its light pixels step along every two frames) and spread two rings over the pool.
 *
 * Inks are tones of the board's greys, with dot size and opacity as the shade. There is no red: the pond's red is
 * the koi's, and a red lip or red foam would read as lava, so the waterfall is grey water on the dark card.
 * Integer pixel math only (a square root for the rings), so every engine paints the same frame.
 */
import type { Tone } from '../../../engine/types'
import { hash01 } from '../../../engine/math'

/** The scene in pixels (one pixel = one lattice dot). */
export const W = 72, H = 66
/** The loop: 8 frames of 100 ms. */
export const FRAMES = 8

/** Tone index → tone: 0 is an empty pixel. */
export const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value']
/** An ink: tone index and value (the value sets the dot's size and opacity). */
type Ink = readonly [tone: number, value: number]
const DEEP: Ink = [1, 1], MID: Ink = [2, 1], LIGHT: Ink = [3, 1], PALE: Ink = [4, .75], WHITE: Ink = [4, 1], LIP: Ink = [4, 1]
const ROCK: Ink = [1, 1], ROCK_DK: Ink = [1, .5], ROCK_TOP: Ink = [2, .75], ROCK_LIT: Ink = [3, .75]
const POOL: Ink = [2, .5], POOL_DK: Ink = [1, .75], POOL_LIT: Ink = [2, .75], RING: Ink = [3, 1], RING_FAR: Ink = [3, .75], GLINT: Ink = [3, .75]
const GRASS: Ink = [3, 1], GRASS_DK: Ink = [3, .75], GRASS_TIP: Ink = [4, .75]

/** The fall: columns X0..X1, from the lip (row Y0) to the foam (row Y1). */
export const X0 = 18, X1 = 53, Y0 = 12, Y1 = 46
/** The fall's tall strips, one letter a column from X0: d deep, m mid, l light. */
const STRIPS = 'll dd mmm dd ll m ddd mm ll ddd mmm ll d mm dd mm ll'.replaceAll(' ', '')
if (STRIPS.length !== X1 - X0 + 1) throw new Error('waterfall: one strip letter per fall column')
/** Each column's place in its strip: 0 at the strip's edges, rising toward its middle. */
const INSET = Array.from(STRIPS, (c, i) => {
  let l = 0, r = 0
  while (STRIPS[i - l - 1] === c) l++
  while (STRIPS[i + r + 1] === c) r++
  return Math.min(l, r)
})
/**
 * Rows of light under the lip, and of spray above the foam, per fall column. Dark strips start lower and come to a
 * point (their middle reaches up two rows a column), so the strips hang like icicles; spray climbs higher on light ones.
 */
const TOP = Array.from(STRIPS, (s, i) => (s === 'd' ? 9 - 2 * INSET[i] : s === 'm' ? 5 - INSET[i] : 3) + Math.floor(hash01(i, 634, 1) * 3))
const FOOT = Array.from(STRIPS, (s, i) => (s === 'l' ? 7 : s === 'm' ? 5 : 3 - INSET[i]) + Math.floor(hash01(i, 634, 2) * 4))

/** The streak sets: pixels a frame, the rows after which a set repeats (8 × speed is a whole number of them), length. */
const SETS = [
  { speed: 4, repeat: 32, len: 8, cols: [2, 9, 15, 22, 29, 34] },
  { speed: 5, repeat: 40, len: 11, cols: [5, 12, 19, 26, 32] },
  { speed: 7, repeat: 28, len: 13, cols: [0, 7, 17, 24, 30] },
] as const
for (const s of SETS) if ((FRAMES * s.speed) % s.repeat) throw new Error('waterfall: a streak set must loop in 8 frames')

/** Rock stones [x0, y0, x1, y1] inclusive; a ledge stone (`true`) has a lit top. Left rock, then right rock. */
const STONES: readonly (readonly [number, number, number, number, boolean?])[] = [
  [2, 11, 17, 16, true], [4, 17, 13, 24], [14, 17, 17, 22], [14, 23, 17, 27], [6, 25, 13, 31], [9, 32, 17, 38], [14, 28, 17, 31],
  [3, 39, 17, 45, true], [1, 46, 11, 52], [12, 46, 18, 51],
  [54, 11, 70, 17, true], [54, 18, 63, 25], [54, 26, 61, 31], [54, 32, 66, 37, true], [54, 38, 64, 42],
  [54, 43, 69, 48, true], [54, 49, 67, 53],
]

/**
 * The four splash drawings (tutorial step 5), each held two frames: a small bump, a bigger one, a tall spike, and
 * the spike with its top broken off as a drop. `#` white, `+` pale; the last row sits on the foam's top row.
 */
export const SPLASH: readonly (readonly string[])[] = [
  ['.....', '.....', '.....', '.....', '..+..', '.+#+.'],
  ['.....', '.....', '.....', '..+..', '.+#+.', '+###+'],
  ['.....', '..#..', '..#..', '.+#+.', '.###.', '+###+'],
  ['..#..', '.....', '..+..', '.+#+.', '.###.', '+###+'],
]
/** The splashes along the foot: centre column and how many drawings each is ahead. */
const PLUMES = [[21, 0], [28, 2], [36, 1], [43, 3], [50, 2]] as const
/** The foam: columns, and the row its top sits on at the middle and at the ends. */
const FOAM_X0 = 14, FOAM_X1 = 57, FOAM_TOP = 45, FOAM_BOTTOM = 51

/** One painted frame: value and tone index per pixel, row by row. */
export interface Frame { v: Float32Array; tone: Uint8Array }

/** Set pixel (x, y) of `fr` to `ink` (outside the scene: nothing). */
const putter = (fr: Frame) => (x: number, y: number, [t, v]: Ink) => { if (x >= 0 && x < W && y >= 0 && y < H) { const i = y * W + x; fr.v[i] = v; fr.tone[i] = t } }

/** Is (x, y) on the pool, and how far out (1 at the rim)? */
const poolAt = (x: number, y: number) => ((x - 36) / 35) ** 2 + ((y - 56) / 9.5) ** 2
/** The foam's clumps along the foot: centre column and half width. */
const CLUMPS = [[16, 2], [21, 3], [27, 4], [33, 3], [39, 4], [45, 3], [50, 4], [55, 2]] as const
/** The foam's top row at column x in drawing `pair`: round clumps that swell and settle in turn, two frames each. */
function foamTop(x: number, pair: number): number {
  let top = FOAM_TOP + 3
  for (const [k, [c, r]] of CLUMPS.entries()) {
    const h = r - Math.abs(x - c) - ((k + pair) % 2) + 1
    if (h > 0) top = Math.min(top, FOAM_TOP + 3 - Math.min(h, 3) - (k % 3 === 1 && pair % 2 ? 1 : 0))
  }
  return top
}

/** Paint frame f (0..7) of the loop. */
export function paint(f: number): Frame {
  const fr: Frame = { v: new Float32Array(W * H), tone: new Uint8Array(W * H) }, put = putter(fr)
  const pair = f >> 1
  // 1. the pool: darker at the rim, a sheen under the foot
  for (let y = 47; y < H; y++) for (let x = 0; x < W; x++) {
    const d = poolAt(x, y)
    if (d > 1) continue
    put(x, y, ((x - 36) / 24) ** 2 + ((y - 53) / 6) ** 2 <= 1 ? POOL_LIT : d > .8 && y > 56 ? POOL_DK : POOL)
  }
  // 3. the fall's reflection: its light strips, broken every other row, stepping each frame
  for (let x = X0 + 3; x <= X1 - 3; x++) if (STRIPS[x - X0] === 'l') for (let y = 53; y <= 57; y++) if ((y + f) % 2 === 0) put(x, y, GLINT)
  // 6. two rings spreading from the foot, one half a loop behind the other; dashed, fading as they grow
  for (let j = 0; j < 2; j++) {
    const r = 14 + ((f + 4 * j) % FRAMES) * 2.75
    for (let y = 53; y < H; y++) for (let x = 0; x < W; x++) {
      if (poolAt(x, y) > .92 || hash01(x, y, 7) < .15) continue
      if (Math.abs(Math.sqrt((x - 36) ** 2 + ((y - 50) * 2.8) ** 2) - r) < 1.1) put(x, y, r < 24 ? RING : RING_FAR)
    }
  }
  // 1. the rocks: rounded stones lit from above, a dark joint under and right of each, ledges lit along the top
  for (const [x0, y0, x1, y1, ledge] of STONES) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const inner = x1 === 17 || x1 === 18 || x0 === 54, corner = (y === y0 || y === y1) && ((x === x0 && !(inner && x0 === 54)) || (x === x1 && !inner))
    if (corner || y === y1 || (x === x1 && !inner)) continue
    put(x, y, ledge && y === y0 ? ROCK_LIT : y === y0 || (ledge && y === y0 + 1) ? ROCK_TOP : y === y1 - 1 || (x === x1 - 1 && !inner) ? ROCK_DK : ROCK)
  }
  // 1. the river above the lip
  for (let x = 15; x <= 56; x++) { put(x, 10, MID); if (x >= X0 && x <= X1) put(x, 9, DEEP) }
  // 2. the fall in tall strips: light under the lip, spray at the foot
  for (let x = X0; x <= X1; x++) {
    const i = x - X0, s = STRIPS[i]
    for (let y = Y0 + 1; y <= Y1; y++) {
      const ink = y < Y0 + 3 ? PALE : y < Y0 + TOP[i] || y > Y1 - FOOT[i] ? LIGHT : s === 'd' ? DEEP : s === 'm' ? MID : LIGHT
      put(x, y, ink)
    }
  }
  // 4. the streaks: a white head and a pale tail, each set at its own speed
  for (const s of SETS) for (const [k, c] of s.cols.entries()) {
    const head = (hash01(c, s.speed, 3) * s.repeat + s.speed * f) % s.repeat
    for (let y = Y0 + 2; y <= Y1 - 2; y++) {
      const back = (((head - (y - Y0)) % s.repeat) + s.repeat) % s.repeat
      if (back < s.len) put(X0 + c + (k % 2), y, back < 3 ? WHITE : PALE)
    }
  }
  // 3 and 6. the lip: a lit row over the edge, and its curl, light pixels that step along every two frames
  for (let x = X0 - 1; x <= X1 + 1; x++) put(x, 11, LIP)
  for (let x = X0; x <= X1; x++) put(x, Y0, (x + pair) % 3 ? WHITE : PALE)
  for (let x = X0 + 1; x <= X1 - 1; x++) if ((x + pair) % 6 === 0) put(x, Y0 + 1, WHITE)
  // 3 and 5. the foam at the foot: white with pale flecks that change every two frames, then the splashes
  for (let x = FOAM_X0; x <= FOAM_X1; x++) for (let y = foamTop(x, pair); y <= FOAM_BOTTOM; y++) {
    put(x, y, y <= foamTop(x, pair) + 1 || hash01(x >> 1, y, 11 + pair) < .35 ? WHITE : hash01(x, y, 17 + pair) < .5 ? PALE : LIGHT)
  }
  for (let x = FOAM_X0 + 1; x < FOAM_X1; x++) if (hash01(x, pair, 13) < .5) put(x, FOAM_BOTTOM + 1, LIGHT)
  for (const [cx, ahead] of PLUMES) {
    const d = SPLASH[(pair + ahead) % SPLASH.length], base = foamTop(cx, pair)
    for (const [r, row] of d.entries()) for (let c = 0; c < row.length; c++) {
      const ch = row[c]
      if (ch !== '.') put(cx - 2 + c, base - (d.length - 1 - r), ch === '#' ? WHITE : PALE)
    }
  }
  // 1. grass tufts on the two ledges: a dark clump with blades up to 4 and 6 pixels, tallest mid-tuft, some light tips
  for (const [x0, x1, tall] of [[5, 14, 4], [49, 63, 6]] as const) for (let x = x0; x <= x1; x++) {
    put(x, 10, GRASS_DK)
    const mid = (x0 + x1) / 2, half = (x1 - x0) / 2 + 1, h = Math.max(1, Math.round((1 - Math.abs(x - mid) / half) * tall - hash01(x, 634, 5) * 2.5))
    for (let k = 1; k <= h; k++) put(x, 10 - k, k === h && hash01(x, 634, 6) < .45 ? GRASS_TIP : (x + k) % 3 ? GRASS : GRASS_DK)
  }
  return fr
}

/** The 8 frames, painted on first use. */
const cache: (Frame | undefined)[] = []
export const frame = (f: number): Frame => (cache[f] ??= paint(f))
