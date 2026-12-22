/**
 * 10 WATERFALL (#634): the water of frame f (`./waterfall-art.ts` paints it with the rocks and grass).
 *
 * The fall is a back sheet with front strips over it in three tones; the strips come to a point at the top under a
 * light band at the lip, and light spray spikes climb into them from the foot. Streaks taper at both ends and slide
 * down in three sets, 8, 10 and 14 cells a frame (the tutorial's 4, 5 and 7 pixels, two cells to its pixel). The
 * sets repeat every 64, 40 and 56 rows, so 8 frames move each a whole number of repeats. The lip curls over the edge,
 * its light stepping along every two frames. The foot is a back and a front layer of foam with four splash drawings
 * rolling through it, two frames each, and spray, mist and stray drops rising and drifting around it. The pool
 * darkens toward the front and carries ripple dashes, two rings half a loop apart and a broken reflection of the fall.
 */
import { hash01 } from '../../../engine/math'
import { TAU, dsin } from '../../../engine/noise/trig'
import {
  DROP, FRAMES, H, MIST, P_BACK, P_BODY, P_DEEP, P_FRONT, P_GLINT, P_RING, P_RING_FAR, P_RIPPLE, SPRAY, W, W_BACK, W_DARK,
  W_HOT, W_LIGHT, W_MID, W_PALE, W_WHITE, type Ink, type Put,
} from './waterfall-ink'

/** The fall: columns X0..X1, rows Y0 (under the lip) to Y1 (into the foam). */
export const X0 = 31, X1 = 102, Y0 = 16, Y1 = 94

// ── the strips: per column, the tone (0 back sheet, 1 dark, 2 mid, 3 light) and the row the strip starts on ──
const TONE = new Uint8Array(W), START = new Float32Array(W), SPIKE = new Float32Array(W)
{
  const order = [1, 2, 3, 2, 1, 3, 2, 1, 2, 3]
  for (let x = X0, k = 0; x <= X1; k++) {
    const w = (order[k % order.length] === 1 ? 4 : 2) + Math.floor(hash01(k, 634, 20) * 4), tone = order[k % order.length], c = x + (w - 1) / 2
    const top = Y0 + (tone === 1 ? 12 : tone === 2 ? 8 : 0) + hash01(k, 634, 21) * (tone === 3 ? 2 : 10)
    for (let i = 0; i < w && x <= X1; i++, x++) { TONE[x] = tone; START[x] = top + Math.abs(x - c) * 4.5 }
    if (hash01(k, 634, 22) < .35 && x <= X1) { TONE[x] = 0; x++ }
  }
  TONE[X0] = TONE[X1] = 3; START[X0] = START[X1] = Y0
  // spray spikes from the foot: pointed, 3 to 5 cells wide
  for (let k = 0; k < 16; k++) {
    const c = X0 + 2 + hash01(k, 634, 23) * (X1 - X0 - 4), h = 12 + hash01(k, 634, 24) * 24
    for (let x = Math.floor(c - 5); x <= c + 5; x++) if (x >= X0 && x <= X1) SPIKE[x] = Math.max(SPIKE[x], h - Math.abs(x - c) * 3.5)
  }
}
/** The light band under the lip: its depth per column. */
const band = (x: number) => 9 + Math.floor(hash01(x >> 1, 634, 25) * 5)

/** The streak sets: cells a frame, rows after which a set repeats, length. */
const SETS = [
  { speed: 8, repeat: 64, len: 16, cols: [4, 11, 19, 27, 35, 44, 52, 60, 67] },
  { speed: 10, repeat: 40, len: 20, cols: [8, 16, 23, 31, 40, 48, 56, 64] },
  { speed: 14, repeat: 56, len: 26, cols: [1, 13, 21, 29, 38, 46, 54, 62, 69] },
] as const
for (const s of SETS) if ((FRAMES * s.speed) % s.repeat) throw new Error('waterfall: a streak set must loop in 8 frames')

