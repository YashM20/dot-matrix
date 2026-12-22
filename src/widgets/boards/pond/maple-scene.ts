/**
 * KOI BENEATH THE MAPLE (#715): the scene as a pure function of t, in the picture's own pixels (`./maple-art.ts`).
 *
 * The banks, lantern, deck, maple, pads and floor are the reference itself. The three koi are cut from it as sprites
 * and lifted off a clean floor (`FLOOR`), so they can swim: each one slides along its own heading at a slow, even pace,
 * with a tail that sways, and wraps round once it is out of sight (under a bank or a pad, or off the picture). Its
 * shadow is the same body moved down and right on the floor, drawn as a darker ink (`SHADE`), and it hides when the
 * fish does. At t = 0 nothing has moved, so the frame is the reference, pixel for pixel (`scripts/pond-maple.ts`).
 */
import { H, INKS, KOI, LETTERS, MAPLE, ROWS, FLOOR, SHADE, W, WATER, type KoiArt } from './maple-art'

const N = W * H
let codeTable: Int8Array | undefined
const codeOf = () => {
  if (!codeTable) {
    codeTable = new Int8Array(128).fill(-1)
    for (let i = 0; i < LETTERS.length; i++) codeTable[LETTERS.charCodeAt(i)] = i
  }
  return codeTable
}
const unpack = (s: string, to: Uint8Array, at: number) => { const c = codeOf(); for (let k = 0; k < s.length; k++) to[at + k] = c[s.charCodeAt(k)] }

interface SceneData { ref: Uint8Array; plate: Uint8Array; wet: Uint8Array; mapleAt: Uint8Array; fish: Fish[] }
let sceneData: SceneData | undefined

/** How each koi moves: pace (pixels a second), tail sway (pixels at the tip) and its period (seconds). */
const MOTION = [{ pace: 2.4, sway: 1.5, period: 1.9 }, { pace: 3, sway: 1, period: 1.4 }, { pace: 1.6, sway: 1, period: 1.7 }]

interface Fish {
  /** Body box (pixels) and its rest sprite: ink + 1 per box cell, 0 outside the body. */
  x0: number; y0: number; bw: number; bh: number; sprite: Uint8Array
  /** Heading and its normal (unit), the body's length from head to tail. */
  dx: number; dy: number; nx: number; ny: number; len: number; head: readonly [number, number]
  shadow: readonly [number, number]; pace: number; sway: number; period: number
  /** The swim: from `back` pixels behind the rest place to `ahead` in front, then round again. */
  back: number; ahead: number
}

