/**
 * Board · SQUARES — spaced and joined (docs/living-matter/Q-squares.md §2.6). Square cells with a gutter
 * (`{grid.gap}`), and cells that fuse into one shape where they are equal (`Layer.join`): only cells of the same
 * tone, group and quantized level join, so every blob reads as one piece, one terrace or one quad.
 *
 *   STACK   a deterministic falling-blocks game (7-bag, El-Ashi's AI weights): each settled piece fuses into one tetromino
 *   QUADS   Fogleman's Quads: split the worst quad 400 times, until 1,201 squares find a face
 *   LCD     a four-shade 72 × 64 LCD in spaced squares: a clock, a walker and a parallax strip
 *   TELETEXT a 24 × 16 page: sextant block graphics, contiguous (joined) and separated (spaced), on joined panels
 *   LINES    a 36-line screen on rect cells, each line one stroke whose weight is the tone, over a solid-bar spectrum
 *
 * The Q3 pack sits in squaresPack.ts; the aperiodic floors (XQ: the hat, Ammann–Beenker) in squaresHat.ts and
 * squaresAmmann.ts; the arctic circle and the sandpile (X-advanced #2, #8) in squaresArctic.ts and squaresSandpile.ts; the ASCII
 * glyph tiles (Q3.10) in squaresAscii.ts.
 *
 * Chrome as on the algorithms board: the label top-left, the reference faint top-right, a footer rail with a
 * counter and one stat. t = 0 is a finished picture. One red per card, always the live thing.
 */
import { installSquares } from '../../engine/squares'
import { teletextLayers, type TtCell } from '../../engine/squares/teletext'
import { quantize } from '../../engine/sampler/quantize'
import { EMPTY, GARBAGE, tetrisRun, ROTATIONS, type TetrisHistory } from '../../engine/squares/tetris'
import { tsin } from '../../engine/noise/trig'
import { glyph } from '../../engine/fields/bitmapFont'
import { TONE } from '../../engine/buffer/dotBuffer'
import { frameMemo } from '../../engine/sampler/repeat'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { clamp, hash01 } from '../../engine/math'
import type { Layer, Tone } from '../../engine/types'
import { TILE, layer, stack, type WidgetPreset } from '../types'
import { warmSlices, type WarmRunner } from '../slices'
import { portrait } from './mirror-portrait'
import { FOOT, T, cells, cite, footer, mod, pad, squareStyle, thousands, tile, type Pt } from './squaresKit'
import { squaresPack } from './squaresPack'
import { sqHat } from './squaresHat'
import { sqAmmann } from './squaresAmmann'
import { sqArctic } from './squaresArctic'
import { sqSandpile } from './squaresSandpile'
import { sqAscii } from './squaresAscii'

export { squareStyle }

installSquares()

// ── 01 STACK ─ seven shapes, one rule ─────────────────────────────────────────────────────────────────
// Thesis: "Seven shapes, one rule: only equals fuse." A 10 × 18 well on a 6× lattice. The settled stack is one
// layer whose cells join by piece colour (a greedy colouring of the pieces that ever touch), so every piece reads
// as one tetromino even beside a same-tone neighbour. The falling piece is the red; a cleared line flashes as one
// white bar for two frames, then the stack collapses. NEXT, SCORE and LINES sit in the side panel.
const TW = 10, TH = 18, TK = 6, T_ORIGIN: Pt = [6, 14]
let play: ReturnType<typeof tetrisRun> | undefined
const playing = () => (play ??= tetrisRun({ w: TW, h: TH, seed: 3, max: 400, garbage: 6, rise: 12 }))
const game = (): TetrisHistory => { const p = playing(); p.step(Infinity); return p.history! }
/** Placements a warm-up slice makes: about a millisecond at 1x, so a 4 ms slice stays short at 4x CPU. */
const STACK_SLICE = 8
/**
 * The warm-up before the first draw (`prepare`, #794): the game, a few placements a slice, then its colouring. The
 * first draw played all 400 placements in one go: /widget/sq-stack/'s longest task. A run that skips it draws the same.
 */