/** The splash drawings (tutorial step 5), held two frames each; one bitmap pixel is 2 × 2 cells. `#` white, `+` pale. */
export const SPLASH: readonly (readonly string[])[] = [
  ['.....', '.....', '.....', '.....', '..+..', '.+#+.'],
  ['.....', '.....', '.....', '..+..', '.+#+.', '+###+'],
  ['.....', '..#..', '..#..', '.+#+.', '.###.', '+###+'],
  ['..#..', '.....', '..+..', '.+#+.', '.###.', '+###+'],
]
/** Where the splashes rise along the foot, and how many drawings ahead each one is. */
const PLUMES = [[38, 0], [51, 2], [63, 1], [76, 3], [88, 2], [98, 1]] as const
/** The foam clumps: centre, radius, height. */
const CLUMPS = [[29, 5, 4], [38, 7, 7], [50, 6, 9], [61, 7, 6], [72, 6, 9], [83, 7, 7], [94, 6, 8], [104, 5, 4]] as const

const poolLevel = (x: number, y: number) => ((x - 72) / 71) ** 2 + ((y - 111) / 19) ** 2
/** The back foam's top at column x in drawing `pair`: the clumps swell and settle in turn. */
function backTop(x: number, pair: number): number {
  let top = 99
  for (const [k, [c, r, h]] of CLUMPS.entries()) {
    const d = Math.abs(x - c)
    if (d <= r) top = Math.min(top, 91 - h - ((k + pair) % 2 ? 2 : 0) + Math.floor((d * d) / r))
  }
  return top
}
/** The front foam's top: low lumps that roll one way, four cells a drawing, so four drawings move one 16-cell lump and the loop closes. */
const frontTop = (x: number, pair: number) => 93 + [0, -1, -2, -2, -1, 0, 1, 1][((x + 4 * pair) >> 1) & 7]

/** Rows a painter runs between yields: each slice is well under a millisecond at 1x (`./waterfall-art.ts` `paintSteps`). */
const ROWS = 4

/** Paint the water of frame f (the rocks go between the pool and the fall), yielding every few rows. */
export function* paintPool(put: Put, f: number): Generator<void, void, void> {
  const pair = f >> 1
  for (let y = 96; y < H; y++) {
    if (y % ROWS === 0) yield
    for (let x = 0; x < W; x++) {
      const l = poolLevel(x, y)
      if (l > 1) continue
      let ink: Ink = y > 125 || (l > .82 && y > 112) ? P_FRONT : y > 119 ? P_DEEP : y < 105 ? P_BACK : P_BODY
      // ripple dashes: short runs on every third row, some of them glinting in turn
      const seg = Math.floor((x + (y % 2) * 3) / 6)
      if (y % 3 === 1 && l < .9 && hash01(seg, y, 30) < .3) ink = (seg + pair) % 4 ? P_RIPPLE : P_GLINT
      put(x, y, ink)
    }
  }
  // the fall's reflection: its light columns, broken every third row, shorter at random
  for (let x = X0 + 2; x <= X1 - 2; x++) {
    if (TONE[x] !== 3 || hash01(x, 634, 33) < .4) continue
    const len = 4 + hash01(x, 634, 31) * 10
    for (let y = 102; y < 102 + len; y++) if ((y + f + x) % 4 > 1) put(x, y, y < 104 + len / 3 ? P_GLINT : P_RIPPLE)
  }
  // two rings from the foot, half a loop apart, dashed, fading as they spread
  for (let j = 0; j < 2; j++) {
    const r = 26 + ((f + 4 * j) % FRAMES) * 6
    for (let y = 101; y < H; y++) {
      if (y % ROWS === 0) yield
      for (let x = 0; x < W; x++) {
        if (poolLevel(x, y) > .93 || hash01(Math.floor(x / 3), y, 32 + j) < .28) continue
        if (Math.abs(Math.sqrt((x - 66) ** 2 + ((y - 99) * 3.6) ** 2) - r) < 1.4) put(x, y, r < 46 ? P_RING : P_RING_FAR)
      }
    }
  }
}

