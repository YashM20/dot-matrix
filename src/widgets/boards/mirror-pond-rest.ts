/**
 * mirror-pond at rest (#694): what the card draws until the camera is live, so it reads as its own card next to
 * pond-koi. An open hand reaches into the water from the bottom bank, a dotted outline on the card grid over a
 * hand-shaped patch of still water; dotted ripple rings spread from it, where a moving hand would stir the water;
 * and `TAP CAMERA` sits in a calm strip at the top of the pond. Koi still swim through: the hand keeps their lattice
 * dots, and a ring passes under a koi or a pad.
 * Pure in t: it paints into the raster after the scene and keeps no state, so a pure draw is the same as a live one.
 */
import { T_IDLE, clearTile, type TileRaster } from '../../engine/life'
import { TONE } from '../../engine/buffer/dotBuffer'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, layer } from '../types'
import { KOI_TILES, koiSdf } from './pond/koi'
import { T } from './pond/shared'

/** The prompt, centred on the pond, and its top row. */
export const PROMPT = { text: 'TAP CAMERA', x: 72, y: 21 } as const
/** The palm's centre in card cells: the rings spread from here. */
export const PALM = { x: 70, y: 99 } as const
/** Ripple rings: how many at once, the seconds for one to spread from `r0` to `r1` cells, the cells between dots. */
const RINGS = { n: 3, period: 4.5, r0: 36, r1: 78, step: 2.2 } as const
/** Tones by a ring's age, newest first: it fades by steps as it spreads. */
const RING_TONES: Tone[] = ['value', 'idle', 'mid']

const { cols: W, rows: H } = TILE
/** Water far enough from the bank for the hand to show (the forearm runs out into the bank stones). */
const wet = (x: number, y: number) => koiSdf(x, y) < -3

/** Distance from (x, y) to the segment a–b. */
const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const vx = bx - ax, vy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)))
  return Math.hypot(x - ax - vx * k, y - ay - vy * k)
}
/** Fingers as capsules [base x, base y, tip x, tip y, radius], index to little, fanned out; then the thumb. */
const FINGERS: readonly (readonly [number, number, number, number, number])[] = [
  [61, 87, 55, 62, 3.4], [68.5, 85, 67, 57, 3.5], [76, 86, 79, 60, 3.4], [82, 89, 89, 69, 3.1], [59, 101, 43, 83, 3.4],
]
/** An open right hand, palm to the camera: a rounded palm, five fanned fingers, the forearm down to the bank. */
export function handIn(x: number, y: number): boolean {
  const px = (x - PALM.x) / 15, py = (y - PALM.y) / 15
  if (px ** 4 + py ** 4 < 1) return true
  if (y > PALM.y && Math.abs(x - PALM.x - 1 - (y - PALM.y) * .05) < 11.5) return true
  for (const [ax, ay, bx, by, r] of FINGERS) if (seg(x, y, ax, ay, bx, by) < r) return true
  return false
}

const { cols: TC, rows: TR, pitch: P, ox: TX, oy: TY } = KOI_TILES
const [PW, PH] = T.size(PROMPT.text)
const PX0 = PROMPT.x - Math.floor(PW / 2)

/**
 * The hand mask and its dotted outline on the card grid, the tiles it stills and the cells no ring crosses. Built on
 * the first draw, not when the module loads: the mirror board's chunk also loads where this card never draws (#794).
 */
interface Rest {
  mask: Uint8Array
  outline: Uint8Array
  /** Tiles under the hand or within a cell of its edge, and the prompt's tiles: still water. */
  handTiles: number[]
  promptTiles: number[]
  /** Card cells no ring crosses: the cleared tiles. */
  blocked: Uint8Array
  outlineField: Field
}
let built: Rest | undefined
/** The hand mask so far, and its rows done: the card's warm-up (`restStep`) fills it a few rows a task. */
let mask: Uint8Array | undefined, maskRows = 0
/** Fill the hand mask up to row `end` (exclusive). */
function maskTo(end: number): Uint8Array {
  const m = (mask ??= new Uint8Array(W * H))
  for (; maskRows < Math.min(end, H); maskRows++) for (let x = 0, y = maskRows; x < W; x++) if (wet(x, y) && handIn(x, y)) m[y * W + x] = 1
  return m
}
/**
 * One slice of the build for the card's warm-up (#794): `MASK_ROWS` rows of the hand mask, then the rest in one go (it
 * reads only the mask's edge). True while slices remain. The rest built this way is the one a first draw builds.
 */