export const prepareStack = (): WarmRunner | undefined => (play?.history ? undefined : warmSlices(() => playing().step(STACK_SLICE)))
/** Seconds per piece; the drop eases in over the first 70%. */
const PIECE = .5, DROP = .7, FLASH = 2 / 12, T_OFF = 96.2
/** Tone of each kind (I O T S Z J L): joined fills sit a grey band low (Q-squares §2.5). */
const KIND_TONE: Tone[] = ['idle', 'mid', 'idle', 'mid', 'idle', 'mid', 'value']
// Was `sq-tetris` (#188): the old id still opens it through `cardAliases`. The visitor text never uses the game's
// trademark; the credit names its author and year.
export const sqStack: WidgetPreset = {
  id: 'sq-stack', name: 'Stack', label: 'STACK', ...tile,
  credit: [
    { by: ['Alexey Pajitnov'], title: 'The falling-blocks game (1984)', source: 'https://en.wikipedia.org/wiki/Tetris', note: 'the game this card plays' },
    { by: ['Islam El-Ashi'], title: 'An improvement on Pierre Dellacherie’s algorithm (2011)', source: 'https://imake.ninja/el-tetris-an-improvement-on-pierre-dellacheries-algorithm/', note: 'the weights the player uses' },
  ],
  prepare: prepareStack,
  layers: ctx => {
    const g = game(), wh = TW * TH, loop = g.count * PIECE, p = mod(ctx.t + T_OFF, loop), k = Math.min(g.count - 1, Math.floor(p / PIECE)), into = p - k * PIECE
    const prev = k > 0 ? g.placements[k - 1] : undefined, flash = !!prev?.cleared.length && into < FLASH
    // the stack: after k placements, or (flashing) the locked board before the last clear
    const board = flash ? g.locked.subarray((k - 1) * wh, k * wh) : g.boards.subarray(k * wh, (k + 1) * wh)
    const cleared = new Set(flash ? prev!.cleared : [])
    const pieceAt = (c: number, r: number) => board[r * TW + c]
    // settled pieces: one joined tetromino each (group = the piece's colour)
    const stack = cells(TK, T_ORIGIN, TW, TH, (c, r) => (pieceAt(c, r) >= 0 && !cleared.has(r) ? 1 : 0), {
      toneOf: (c, r) => KIND_TONE[g.placements[pieceAt(c, r)]?.kind ?? 0], group: (c, r) => g.colour[pieceAt(c, r)] ?? 0, join: true,
    })
    // garbage rubble: spaced squares a level down, never joined
    const rubble = cells(TK, T_ORIGIN, TW, TH, (c, r) => (pieceAt(c, r) === GARBAGE && !cleared.has(r) ? .75 : 0), { tone: 'mid' })
    // a cleared line: one white bar for two frames
    const bars = cells(TK, T_ORIGIN, TW, TH, (c, r) => (cleared.has(r) && pieceAt(c, r) !== EMPTY ? 1 : 0), { tone: 'value', join: true })
    // empty well cells: small faint squares (spaced), under the stack
    const floor = cells(TK, T_ORIGIN, TW, TH, () => .25, { tone: 'faint' })
    // the falling piece: a hard drop from the spawn row, red and joined (the accent opts in)
    const now = g.placements[k], layers: Layer[] = []
    if (!flash && now) {
      const f = clamp((into - (prev?.cleared.length ? FLASH : 0)) / (PIECE * DROP)), y = Math.round(now.y * f * f)
      const on = new Set(ROTATIONS[now.kind][now.rot].map(([cx, cy]) => (y + cy) * TW + now.x + cx))
      layers.push(cells(TK, T_ORIGIN, TW, TH, (c, r) => (on.has(r * TW + c) ? 1 : 0), { tone: 'active', join: { accent: true } }))
    }
    // NEXT preview on the same lattice, joined
    const next = g.kinds[k + 1], shape = ROTATIONS[next][0], nx = new Set(shape.map(([cx, cy]) => cy * 4 + cx))
    const preview = cells(TK, [78, 26], 4, 2, (c, r) => (nx.has(r * 4 + c) ? 1 : 0), { tone: KIND_TONE[next], join: true })
    const lines = g.lines[k], score = g.score[k]
    return [
      cite('PAJITNOV 1984'),
      // well walls and floor at the card pitch
      layer(T.vrule(4, 14, 110), 'faint'), layer(T.vrule(67, 14, 110), 'faint'), layer(T.hrule(4, 123, 64), 'faint'),
      floor, rubble, stack, bars, ...layers,
      layer(T.text('NEXT', 78, 16), 'mid'), preview,
      layer(T.text('SCORE', 78, 52), 'mid'), layer(T.big(pad(score, 6), 78, 62, { lattice: 1.5 }), 'value'),
      layer(T.text('LINES', 78, 84), 'mid'), layer(T.big(pad(lines, 3), 78, 94, { lattice: 2 }), 'idle'),
      ...footer(p / loop, `PIECE ${pad(k + 1, 3)}`, `LEVEL ${pad(Math.floor(lines / 10), 2)}`),
    ]
  },
}

