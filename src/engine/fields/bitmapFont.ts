import type { Field } from '../types'
const rows = (data: string[]) => data.map(row => [...row].map(bit => bit === '1'))
// 5×7 hand-authored glyph set — the typography system of Dot/480. Upper-case only; lower-case is folded up.
const glyphs: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00010', '11100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'], D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'], H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'], J: ['00001', '00001', '00001', '00001', '10001', '10001', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'], V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'], X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'], Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00000', '00000', '00000', '00100', '00000'], '.': ['00000', '00000', '00000', '00000', '00000', '00000', '00100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'], "'": ['00100', '00100', '00000', '00000', '00000', '00000', '00000'],
  '%': ['10000', '00001', '00010', '00100', '01000', '10000', '00001'], '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '—': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'], '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'], '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '/': ['00001', '00010', '00100', '01000', '10000', '00000', '00000'], '\\': ['10000', '01000', '00100', '00010', '00001', '00000', '00000'],
  '°': ['01100', '10010', '10010', '01100', '00000', '00000', '00000'], '→': ['00000', '00100', '00010', '11111', '00010', '00100', '00000'],
  '←': ['00000', '00100', '01000', '11111', '01000', '00100', '00000'], '↑': ['00100', '01110', '10101', '00100', '00100', '00100', '00100'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'], '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'], ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'], '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'], '*': ['00000', '10101', '01010', '00100', '01010', '10101', '00000'],
  '<': ['00010', '00100', '01000', '10000', '01000', '00100', '00010'], '>': ['01000', '00100', '00010', '00001', '00010', '00100', '01000'],
  '…': ['00000', '00000', '00000', '00000', '00000', '00000', '10101'], '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
  '▶': ['10000', '11000', '11100', '11110', '11100', '11000', '10000'], '■': ['00000', '11111', '11111', '11111', '11111', '11111', '00000'],
  '●': ['00000', '01110', '11111', '11111', '11111', '01110', '00000'], '○': ['00000', '01110', '10001', '10001', '10001', '01110', '00000'],
  '✓': ['00000', '00001', '00010', '10100', '01000', '00000', '00000'], '♥': ['01010', '11111', '11111', '11111', '01110', '00100', '00000'],
  '♡': ['01010', '10101', '10001', '10001', '01010', '00100', '00000'], '◐': ['01110', '11001', '11001', '11001', '11001', '01110', '00000'],
  // #412: `"` is two `'`, `;` is the colon's top dot over the comma, brackets share the parens' width, `|` runs the full
  // height, and `@` is the ASCII card's (squares/ascii.ts), so the site has one `@`
  '"': ['01010', '01010', '00000', '00000', '00000', '00000', '00000'], ';': ['00000', '00100', '00000', '00000', '01100', '00100', '01000'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'], ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'], '@': ['01110', '10001', '10111', '10101', '10111', '10000', '01111'],
}
// decoded lazily per glyph on first read so cold loads don't allocate ~560 arrays at module evaluation (#794);
// keeps Object.prototype and prototype-chain miss traps (scripts/verify/glyphs.ts) and Object.hasOwn intact
const decoded: Record<string, boolean[][]> = Object.create(null)
const decode = (k: string) => decoded[k] ?? (decoded[k] = rows(glyphs[k]))
export const bitmapFont: Record<string, boolean[][]> = new Proxy<Record<string, boolean[][]>>({}, {
  get(t, k, r) { return typeof k === 'string' && Object.hasOwn(glyphs, k) ? decode(k) : Reflect.get(t, k, r) },
  has(t, k) { return (typeof k === 'string' && Object.hasOwn(glyphs, k)) || Reflect.has(t, k) },
  ownKeys() { return Object.keys(glyphs) },
  getOwnPropertyDescriptor(t, k) {
    return typeof k === 'string' && Object.hasOwn(glyphs, k)
      ? { configurable: true, enumerable: true, writable: true, value: decode(k) }
      : Reflect.getOwnPropertyDescriptor(t, k)
  },
})
/**
 * The dense forms of `%` and `*` (2×2 rings, a full 5-dot cross) for density ramps that pick glyphs by ink, ASCII art
 * and the pond's TYPE look: there more ink is the point. Text uses the light forms above.
 */
export const RAMP_GLYPHS: Record<'%' | '*', string[]> = {
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'], '*': ['00000', '10101', '01110', '11111', '01110', '10101', '00000'],
}

export const GLYPH_W = 5, GLYPH_H = 7, GLYPH_ADVANCE = 6
export interface TextOptions {
  /** Font pixel → dots. A pair scales x and y independently (tall display numerals use [2,3]). */
  scale?: number | [number, number]
  /**
   * Display weight: each glyph is upscaled 2× with Scale2x, so strokes are two dots thick and
   * diagonals/curves step one dot at a time (the reference hero numerals). Glyphs become 10×14.
   * Hero text (`bigText`) only keeps it from a lattice of 1.5 up; below that it draws the plain glyph at twice the lattice.
   */
  smooth?: boolean
}
/** Glyph box and advance in font pixels for a weight. */
export const glyphMetrics = (opts: TextOptions = {}) => (opts.smooth ? { w: 10, h: 14, advance: 12 } : { w: GLYPH_W, h: GLYPH_H, advance: GLYPH_ADVANCE })
/** Width in font pixels of a string (glyphs + gaps, no trailing gap). */
export const textWidth = (str: string, opts: TextOptions = {}) => { const m = glyphMetrics(opts); return Math.max(1, [...str].length * m.advance - (m.advance - m.w)) }
export const hasGlyph = (ch: string) => ch.toUpperCase() in bitmapFont

/** Scale2x (EPX): 2× upscale that rounds diagonals instead of doubling their stairs. */
export function scale2x(bits: boolean[][]): boolean[][] {
  const h = bits.length, w = bits[0]?.length ?? 0, at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? bits[y][x] : false)
  const out = Array.from({ length: h * 2 }, () => new Array<boolean>(w * 2).fill(false))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), c = at(x - 1, y), d = at(x, y + 1)
    out[y * 2][x * 2] = c === a && c !== d && a !== b ? a : p
    out[y * 2][x * 2 + 1] = a === b && a !== c && b !== d ? b : p
    out[y * 2 + 1][x * 2] = d === c && d !== b && c !== a ? c : p
    out[y * 2 + 1][x * 2 + 1] = b === d && b !== a && d !== c ? d : p
  }
  return out
}
const smoothCache = new Map<string, boolean[][]>()
export function glyph(ch: string, opts: TextOptions = {}): boolean[][] {
  const base = bitmapFont[ch.toUpperCase()] ?? bitmapFont[' ']
  if (!opts.smooth) return base
  let g = smoothCache.get(ch); if (!g) { g = scale2x(base); smoothCache.set(ch, g) }
  return g
}

/**
 * Text as a field over a box that is exactly `textWidth(str)×glyph height` font pixels (times scale).
 * Sample it with the layout helper `textAt()` so one font pixel lands on `scale` whole dots;
 * sampling it into a box of any other size resamples the glyphs and breaks the pixel grid.
 */
export function textField(str: string, opts: TextOptions = {}): Field {
  const chars = [...str]; const m = glyphMetrics(opts), width = textWidth(str, opts)
  const glyphs = chars.map(ch => glyph(ch, opts))
  return (u, v) => {
    const x = Math.min(width - 1, Math.floor(u * width)), y = Math.min(m.h - 1, Math.floor(v * m.h))
    const g = glyphs[Math.floor(x / m.advance)]
    return g?.[y]?.[x % m.advance] ? 1 : 0
  }
}
