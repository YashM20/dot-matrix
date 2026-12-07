/**
 * PHYSICS 03 FLAG (#535): the print on the cloth. "480" in a hand-made 6 × 11 face with two-dot strokes, one
 * bitmap pixel per cloth point, so each stroke is a pair of the cloth's own coarse dots and a fold bends a letter
 * without breaking it. The 5 × 7 font's one-dot strokes came apart on every fold at 390.
 */
const rows = (s: string) => s.trim().split(/\s+/)
const FACE: Record<string, string[]> = {
  4: rows('##..## ##..## ##..## ##..## ##..## ###### ###### ....## ....## ....## ....##'),
  8: rows('.####. ###### ##..## ##..## ###### .####. ###### ##..## ##..## ###### .####.'),
  0: rows('.####. ###### ##..## ##..## ##..## ##..## ##..## ##..## ##..## ###### .####.'),
}
export const PRINT_W = 6, PRINT_H = 11, PRINT_GAP = 1

/** A `cols` × `rows` mask of the cloth points the word covers, centred on the cloth. */
export function flagPrint(word: string, cols: number, rows: number): Uint8Array {
  const out = new Uint8Array(cols * rows), w = word.length * (PRINT_W + PRINT_GAP) - PRINT_GAP
  const x0 = Math.floor((cols - w) / 2), y0 = Math.floor((rows - PRINT_H) / 2)
  ;[...word].forEach((ch, ci) => FACE[ch]?.forEach((row, gy) => [...row].forEach((on, gx) => {
    const x = x0 + ci * (PRINT_W + PRINT_GAP) + gx, y = y0 + gy
    if (on === '#' && x >= 0 && x < cols && y >= 0 && y < rows) out[y * cols + x] = 1
  })))
  return out
}
