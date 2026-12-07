/**
 * DOM elements the SVG cards of a board put on the page (issue #578: a theme change restyles every element, and the
 * dots were one `<use>` each). Renders each card the way DotCanvas picks SVG (static, at most 2000 visible dots) at
 * t = 0 and counts the tags in the markup; a `<use>` also counts its shadow copy.
 *
 *   pnpm exec tsx scripts/svg-elements.ts            # every board, sorted by elements
 *   pnpm exec tsx scripts/svg-elements.ts components # one board
 */
import { renderSVG } from '../src/engine/renderer/svgRenderer'
import { boards } from '../src/widgets'
import { pitchOf, sampleCard, visible } from './lib/cards'
import { freezeWallClock } from './lib/freeze'

freezeWallClock()
const only = process.argv[2]
/** Elements in one markup string: tags, plus a shadow copy per `<use>`. */
export const elementsOf = (svg: string) => (svg.match(/<[a-z]/g) ?? []).length + (svg.match(/<use /g) ?? []).length

const rows = boards.filter(b => !only || b.id === only).map(b => {
  let cards = 0, dots = 0, elements = 0, bytes = 0
  for (const p of b.items) {
    if (p.animated) continue
    const d = sampleCard(p, 0), vis = d.filter(visible).length
    if (vis > 2000) continue
    const pitch = pitchOf(p), svg = renderSVG(d, p.grid.cols * pitch, p.grid.rows * pitch)
    cards++; dots += vis; elements += elementsOf(svg); bytes += svg.length
  }
  return { id: b.id, cards, dots, elements, kb: Math.round(bytes / 1024) }
}).sort((a, b) => b.elements - a.elements)
console.log('board         svg cards   dots  elements    KB')
for (const r of rows) console.log(`${r.id.padEnd(13)} ${String(r.cards).padStart(9)} ${String(r.dots).padStart(6)} ${String(r.elements).padStart(9)} ${String(r.kb).padStart(5)}`)
