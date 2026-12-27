/**
 * Three type-specimen layouts (anatomy, four styles, specimen sheet) drawn from the engine's own glyph data, with the
 * unlit dots shown like a real card. Writes <dir>/type-a.html, type-b.html, type-c.html for chart-shot.ts.
 * Usage: pnpm exec tsx scripts/moodboard/type-variants.ts <dir>
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bitmapFont, GLYPH_ADVANCE } from '../../src/engine/fields/bitmapFont'
import { heroRows, type HeroFace } from '../../src/engine/fields/heroFaces'

const BG = '#0b0c0e', DOT = '#f2f2f2', OFF = '#1d2024', RED = '#ff3b30', MUTED = '#8a8f98'
type Bits = boolean[][]
const fromRows = (rows: string[]): Bits => rows.map(r => [...r].map(c => c === '#'))
/** A 5×7 string as one bitmap, glyphs one dot apart. */
function small(s: string): Bits {
  const out: Bits = Array.from({ length: 7 }, () => [])
  ;[...s].forEach((ch, i) => {
    const g = bitmapFont[ch] ?? Array.from({ length: 7 }, () => Array(5).fill(false))
    g.forEach((row, y) => { out[y].push(...row, ...(i < s.length - 1 ? Array(GLYPH_ADVANCE - 5).fill(false) : [])) })
  })
  return out
}
const hero = (face: HeroFace, s: string) => fromRows(heroRows(face, s))

class Svg {
  body = ''
  /** Bitmap at (x, y), `pitch` px per dot; unlit dots drawn dim when `ghost`. `pad` adds a ring of unlit dots. */
  bits(b: Bits, x: number, y: number, pitch: number, o: { on?: string; ghost?: boolean; pad?: number; r?: number } = {}) {
    const pad = o.pad ?? 0, r = pitch * (o.r ?? .4), w = b[0].length
    for (let gy = -pad; gy < b.length + pad; gy++) for (let gx = -pad; gx < w + pad; gx++) {
      const lit = !!b[gy]?.[gx]
      if (!lit && !o.ghost) continue
      this.body += `<circle cx="${(x + (gx + .5) * pitch).toFixed(1)}" cy="${(y + (gy + .5) * pitch).toFixed(1)}" r="${r.toFixed(2)}" fill="${lit ? o.on ?? DOT : OFF}"/>`
    }
    return { w: w * pitch, h: b.length * pitch }
  }
  text(x: number, y: number, s: string, o: { fill?: string; size?: number; anchor?: string; weight?: number } = {}) {
    this.body += `<text x="${x}" y="${y}" fill="${o.fill ?? MUTED}" font-size="${o.size ?? 22}" font-weight="${o.weight ?? 500}" text-anchor="${o.anchor ?? 'start'}">${s}</text>`
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke = MUTED) {
    this.body += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="2"/>`
  }
  html = () => `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:${BG}}
text{font-family:"Segoe UI",system-ui,sans-serif;letter-spacing:.18em}</style>
<svg width="1600" height="900" viewBox="0 0 1600 900" xmlns="http://www.w3.org/2000/svg">${this.body}</svg>`
}

// A · anatomy: KAI blown up on its own grid, measured; the alphabet small beside it
function anatomy() {
  const s = new Svg(), P = 40, X = 130, Y = 280
  s.text(100, 110, 'MATRIX · HOW SMALL A LETTER CAN GO')
  s.bits(small('KAI'), X, Y, P, { on: RED, ghost: true, r: .38 })
  s.text(X + 5.5 * P, Y + 7 * P + 40, '↑ 1 DOT GAP', { anchor: 'middle', size: 18 })
  // 5 across the K, 7 down its side
  s.line(X + 4, Y - 30, X + 5 * P - 4, Y - 30); s.line(X + 4, Y - 38, X + 4, Y - 22); s.line(X + 5 * P - 4, Y - 38, X + 5 * P - 4, Y - 22)
  s.text(X + 2.5 * P, Y - 48, '5', { fill: DOT, size: 30, anchor: 'middle' })
  s.line(X - 30, Y + 4, X - 30, Y + 7 * P - 4); s.line(X - 38, Y + 4, X - 22, Y + 4); s.line(X - 38, Y + 7 * P - 4, X - 22, Y + 7 * P - 4)
  s.text(X - 52, Y + 3.5 * P + 10, '7', { fill: DOT, size: 30, anchor: 'middle' })
  s.text(X, Y + 7 * P + 110, '5 DOTS WIDE, 7 DOTS TALL, EVERY LETTER', { fill: DOT })
  s.text(X, Y + 7 * P + 148, 'THE RED ROW ON THE HIGH SCORE CARD')
  const AX = 960, AP = 7.5, AY = Y + 20
  ;['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', '0123456789'].forEach((row, i) => s.bits(small(row), AX, AY + i * 95, AP, { ghost: true }))
  s.text(AX, AY + 3 * 95 + 30, 'THE WHOLE SET, A TO Z AND 0 TO 9')
  return s.html()
}

// B · one score, four styles, same height
function fourStyles() {
  const s = new Svg()
  s.text(100, 110, 'MATRIX · ONE SCORE, FOUR STYLES')
  const cells: [Bits, number, string, string?][] = [
    [small('12800'), 18, 'SMALL FONT · BIGGER DOTS'],
    [hero('twin', '12800'), 9, 'TWIN · TWO-DOT STROKE'],
    [hero('fine', '12800'), 9, 'FINE · ONE-DOT STROKE'],
    [hero('condensed', '12800'), 9, 'CONDENSED · THE ONE ON THE CARD', RED],
  ]
  cells.forEach(([b, p, name, on], i) => {
    const cx = 420 + (i % 2) * 760, w = (b[0].length + 2) * p, x = cx - w / 2, y = 270 + Math.floor(i / 2) * 310
    s.bits(b, x + p, y, p, { ghost: true, pad: 1, on })
    s.text(cx, y + 126 + 75, name, { fill: on ?? MUTED, anchor: 'middle' })
  })
  return s.html()
}

// C · specimen sheet: every glyph in its own lit-and-unlit cell
function sheet() {
  const s = new Svg(), P = 13, TW = 5 * P, TH = 7 * P, GX = 38, GY = 50, X = (1600 - (13 * (5 * 13 + 38) - 38)) / 2, Y = 190
  s.text(X, 110, 'MATRIX · THE DOT ALPHABET')
  const chars = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']
  chars.forEach((ch, i) => {
    const x = X + (i % 13) * (TW + GX), y = Y + Math.floor(i / 13) * (TH + GY)
    s.bits(bitmapFont[ch], x, y, P, { ghost: true })
  })
  const by = Y + 3 * (TH + GY) + 10
  s.text(X, by, '36 GLYPHS · 5×7 · 35 DOTS EACH')
  const HX = X, HY = by + 60, HP = 5.5
  const faces: HeroFace[] = ['twin', 'fine', 'condensed']
  let x = HX
  faces.forEach(f => { const { w } = s.bits(hero(f, '480'), x, HY, HP, { ghost: true }); s.text(x, HY + 14 * HP + 40, f.toUpperCase()); x += w + 110 })
  s.text(x + 10, HY + 50, 'BIG NUMBERS, 14 DOTS TALL,', { fill: DOT }); s.text(x + 10, HY + 86, 'THREE STYLES DRAWN BY HAND', { fill: DOT })
  return s.html()
}

const dir = process.argv[2]
for (const [n, f] of [['a', anatomy], ['b', fourStyles], ['c', sheet]] as const) writeFileSync(join(dir, `type-${n}.html`), f())
console.log('wrote type-a/b/c.html to', dir)