const showsIn = (wet: Uint8Array, x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && wet[y * W + x] === 1
/** How far along its heading (sign `s`) a fish must go before no cell of it shows. */
function outOfSight(wet: Uint8Array, k: KoiArt, dx: number, dy: number, s: number): number {
  for (let d = 1; d < 400; d++) {
    const ox = Math.round(s * dx * d), oy = Math.round(s * dy * d)
    let seen = false
    for (let r = 0; r < k.cells.length && !seen; r++) {
      const [y, a, b] = k.cells[r], yy = y + oy
      if (yy < 0 || yy >= H) continue
      const row = yy * W
      for (let x = a; x <= b; x++) { const xx = x + ox; if (xx >= 0 && xx < W && wet[row + xx] === 1) { seen = true; break } }
    }
    if (!seen) return d
  }
  return 400
}

/** Rows of the reference a slice unpacks, so a slice of the scene's one-time build stays a few ms at 4x. */
const ROW_SLICE = 16
let sceneRun: Generator<void, void, void> | undefined
/** Build the scene once, yielding between slices: the reference by rows, the floor, the masks, then each koi. */
function* buildScene(): Generator<void, void, void> {
  if (INKS.length !== LETTERS.length) throw new Error('maple: one letter per ink')
  const ref = new Uint8Array(N)
  for (let y = 0; y < ROWS.length; y++) { if (y && y % ROW_SLICE === 0) yield; unpack(ROWS[y], ref, y * W) }
  yield
  const plate = ref.slice()
  for (const [y, x, s] of FLOOR) unpack(s, plate, y * W + x)
  yield
  const wet = new Uint8Array(N)
  for (const [y, x0, x1] of WATER) wet.fill(1, y * W + x0, y * W + x1 + 1)
  const mapleAt = new Uint8Array(N)
  for (const [y, x0, x1, a] of MAPLE) mapleAt.fill(a, y * W + x0, y * W + x1 + 1)
  const fish: Fish[] = []
  for (const [i, k] of KOI.entries()) {
    yield
    let x0 = W, y0 = H, x1 = 0, y1 = 0
    for (const [y, a, b] of k.cells) { x0 = Math.min(x0, a); x1 = Math.max(x1, b); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, sprite = new Uint8Array(bw * bh)
    for (const [y, a, b] of k.cells) for (let x = a; x <= b; x++) sprite[(y - y0) * bw + x - x0] = ref[y * W + x] + 1
    const ex = k.head[0] - k.tail[0], ey = k.head[1] - k.tail[1], len = Math.hypot(ex, ey), dx = ex / len, dy = ey / len
    fish.push({ x0, y0, bw, bh, sprite, dx, dy, nx: -dy, ny: dx, len, head: k.head, shadow: k.shadow, ...MOTION[i], back: outOfSight(wet, k, dx, dy, -1), ahead: outOfSight(wet, k, dx, dy, 1) })
  }
  sceneData = { ref, plate, wet, mapleAt, fish }
}
/**
 * One slice of the scene's one-time build: true while slices remain. The cards' `prepare` runs it before their first
 * draw (#794): built in one go, it was 17 ms at 1x inside the card page's first `layers()` call.
 */
export function warmScene(): boolean {
  if (sceneData) return false
  if (!(sceneRun ??= buildScene()).next().done) return true
  sceneRun = undefined
  return false
}
/** The scene's build is done. */
export const sceneReady = (): boolean => !!sceneData
function getScene(): SceneData {
  while (warmScene());
  return sceneData!
}

/** The reference, one ink per pixel (lazy). */
export const getRef = (): Uint8Array => getScene().ref
/** The maple's accent cells for the grey version: 1 bright, 2 dim (lazy). */
export const getMapleAt = (): Uint8Array => getScene().mapleAt

/** Where fish f is at time t: its offset from rest (whole pixels) and its sway at the tail tip (signed, in quarter pixels). */
export function poseOf(f: number, t: number): [number, number, number] {
  const F = getScene().fish[f], loop = F.back + F.ahead, d = ((((F.pace * t + F.back) % loop) + loop) % loop) - F.back
  return [Math.round(F.dx * d), Math.round(F.dy * d), Math.round(4 * F.sway * Math.sin(2 * Math.PI * t / F.period)) / 4]
}
/** The poses at time t as a string: the frame is a function of it alone (the frame memo's key). */
export const poseKey = (t: number) => getScene().fish.map((_, f) => poseOf(f, t).join(',')).join('|')

/** One painted frame: an ink per pixel, and which pixels show a koi or a shadow (1 koi, 2 shadow). */
export interface Frame { ink: Uint8Array; what: Uint8Array }
export const newFrame = (): Frame => ({ ink: new Uint8Array(N), what: new Uint8Array(N) })

/** The tail's share of the sway at a point `a` along the body (0 head, 1 tail): none on the front half. */
const swayAt = (a: number) => { const w = Math.max(0, Math.min(1, (a - .45) / .55)); return w * w }

/** Paint the scene at time t into `fr`: the floor, the shadows, then the koi (back mapping, so a swaying tail has no holes). */
export function paint(fr: Frame, t: number): Frame {
  const { plate, wet, fish } = getScene()
  const { ink, what } = fr
  ink.set(plate); what.fill(0)
  const bodies: [number, number, number][][] = []
  fish.forEach((F, f) => {
    const [ox, oy, sway] = poseOf(f, t), cells: [number, number, number][] = [], pad = Math.ceil(Math.abs(sway)) + 1
    for (let by = -pad; by < F.bh + pad; by++) for (let bx = -pad; bx < F.bw + pad; bx++) {
      const rx = F.x0 + bx, ry = F.y0 + by
      // the tail sways along the body's normal, more toward the tip
      const a = ((F.head[0] - rx) * F.dx + (F.head[1] - ry) * F.dy) / F.len, s = sway * swayAt(a)
      const sx = bx - Math.round(s * F.nx), sy = by - Math.round(s * F.ny)
      if (sx < 0 || sy < 0 || sx >= F.bw || sy >= F.bh) continue
      const v = F.sprite[sy * F.bw + sx]
      if (v && showsIn(wet, rx + ox, ry + oy)) cells.push([rx + ox, ry + oy, v - 1])
    }
    bodies.push(cells)
    // the shadow: the body on the floor, down and right, where the water shows it
    for (const [x, y] of cells) {
      const qx = x + F.shadow[0], qy = y + F.shadow[1]
      if (showsIn(wet, qx, qy) && !what[qy * W + qx]) { const q = qy * W + qx; ink[q] = SHADE[plate[q]]; what[q] = 2 }
    }
  })
  for (const cells of bodies) for (const [x, y, v] of cells) { const p = y * W + x; ink[p] = v; what[p] = 1 }
  return fr
}
