/**
 * The bars' plain parts (./bars.tsx), kept out of the components so a Node check can read them (#794).
 */

/** The phone layout, as src/site/mobile/phone.css writes it. There the top bar's view tabs, DISPLAY, THEME and the
 * dock's slot are `display: none` (phone.css, hero.css); everywhere else the place name, search and the tab bar are. */
export const PHONE_BARS = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)'

/** One round dot of a 5×5 glyph as a path: its cell's centre, radius `r`, two half arcs. */
const dotPath = (i: number, r: number) => {
  const x = i % 5 + .5, y = Math.floor(i / 5) + .5
  return `M${+(x - r).toFixed(2)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}
const glyphPaths = new Map<string, readonly [on: string, off: string]>()
/** A glyph's dots ('1' = a lit dot, whitespace ignored) as two paths, the lit ones (r .36) and the dim ones (r .14),
 * built once per glyph. */
export function glyphOf(rows: string): readonly [on: string, off: string] {
  let p = glyphPaths.get(rows)
  if (!p) {
    const cells = [...rows.replace(/\s/g, '')]
    p = [cells.map((c, i) => c === '1' ? dotPath(i, .36) : '').join(''), cells.map((c, i) => c === '1' ? '' : dotPath(i, .14)).join('')]
    glyphPaths.set(rows, p)
  }
  return p
}
