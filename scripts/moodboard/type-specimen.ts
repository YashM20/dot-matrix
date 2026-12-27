/**
 * Writes an HTML type specimen (the 5×7 alphabet + the three hero numeral faces) drawn from the engine's own glyph
 * data, for chart-shot.ts to render. Usage: pnpm exec tsx scripts/moodboard/type-specimen.ts <out.html>
 */
import { writeFileSync } from 'node:fs'
import { bitmapFont, GLYPH_ADVANCE } from '../../src/engine/fields/bitmapFont'
import { heroRows, type HeroFace } from '../../src/engine/fields/heroFaces'

const BG = '#0b0c0e', DOT = '#f2f2f2', RED = '#ff3b30', MUTED = '#8a8f98'
let dots = ''
const dot = (cx: number, cy: number, r: number, fill = DOT) => { dots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}"/>` }
const label = (x: number, y: number, s: string, fill = MUTED) => { dots += `<text x="${x}" y="${y}" fill="${fill}">${s}</text>` }

/** A 5×7 line at (x, y), `pitch` px per dot; chars listed in `red` get the accent. */
function small(x: number, y: number, s: string, pitch: number, red = '') {
  [...s].forEach((ch, i) => bitmapFont[ch]?.forEach((row, ry) => row.forEach((on, rx) => {
    if (on) dot(x + (i * GLYPH_ADVANCE + rx + .5) * pitch, y + (ry + .5) * pitch, pitch * .4, red.includes(ch) ? RED : DOT)
  })))
}
function hero(x: number, y: number, face: HeroFace, s: string, pitch: number) {
  heroRows(face, s).forEach((row, ry) => [...row].forEach((b, rx) => { if (b === '#') dot(x + (rx + .5) * pitch, y + (ry + .5) * pitch, pitch * .4) }))
}

label(100, 110, 'MATRIX · THE DOT FONTS')
label(100, 230, '5×7 · LETTERS AND NUMBERS · 7 DOTS TALL')
small(100, 270, 'ABCDEFGHIJKLM', 9)
small(100, 370, 'NOPQRSTUVWXYZ', 9)
small(100, 470, '0123456789', 9)
small(100, 620, 'ACE ZAP', 9)
label(100, 600, 'THE HIGH SCORE INITIALS')
small(100 + 8 * GLYPH_ADVANCE * 9, 620, 'KAI', 9, 'KAI')

const faces: [HeroFace, string][] = [['twin', 'TWIN · TWO-DOT STROKE'], ['fine', 'FINE · ONE-DOT STROKE'], ['condensed', 'CONDENSED · THE 12800 ON THE SCORE CARD']]
faces.forEach(([face, name], i) => {
  const y = 230 + i * 190
  label(880, y, name)
  hero(880, y + 40, face, '0123456789', 5)
})
label(880, 800, 'BIG NUMBERS · 14 DOTS TALL · DRAWN BY HAND')

const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:${BG}}
text{font:500 22px/1 "Segoe UI",system-ui,sans-serif;letter-spacing:.18em}</style>
<svg width="1600" height="900" viewBox="0 0 1600 900" xmlns="http://www.w3.org/2000/svg">${dots}</svg>`
writeFileSync(process.argv[2], html)
console.log('wrote', process.argv[2])