const MASK_ROWS = 8
export function restStep(): boolean {
  if (built) return false
  if (maskRows < H) { maskTo(maskRows + MASK_ROWS); return true }
  rest()
  return false
}
function rest(): Rest {
  if (built) return built
  const mask = maskTo(H), outline = new Uint8Array(W * H)
  let ox0 = W, oy0 = H, ox1 = 0, oy1 = 0
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!mask[y * W + x]) continue
    // an edge cell has a wet neighbour outside the hand (where the hand meets the bank it just ends: no edge there)
    const out = (nx: number, ny: number) => !mask[ny * W + nx] && wet(nx, ny)
    if (!(out(x - 1, y) || out(x + 1, y) || out(x, y - 1) || out(x, y + 1))) continue
    outline[y * W + x] = 1
    ox0 = Math.min(ox0, x); oy0 = Math.min(oy0, y); ox1 = Math.max(ox1, x); oy1 = Math.max(oy1, y)
  }
  // dot it: walk the edge cells and keep one, skip the next (a staircase diagonal keeps its rhythm this way)
  const seen = new Uint8Array(W * H)
  for (let s = 0; s < W * H; s++) {
    if (!outline[s] || seen[s]) continue
    let i = s, keep = true
    while (i >= 0) {
      seen[i] = 1
      if (!keep) outline[i] = 0
      keep = !keep
      const x = i % W, y = (i / W) | 0
      let next = -1
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const j = (y + dy) * W + x + dx
        if (outline[j] && !seen[j]) { next = j; break }
      }
      i = next
    }
  }
  const handTiles: number[] = [], promptTiles: number[] = [], blocked = new Uint8Array(W * H)
  for (let ty = 0; ty < TR; ty++) for (let tx = 0; tx < TC; tx++) {
    const x0 = TX + tx * P, y0 = TY + ty * P
    let hit = false
    for (let y = y0 - 1; y <= y0 + P && !hit; y++) for (let x = x0 - 1; x <= x0 + P && !hit; x++) if (x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x]) hit = true
    const prompt = x0 + P > PX0 - 3 && x0 < PX0 + PW + 3 && y0 + P > PROMPT.y - 3 && y0 < PROMPT.y + PH + 3
    if (hit) handTiles.push(ty * TC + tx)
    if (prompt) promptTiles.push(ty * TC + tx)
    if (hit || prompt) for (let y = y0; y < y0 + P; y++) for (let x = x0; x < x0 + P; x++) blocked[y * W + x] = 1
  }
  const outlineVals = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) if (outline[i]) outlineVals[i] = 1
  const outlineField = cellField(outline, 1)
  outlineField.cells = { cols: W, rows: H, data: outlineVals }
  outlineField.bounds = [ox0, oy0, ox1, oy1]
  return (built = { mask, outline, handTiles, promptTiles, blocked, outlineField })
}

/** This frame's rings on the card grid: 0 none, k + 1 the k-th tone of RING_TONES. Rewritten each frame. */
const rings = new Uint8Array(W * H)
const ringVals = new Float32Array(W * H), ringTones = new Int8Array(W * H).fill(-1)
const RING_TONE_IDX = [TONE.value, TONE.idle, TONE.mid]
const cellField = (data: Uint8Array, k: number): Field => (u, v) => (data[Math.round(v * (H - 1)) * W + Math.round(u * (W - 1))] === k ? 1 : 0)
const ringField: Field = (u, v) => ringVals[Math.round(v * (H - 1)) * W + Math.round(u * (W - 1))]
ringField.cells = { cols: W, rows: H, data: ringVals, tones: ringTones }
const ringLayer: Layer = { field: ringField, toneOf: (_v, u, v) => RING_TONES[Math.max(0, rings[Math.round(v * (H - 1)) * W + Math.round(u * (W - 1))] - 1)] }
const promptField = T.text(PROMPT.text, PROMPT.x, PROMPT.y, { align: 'center' })

/**
 * Paint the rest state into `r` after `drawKoiPond`: still water under the hand (a koi's lattice dots stay) and,
 * with `prompt`, under the prompt, then this frame's rings at `t` (`still`: one fixed frame for reduced motion).
 * Returns the layers to draw over the tiles: the rings, the hand's outline and the prompt. The prompt shows only
 * while the camera is off: once it is asked for or refused, the label row says so.
 */
export function drawRest(r: TileRaster, t: number, still: boolean, prompt: boolean): Layer[] {
  const { handTiles, promptTiles, blocked, outlineField } = rest()
  if (prompt) for (const i of promptTiles) clearTile(r, i % TC, (i / TC) | 0)
  for (const i of handTiles) if (r.bigTone[i] < 0) clearTile(r, i % TC, (i / TC) | 0)
  rings.fill(0); ringVals.fill(0); ringTones.fill(-1)
  let x0 = W, y0 = H, x1 = 0, y1 = 0
  const ph = still ? .2 : (t / RINGS.period) % 1
  for (let k = 0; k < RINGS.n; k++) {
    const a = (ph + k / RINGS.n) % 1, R = RINGS.r0 + (RINGS.r1 - RINGS.r0) * a, tone = Math.min(RING_TONES.length - 1, Math.floor(a * RING_TONES.length))
    const n = Math.round(2 * Math.PI * R / RINGS.step)
    for (let q = 0; q < n; q++) {
      const x = Math.round(PALM.x + R * Math.cos(2 * Math.PI * q / n)), y = Math.round(PALM.y + R * Math.sin(2 * Math.PI * q / n))
      if (x < 0 || y < 0 || x >= W || y >= H || blocked[y * W + x] || !wet(x, y)) continue
      const tx = Math.floor((x - TX) / P), ty = Math.floor((y - TY) / P)
      if (tx < 0 || ty < 0 || tx >= TC || ty >= TR || covered(r, tx, ty)) continue
      clearTile(r, tx, ty)
      const idx = y * W + x
      rings[idx] = tone + 1; ringVals[idx] = 1; ringTones[idx] = RING_TONE_IDX[tone]
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y
    }
  }
  ringField.bounds = [Math.min(x0, x1), Math.min(y0, y1), x1, y1]
  const out: Layer[] = [ringLayer, layer(outlineField, 'value')]
  return prompt ? [...out, layer(promptField, 'value')] : out
}

/** Does the tile hold a koi or a pad (a big dot, or a tone of `idle` or brighter)? A ring passes under it. */
function covered(r: TileRaster, tx: number, ty: number): boolean {
  if (r.bigTone[ty * TC + tx] >= 0) return true
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (r.tone[(TY + ty * P + j) * r.cardW + TX + tx * P + i] >= T_IDLE) return true
  return false
}

/** Read-outs for the checks: the hand, built on first use. */
export const restProbe = () => { const { mask, outline, handTiles, promptTiles } = rest(); return { mask, outline, handTiles, promptTiles } }
/** Built yet? (a check reads it: loading the module builds nothing). */
export const restBuilt = () => !!built