// ── 02 QUADS ─ split where it's wrong ─────────────────────────────────────────────────────────────────
// Thesis: "Split where it's wrong: 1,200 squares find the face." After Fogleman's Quads (2012): the portrait is
// one square; the quad with the largest error (RMS × area^¼) splits into four, again and again. Each quad is
// one joined square on a 2× lattice (its own group), so the grout between quads stays one gutter wide at every
// size. Tone is the quad's mean luma, a band low (faint, faint, mid, idle at the 40/80/94% quantiles). The red is the four children of the newest split.
const Q_SIZE = 128, Q_ORIGIN: Pt = [8, 8], QK = 2, Q_SPLITS = 400, Q_LOOP = 16, Q_GROW = 12, Q_BACK = 13, Q_OFF = 12.5
interface Quads { x: Int16Array; y: Int16Array; size: Int16Array; mean: Float32Array; killed: Int32Array; rms: Float32Array; group: Uint8Array; tone: Int8Array; splits: number; cuts: number[] }
let quads: Quads | undefined
/** The split history, built once: integral images of v and v², a max-heap by RMS × area^¼ (ties: lower quad id). */
function quadTree(): Quads {
  if (quads) return quads
  const W = Q_SIZE + 1, S1 = new Float64Array(W * W), S2 = new Float64Array(W * W)
  for (let y = 0; y < Q_SIZE; y++) for (let x = 0; x < Q_SIZE; x++) {
    const v = portrait(Q_ORIGIN[0] + x, Q_ORIGIN[1] + y), i = (y + 1) * W + x + 1
    S1[i] = v + S1[i - 1] + S1[i - W] - S1[i - W - 1]; S2[i] = v * v + S2[i - 1] + S2[i - W] - S2[i - W - 1]
  }
  const box = (S: Float64Array, x: number, y: number, s: number) => S[(y + s) * W + x + s] - S[y * W + x + s] - S[(y + s) * W + x] + S[y * W + x]
  const max = 1 + 4 * Q_SPLITS
  const q: Quads = {
    x: new Int16Array(max), y: new Int16Array(max), size: new Int16Array(max), mean: new Float32Array(max),
    killed: new Int32Array(max).fill(0x7fffffff), rms: new Float32Array(max), group: new Uint8Array(max), tone: new Int8Array(max),
    splits: 0, cuts: [],
  }
  let n = 0
  const add = (x: number, y: number, s: number) => {
    const a = s * s, m = box(S1, x, y, s) / a
    q.x[n] = x; q.y[n] = y; q.size[n] = s; q.mean[n] = m; q.rms[n] = Math.sqrt(Math.max(0, box(S2, x, y, s) / a - m * m))
    q.group[n] = 4 * Math.log2(s / QK) + ((x / s) & 1) + 2 * ((y / s) & 1)
    return n++
  }
  const score = (i: number) => q.rms[i] * Math.sqrt(Math.sqrt(q.size[i] * q.size[i]))
  // binary max-heap of quad ids
  const heap: number[] = []
  const better = (a: number, b: number) => score(a) > score(b) || (score(a) === score(b) && a < b)
  const push = (i: number) => { heap.push(i); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (!better(heap[c], heap[p])) break; [heap[c], heap[p]] = [heap[p], heap[c]]; c = p } }
  const pop = () => {
    const top = heap[0], last = heap.pop()!
    if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let b = c; if (l < heap.length && better(heap[l], heap[b])) b = l; if (r < heap.length && better(heap[r], heap[b])) b = r; if (b === c) break; [heap[c], heap[b]] = [heap[b], heap[c]]; c = b } }
    return top
  }
  push(add(0, 0, Q_SIZE))
  while (q.splits < Q_SPLITS && heap.length) {
    const i = pop(), h = q.size[i] / 2
    q.killed[i] = q.splits
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const c = add(q.x[i] + dx * h, q.y[i] + dy * h, h); if (h > QK) push(c) }
    q.splits++
  }
  // tone bands: quartiles of the leaf luma at the full split count
  const leaf: number[] = []
  for (let i = 0; i < n; i++) if (q.killed[i] >= q.splits) leaf.push(q.mean[i])
  leaf.sort((a, b) => a - b)
  q.cuts = [.4, .8, .94].map(f => leaf[Math.floor(f * (leaf.length - 1))])
  const qt = [TONE.faint, TONE.faint, TONE.mid, TONE.idle]
  for (let i = 0; i < n; i++) { const m = q.mean[i]; q.tone[i] = qt[m < q.cuts[0] ? 0 : m < q.cuts[1] ? 1 : m < q.cuts[2] ? 2 : 3] }
  return (quads = q)
}
const Q_TONES: Tone[] = ['faint', 'faint', 'mid', 'idle']
const Q_SUB = latticeGrid(TILE, QK, Q_ORIGIN), Q_SIDE = Q_SIZE / QK
const qMainVal = new Float32Array(Q_SUB.cols * Q_SUB.rows), qMainTone = new Int8Array(Q_SUB.cols * Q_SUB.rows).fill(-1)
const qRedVal = new Float32Array(Q_SUB.cols * Q_SUB.rows), qGrp = new Uint8Array(Q_SUB.cols * Q_SUB.rows)
const qMainCells = { cols: Q_SUB.cols, rows: Q_SUB.rows, data: qMainVal, tones: qMainTone, groups: qGrp }
const qRedCells = { cols: Q_SUB.cols, rows: Q_SUB.rows, data: qRedVal, groups: qGrp }
let qBakedKey = ''
function fillQuadsCells(q: Quads, k: number, live: boolean, key: string): void {
  if (qBakedKey === key) return
  qBakedKey = key
  const subCols = Q_SUB.cols, nLo = live ? 4 * k - 3 : 1e9, nHi = live ? 4 * k : -1
  qMainVal.fill(0); qMainTone.fill(-1); qRedVal.fill(0); qGrp.fill(0)
  for (let i = 0; i <= 4 * k && i < q.x.length; i++) {
    if (q.killed[i] < k || q.size[i] === 0) continue
    const s = q.size[i], x0 = q.x[i] / QK, y0 = q.y[i] / QK, hs = s / QK, isNew = i >= nLo && i <= nHi, g = q.group[i], tn = q.tone[i]
    for (let y = y0; y < y0 + hs; y++) {
      const dst0 = y * subCols + x0, dst1 = dst0 + hs
      qGrp.fill(g, dst0, dst1)
      if (isNew) qRedVal.fill(1, dst0, dst1)
      else { qMainVal.fill(1, dst0, dst1); qMainTone.fill(tn, dst0, dst1) }
    }
  }
}
const qMemo = frameMemo()
/** Splits shown at t: they grow over 12 s, hold, then play back over the last 3 s, so the seam never cuts the face to one square. */
function quadsAt(t: number, splits: number): { k: number; live: boolean } {
  const p = mod(t + Q_OFF, Q_LOOP), grow = p < Q_BACK ? clamp(p / Q_GROW) : 1 - (p - Q_BACK) / (Q_LOOP - Q_BACK)
  return { k: Math.max(1, Math.round(splits * grow * grow)), live: grow < 1 }
}
export const sqQuads: WidgetPreset = {
  id: 'sq-quads', name: 'Quads', label: 'QUADS', ...tile, inset: 'dark',
  credit: { by: ['Michael Fogleman'], title: 'Quads', source: 'https://www.michaelfogleman.com/projects/quads/', note: 'split the worst quad, again and again' },
  layers: ctx => {
    const q = quadTree(), { k, live } = quadsAt(ctx.t, q.splits), key = `${k}:${live ? 1 : 0}`
    return qMemo(key, () => {
      const side = Q_SIDE, nLo = live ? 4 * k - 3 : 1e9, nHi = live ? 4 * k : -1
      let err = 0
      for (let i = 0; i <= 4 * k && i < q.x.length; i++) if (q.killed[i] >= k && q.size[i]) err += q.rms[i] * q.size[i] * q.size[i]
      let idCache: Int16Array | undefined
      const idAt = (c: number, r: number) => {
        if (!idCache) {
          idCache = new Int16Array(side * side).fill(-1)
          for (let i = 0; i <= 4 * k && i < q.x.length; i++) {
            if (q.killed[i] < k || q.size[i] === 0) continue
            const x0 = q.x[i] / QK, y0 = q.y[i] / QK, s = q.size[i] / QK
            for (let y = y0; y < y0 + s; y++) idCache.fill(i, y * side + x0, y * side + x0 + s)
          }
        }
        return idCache[r * side + c]
      }
      const isNew = (i: number) => i >= nLo && i <= nHi
      const band = (m: number) => (m < q.cuts[0] ? 0 : m < q.cuts[1] ? 1 : m < q.cuts[2] ? 2 : 3)
      const group = (c: number, r: number) => q.group[idAt(c, r)]
      const mainLayer = cells(QK, Q_ORIGIN, side, side, (c, r) => (idAt(c, r) >= 0 && !isNew(idAt(c, r)) ? 1 : 0), { toneOf: (c, r) => Q_TONES[band(q.mean[idAt(c, r)])], group, join: true })
      const redLayer = cells(QK, Q_ORIGIN, side, side, (c, r) => (isNew(idAt(c, r)) ? 1 : 0), { tone: 'active', group, join: { accent: true } })
      Object.defineProperty(mainLayer.field, 'cells', { get: () => { fillQuadsCells(q, k, live, key); return qMainCells } })
      Object.defineProperty(redLayer.field, 'cells', { get: () => { fillQuadsCells(q, k, live, key); return qRedCells } })
      return [
        cite('FOGLEMAN 2012'),
        mainLayer,
        redLayer,
        layer(T.text(`SQUARES ${thousands(1 + 3 * k).padStart(5, " ")}`, 0, FOOT), "idle"),
        layer(T.text(`RMS ${(err / (Q_SIZE * Q_SIZE)).toFixed(3).slice(1)}`, 143, FOOT, { align: 'right' }), 'mid'),
      ]
    })
  },
}