export function* paintFall(put: Put, f: number): Generator<void, void, void> {
  const pair = f >> 1
  // the river above the lip
  for (let x = 24; x <= 92; x++) { put(x, 10, W_BACK); put(x, 11, W_MID); put(x, 12, hash01(x >> 2, 634, 26) < .4 ? W_LIGHT : W_MID) }
  // back sheet, light band, strips, spray spikes
  for (let x = X0; x <= X1; x++) {
    if (x % ROWS === 0) yield
    for (let y = Y0; y <= Y1; y++) {
      const t = TONE[x], foot = Y1 - y < SPIKE[x] + 4
      let ink: Ink = y < Y0 + 3 ? W_HOT : y < Y0 + band(x) - 2 ? W_WHITE : y < Y0 + band(x) ? W_PALE : W_BACK
      if (t && y >= START[x]) ink = t === 1 ? W_DARK : t === 2 ? W_MID : TONE[x - 1] === 3 && TONE[x + 1] === 3 ? W_PALE : W_LIGHT
      if (foot) ink = Y1 - y < SPIKE[x] - 3 ? W_PALE : W_LIGHT
      put(x, y, ink)
    }
  }
  yield
  // the streaks: tapered at both ends, a white core, a pale body
  for (const s of SETS) for (const [k, c] of s.cols.entries()) {
    const x = X0 + c, head = (hash01(c, s.speed, 3) * s.repeat + s.speed * f) % s.repeat
    for (let y = Y0 + 3; y <= Y1 - 6; y++) {
      const back = (((head - (y - Y0)) % s.repeat) + s.repeat) % s.repeat
      if (back >= s.len) continue
      const p = back / s.len, mid = p > .2 && p < .75
      put(x, y, p < .1 || p > .88 ? W_LIGHT : mid ? W_HOT : W_PALE)
      if (mid) put(x + (k % 2 ? 1 : -1), y, p > .3 && p < .6 ? W_WHITE : W_PALE)
    }
  }
  // the lip: water rising over the edge, a bright crest whose light steps along, a curl with a shadow under it
  for (let x = X0 - 2; x <= X1 + 2; x++) {
    const end = x < X0 || x > X1, step = (x + 2 * pair) % 8 // two cells a drawing: four drawings are one period, so the seam steps too
    put(x, 13 + (end ? 1 : 0), W_LIGHT)
    put(x, 14 + (end ? 1 : 0), W_HOT)
    if (!end) { put(x, 15, step < 3 ? W_HOT : W_WHITE); put(x, 16, step === 5 ? W_MID : W_PALE); if (step === 6) put(x, 17, W_PALE) }
  }
}

/** The foot: back foam, front foam, the four drawings, then spray, mist and drops. */
export function* paintFoam(put: Put, f: number): Generator<void, void, void> {
  const pair = f >> 1
  for (let x = 26; x <= 108; x++) {
    const top = backTop(x, pair)
    for (let y = top; y <= 99; y++) put(x, y, y <= top + 1 || hash01(x >> 1, y >> 1, 42 + pair) < .45 ? W_HOT : hash01(x, y, 43) < .5 ? W_WHITE : W_PALE)
  }
  for (let x = 23; x <= 111; x++) {
    const top = frontTop(x, pair)
    for (let y = top; y <= 100; y++) put(x, y, y === top ? W_HOT : hash01(x >> 1, y, 40 + pair) < .3 ? W_PALE : W_WHITE)
    if (hash01(x >> 1, pair, 41) < .55) put(x, 101, W_LIGHT)
  }
  yield
  for (const [cx, ahead] of PLUMES) {
    const d = SPLASH[(pair + ahead) % SPLASH.length], base = backTop(cx, pair) + 2
    for (const [r, row] of d.entries()) for (let c = 0; c < row.length; c++) {
      if (row[c] === '.') continue
      const ink = row[c] === '#' ? W_HOT : W_PALE, x = cx - 5 + 2 * c, y = base - 2 * (d.length - r)
      put(x, y, ink); put(x + 1, y, ink); put(x, y + 1, ink); put(x + 1, y + 1, ink)
    }
  }
  // mist and spray: rise 3 cells a frame over 24 rows (8 frames = one rise), drift on a sine of the loop
  for (let k = 0; k < 34; k++) {
    const x0 = 24 + hash01(k, 634, 50) * 88, ph = hash01(k, 634, 51), up = (Math.floor(ph * 24) + 3 * f) % 24
    const x = x0 + 2.5 * dsin(TAU * (f / FRAMES + ph)), y = 90 - (k % 3) * 2 - up
    put(x, y, k % 4 === 0 ? SPRAY : MIST)
    if (k % 5 === 0) put(x + 1, y, MIST)
  }
  // stray drops thrown out of the foam on arcs, one loop each
  for (let k = 0; k < 7; k++) {
    const p = ((f + k * 3) % FRAMES) / FRAMES, dir = k % 2 ? 1 : -1, x0 = 34 + k * 11
    put(x0 + dir * p * 12, 88 - 20 * p + 22 * p * p, DROP)
  }
}