// ── 04 LCD ─ four shades ──────────────────────────────────────────────────────────────────────────────
// Thesis: "Four shades, 160 × 144 in spirit." A 72 × 64 four-shade LCD on a 2× lattice: every pixel is a square
// at one size (the gutter is the LCD grid), and the shade is the tone: off pixels small and faint (the LCD grid), lit pixels faint, mid, idle, value.
// HH:MM in the 5 × 7 font scaled 3× in LCD pixels, the date under it, a walker with a two-frame cycle over a
// parallax strip (far hills, near ground). The colon is the red, at 1 Hz.
const LK = 2, L_ORIGIN: Pt = [0, 12], LW = 72, LH = 64
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
/** The walker, 16 × 16, two frames ('#' value, '+' mid, '.' unlit). */
const WALKER = [[
  '.....####.......', '....######......', '....##+#+#......', '....######......', '.....####.......', '......##........',
  '....######......', '...########.....', '...#.####.#.....', '...#.####.#.....', '.....####.......', '.....#..#.......',
  '....##..##......', '....#....#......', '...##....##.....', '................',
], [
  '.....####.......', '....######......', '....##+#+#......', '....######......', '.....####.......', '......##........',
  '....######......', '...########.....', '..#..####..#....', '.....####.......', '.....####.......', '......##........',
  '......##........', '.....#.#........', '.....#..#.......', '................',
]]
const SHADE: Tone[] = ['faint', 'faint', 'mid', 'idle', 'value']
/** LCD rows: the date (7 px) from row 27, then the sky with one empty row between (clouds are 2 px tall). */
const [LCD_DATE, LCD_SKY] = stack(27, [7, 2])
/** The LCD's shade per pixel (0 unlit … 4 value) at t, the colon's phase and its pixels. */
function lcdFrame(t: number): { px: Uint8Array; colon: boolean; dots: Set<number>; text: string } {
  const px = new Uint8Array(LW * LH), set = (x: number, y: number, s: number) => { if (x >= 0 && y >= 0 && x < LW && y < LH) px[y * LW + x] = s }
  // sky: two clouds drifting left (mid)
  for (const [cx, cy, w, speed] of [[20, Math.max(37, LCD_SKY + 1), 9, 1.5], [58, Math.max(35, LCD_SKY + 1), 7, 1]]) {
    const x0 = Math.round(mod(cx - t * speed, LW + 20) - 10)
    for (let x = 0; x < w; x++) { set(x0 + x, cy, 2); if (x > 1 && x < w - 2) set(x0 + x, cy - 1, 2) }
  }
  // far hills (mid), scrolling at a third of the ground speed
  const run = t * 6
  for (let x = 0; x < LW; x++) {
    const u = x + run / 3, top = 49 - Math.round(3 + 2.5 * tsin(u * .11) + 1.5 * tsin(u * .27 + 1))
    for (let y = top; y < 54; y++) set(x, y, 1)
  }
  // near ground: a lit lip (idle), then a scrolling dither (idle / mid)
  for (let x = 0; x < LW; x++) {
    const u = Math.floor(x + run)
    set(x, 54, 2)
    for (let y = 55; y < LH; y++) set(x, y, (u + y) % 4 === 0 ? 1 : 0)
  }
  // the walker, two frames at 4 Hz
  const frame = WALKER[Math.floor(t * 4) & 1]
  frame.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') set(10 + x, 38 + y, ch === '#' ? 4 : 2) }))
  // HH:MM, 3× in LCD pixels; the colon goes in its own (red) layer
  const now = new Date(), hh = String(now.getHours()).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0')
  const digit = (ch: string, x0: number) => glyph(ch).forEach((row, gy) => row.forEach((on, gx) => { if (on) for (let i = 0; i < 9; i++) set(x0 + gx * 3 + (i % 3), 3 + gy * 3 + Math.floor(i / 3), 4) }))
  digit(hh[0], 1); digit(hh[1], 18); digit(mm[0], 38); digit(mm[1], 55)
  // the date under the clock (1×, idle)
  const date = `${DAYS[now.getDay()]} ${String(now.getDate()).padStart(2, '0')} ${MONTHS[now.getMonth()]}`, dx0 = Math.round((LW - date.length * 6 + 1) / 2)
  ;[...date].forEach((ch, k) => glyph(ch).forEach((row, gy) => row.forEach((on, gx) => { if (on) set(dx0 + k * 6 + gx, LCD_DATE + gy, 2) })))
  const colon = (Math.floor(t) & 1) === 0
  const dots = new Set([[34, 9], [35, 9], [34, 10], [35, 10], [34, 17], [35, 17], [34, 18], [35, 18]].map(([x, y]) => y * LW + x))
  return { px, colon, dots, text: `${hh}:${mm} ${date}` }
}
export const sqGameboy: WidgetPreset = {
  id: 'sq-gameboy', name: 'LCD', label: 'LCD', ...tile, clock: true,
  credit: { by: ['Nintendo R&D1'], title: 'Game Boy (DMG-01, 1989)', source: 'https://en.wikipedia.org/wiki/Game_Boy', note: 'the four-shade LCD this mimics' },
  layers: ctx => {
    const { px, colon, dots, text } = lcdFrame(ctx.t)
    // the time and date are LCD pixels, not text: name them for describe()
    const lcd = cells(LK, L_ORIGIN, LW, LH, (c, r) => (colon && dots.has(r * LW + c) ? 0 : px[r * LW + c] ? 1 : .25), { toneOf: (c, r) => SHADE[px[r * LW + c]] })
    lcd.field.text = text
    return [
      cite('DMG-01 1989'),
      lcd,
      ...(colon ? [cells(LK, L_ORIGIN, LW, LH, (c, r) => (dots.has(r * LW + c) ? 1 : 0), { tone: 'active' })] : []),
    ]
  },
}

// ── 05 TELETEXT ─ sextants, contiguous and separated ─────────────────────────────────────────────────
// Thesis: "Six cells per character: block graphics fuse where they touch." A 24 × 16 page of 6 × 9-cell characters
// (the 5 × 7 font on the card grid, dot-aligned) over the whole card. Mosaics are sextants on a 3 × 3 sub-cell lattice:
// the banner is contiguous (sub-cells joined, so blocks fuse across characters as on an SAA5050), the weather map
// separated (spaced squares, the gutter shows). Backgrounds are joined panels a level down. The header is the label
// row: the page number and the clock, whose seconds are the red.
const TT_COLS = 24, TT_ROWS = 16, TT_CELL: Pt = [6, 9]
const TT_INDEX: [string, string][] = [['NEWS', '101'], ['SPORT', '102'], ['WEATHER', '103'], ['STACK', '104'], ['QUADS', '105'], ['LCD', '106'], ['LINES', '107']]
const TT_SUBS = ['SIX CELLS A CHARACTER', 'BLOCKS FUSE ON CONTACT', 'SEPARATED: GROUT SHOWS', 'ONE RED: THE SECONDS']
/** The weather map: an island on 22 × 21 sub-cells (land 1, sea 0), from two blobs and a ragged hash coast. */
const TT_LW = 22, TT_LH = 21
let ttIsland: Uint8Array | undefined
const ttLand = (x: number, y: number) => {
  if (!ttIsland) {
    const raw = (x: number, y: number) => {
      const a = ((x - 10) / 6.5) ** 2 + ((y - 7) / 5.5) ** 2, b = ((x - 12) / 5) ** 2 + ((y - 15) / 5.5) ** 2
      return x >= 0 && y >= 0 && x < TT_LW && y < TT_LH && Math.min(a, b) + .25 * (hash01(x, y, 17) - .5) < 1
    }
    // the coast keeps only cells with two land neighbours, so no single square sticks out of it
    ttIsland = new Uint8Array(TT_LW * TT_LH)
    for (let j = 0; j < TT_LW; j++) for (let i = 0; i < TT_LH; i++) {
      const n = [raw(j - 1, i), raw(j + 1, i), raw(j, i - 1), raw(j, i + 1)].filter(Boolean).length
      ttIsland[i * TT_LW + j] = raw(j, i) && n >= 2 ? 1 : 0
    }
  }
  return x >= 0 && y >= 0 && x < TT_LW && y < TT_LH && ttIsland[y * TT_LW + x] === 1
}
/** The banner's Q and R with their diagonal strokes stepped, so every contiguous sextant stays joined to its letter. */
const TT_BANNER: Record<string, string[]> = {
  Q: ['01110', '10001', '10001', '10001', '10101', '10110', '01111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10110', '10011'],
}
const bannerPx = (ch: string, x: number, y: number) => (TT_BANNER[ch] ? TT_BANNER[ch][y][x] === '1' : !!glyph(ch)[y]?.[x])
/** A 2 × 3 sextant from a sub-cell predicate at character (c, r). */
let ttCache: { key: string; layers: Layer[] } | undefined
const sext = (c: number, r: number, on: (x: number, y: number) => boolean) => { let b = 0; for (let i = 0; i < 6; i++) if (on(c * 2 + (i & 1), r * 3 + (i >> 1))) b |= 1 << i; return b }
export const sqTeletext: WidgetPreset = {
  id: 'sq-teletext', name: 'Teletext', label: 'TELETEXT', ...tile, clock: true,
  credit: { by: ['John Adams'], title: 'Teletext', source: 'https://en.wikipedia.org/wiki/Teletext', note: 'the page format and its block graphics' },
  layers: ctx => {
    // the page changes with the clock's second, the subtitle and the rain front (half a sub-cell at a time): one cached build
    const t = ctx.t, now = new Date(), front = Math.floor(mod(t * 1.5 + 10, 34) * 2) / 2 - 8, sub = Math.floor(mod(t, 4 * TT_SUBS.length) / 4)
    const key = `${now.getHours()}:${now.getMinutes()}:${now.getSeconds()}|${sub}|${front}`
    if (ttCache?.key === key) return ttCache.layers
    const page: (TtCell | null)[][] = Array.from({ length: TT_ROWS }, () => new Array<TtCell | null>(TT_COLS).fill(null))
    const put = (s: string, c: number, r: number, fg: Tone, bg?: Tone) => [...s].forEach((ch, i) => { if (c + i < TT_COLS) page[r][c + i] = { ch, fg, ...(bg ? { bg } : {}) } })
    // header (row 0 is the label row: TELETEXT is the card chrome): page number, HH:MM, and the seconds in red
    const two = (n: number) => String(n).padStart(2, '0')
    put('P100', 10, 0, 'mid'); put(`${two(now.getHours())}:${two(now.getMinutes())}:`, 16, 0, 'idle'); put(two(now.getSeconds()), 22, 0, 'active')
    // banner: SQUARES in contiguous sextants (the 5 × 7 font, one sub-cell per font pixel) on a joined panel
    const word = 'SQUARES', bx = Math.floor((TT_COLS * 2 - (word.length * 6 - 1)) / 2), by = 1
    const ink = (x: number, y: number) => { const gx = x - bx, gy = y - by, k = Math.floor(gx / 6); return gx >= 0 && gy >= 0 && gy < 7 && k < word.length && gx % 6 < 5 && bannerPx(word[k], gx % 6, gy) }
    for (let r = 1; r <= 3; r++) for (let c = 0; c < TT_COLS; c++) page[r][c] = { sextant: sext(c, r - 1, ink), fg: 'value', bg: 'faint' }
    put(' SQUARE CELLS SINCE 1974', 0, 4, 'idle')
    // a contiguous rule: the middle sub-row of every cell, one joined line with a clear sub-row above and below
    for (let c = 0; c < TT_COLS; c++) page[5][c] = { sextant: 12, fg: 'mid' }
    // index (left) and the weather map (right, separated graphics): land mid, a rain band (idle) drifting east
    TT_INDEX.forEach(([name, n], i) => { put(name, 0, 6 + i, 'idle'); put(n, 8, 6 + i, 'value') })
    for (let r = 0; r < 7; r++) for (let c = 0; c < 11; c++) {
      const land = (x: number, y: number) => ttLand(x, y), rain = (x: number, y: number) => ttLand(x, y) && Math.abs(x - front - y * .45) < 2.2
      const bits = sext(c, r, land), wet = sext(c, r, rain)
      if (wet) page[6 + r][13 + c] = { sextant: wet, fg: 'idle', sep: true }
      else if (bits) page[6 + r][13 + c] = { sextant: bits, fg: 'mid', sep: true }
    }
    // subtitles on a joined panel, one line every 4 s (a full line at t = 0)
    put(` ${TT_SUBS[sub].padEnd(22)} `, 0, 14, 'value', 'faint')
    // fastext: four links, brightest first (none in faint, so INDEX still reads on paper)
    put('NEWS', 0, 15, 'value'); put('SPORT', 6, 15, 'idle'); put('TV', 13, 15, 'mid'); put('INDEX', 19, 15, 'mid')
    const layers = teletextLayers(page, { grid: TILE, cols: TT_COLS, rows: TT_ROWS, origin: [0, 0], cell: TT_CELL, mode: 'contiguous', baseline: 0, moat: true })
    ttCache = { key, layers }
    return layers
  },
}

// ── 06 LINES ─ one stroke per line ───────────────────────────────────────────────────────────────────
// Thesis: "One stroke per line: the weight is the tone." The mirror portrait as a line screen of 36 lines on rect
// cells (1 × 3, `sizeAxis: 'y'`): each cell keeps its full width and takes the luma as its height, and the cells of a
// line join across levels, so every line is one continuous stroke whose weight steps with the value. Lines sway a
// cell at a time. Under it a solid-bar spectrum, each bar two joined cells wide with one empty cell between: the stroke weight of the line
// being scanned (normalised to its peak), 42 bars; the red is the bar at the peak.
const LN_ORIGIN: Pt = [8, 9], LN_W = 128, LN_LINES = 36, LN_K: Pt = [1, 3], SP_ORIGIN: Pt = [8, 118], SP_BARS = 42, SP_H = 13
let lnLuma: Float64Array | undefined
/**
 * Each line's stroke levels: the portrait luma at the line's centre row, quantized, with every one-cell run merged into
 * the run on its left, so a line never dips or bumps for a single cell and no one-cell stub floats between strokes.
 */
function lineLevels(): Float64Array {
  if (lnLuma) return lnLuma
  const steps = squareStyle.quantizeSteps!, L = Float64Array.from({ length: LN_W * LN_LINES }, (_, i) => quantize(portrait(LN_ORIGIN[0] + (i % LN_W), LN_ORIGIN[1] + Math.floor(i / LN_W) * LN_K[1] + 1), steps))
  for (let r = 0; r < LN_LINES; r++) {
    const row = L.subarray(r * LN_W, (r + 1) * LN_W)
    for (let c = 0; c < LN_W; c++) {
      const single = (c === 0 || row[c - 1] !== row[c]) && (c === LN_W - 1 || row[c + 1] !== row[c])
      if (single) row[c] = c > 0 ? row[c - 1] : row[c + 1]
    }
  }
  return (lnLuma = L)
}
/** Stroke value of line `r` at column `c` (the cached line levels; a gentle whole-cell sway). */
const lineValue = (c: number, r: number, t: number) => {
  const L = lineLevels()
  const x = c - Math.round(1.6 * tsin(t * .9 + r * .42))
  return x < 0 || x >= LN_W ? 0 : L[r * LN_W + x]
}
export const sqLines: WidgetPreset = {
  id: 'sq-lines', name: 'Lines', label: 'LINES', ...tile, inset: 'dark',
  credit: { by: ['Georg Meisenbach'], title: 'Halftone', source: 'https://en.wikipedia.org/wiki/Halftone', note: 'the line screen of his 1882 patent' },
  layers: ctx => {
    const t = ctx.t, scan = Math.floor(mod(t * 3 + 14, LN_LINES))
    const lines = cells(LN_K, LN_ORIGIN, LN_W, LN_LINES, (c, r) => lineValue(c, r, t), { tone: 'idle', join: true, sizeAxis: 'y' })
    // spectrum: per bar, the mean stroke value of the scanned line over its 3 columns, as a height in rows
    const m = Array.from({ length: SP_BARS }, (_, b) => { let s = 0; for (let i = 0; i < 3; i++) s += quantize(lineValue(b * 3 + i, scan, t), squareStyle.quantizeSteps!); return s / 3 })
    const top = Math.max(1e-9, ...m), h = m.map(x => Math.round(x / top * SP_H))
    let peak = 0
    for (let b = 1; b < SP_BARS; b++) if (h[b] > h[peak]) peak = b
    const bar = (b: number, r: number) => h[b] > 0 && r >= SP_H - h[b]
    return [
      cite('MEISENBACH 1882'),
      lines,
      // each bar is two joined cells on a three-cell pitch: one empty cell between bars
      cells(1, SP_ORIGIN, SP_BARS * 3, SP_H, (c, r) => (c % 3 < 2 && Math.floor(c / 3) !== peak && bar(Math.floor(c / 3), r) ? .75 : 0), { tone: 'mid', join: true }),
      cells(1, SP_ORIGIN, SP_BARS * 3, SP_H, (c, r) => (c % 3 < 2 && Math.floor(c / 3) === peak && bar(peak, r) ? .75 : 0), { tone: 'active', join: { accent: true } }),
      layer(T.text(`LINE ${pad(scan + 1, 2)}/${LN_LINES}`, 0, FOOT), 'idle'),
      layer(T.text(`PEAK ${pad(peak + 1, 2)}`, 143, FOOT, { align: 'right' }), 'mid'),
    ]
  },
}

export const squaresBoard = [sqStack, sqQuads, sqGameboy, sqTeletext, sqLines, ...squaresPack, sqHat, sqAmmann, sqArctic, sqSandpile, sqAscii]
/** The board's sims and sizes, for the checks (`scripts/squares.ts`). */
export const squaresSources = { game, quadTree, quadsAt, lineLevels, TT_BANNER, LINES: { w: LN_W, lines: LN_LINES }, TETRIS: { w: TW, h: TH, k: TK, origin: T_ORIGIN }, QUADS: { size: Q_SIZE, k: QK, origin: Q_ORIGIN, splits: Q_SPLITS } }
