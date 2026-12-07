/**
 * LIFT (#534): the floor indicator beside the building, the card's hero. A dot-matrix arrow that scrolls the way the
 * car travels, the floor number in the board's condensed face (it rolls to the next floor as the car passes), and a
 * strip of floor buttons 0 to 9: floors riders chose in white, your hall call in red, the rest dim.
 */
import { heroRows } from '../../engine/fields/heroFaces'
import type { Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor } from '../types'
import { FLOORS, type Lift } from './departures-lift-sim'
import { dotText } from './henry'

const T = layoutFor(TILE)
export const PANEL = { x0: 77, x1: 141, y0: 10, y1: 141 }
const DIGIT = 5, AK = 3
const condensed = (ch: string) => heroRows('condensed', ch)
const ARROW = ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...']
const cx = (PANEL.x0 + PANEL.x1) / 2
const WY0 = PANEL.y0 + 7, WY1 = WY0 + 21
const G = condensed('8'), NUM_X = Math.round(cx - ((G[0].length - 1) * DIGIT) / 2), NUM_Y = WY1 + 5
const STRIP_Y = NUM_Y + (G.length - 1) * DIGIT + 9, STEP = 11
/** Where floor f's button sits on the strip (top-left of its digit). */
export const stripAt = (f: number): [number, number] => [cx - 2 * STEP - 2 + (f % 5) * STEP, STRIP_Y + Math.floor(f / 5) * 11]
/** The strip's box, for taps. */
export const STRIP: [number, number, number, number] = [cx - 2 * STEP - 7, STRIP_Y - 3, 5 * STEP + 4, 22]
/** The strip button under (x, y), or -1. */
export function stripHit(x: number, y: number): number {
  for (let f = 0; f < FLOORS; f++) { const [sx, sy] = stripAt(f); if (Math.abs(x - (sx + 2)) <= 5 && Math.abs(y - (sy + 3)) <= 5) return f }
  return -1
}

/** The numeral's dots: `next` over `prev`, rolled `u` (0..1) of the way in the travel direction. */
function numeral(prev: number, next: number, u: number, dir: number): [number, number][] {
  const a = condensed(String(prev)), b = condensed(String(next)), rows = b.length, gap = 3, shift = Math.round(u * (rows + gap))
  const sites: [number, number][] = []
  const put = (g: string[], off: number) => g.forEach((row, r) => {
    const rr = r + off
    if (rr < 0 || rr >= rows) return
    for (let c = 0; c < row.length; c++) if (row[c] === '#') sites.push([NUM_X + c * DIGIT, NUM_Y + rr * DIGIT])
  })
  if (dir === 0 || u >= 1 || prev === next) put(b, 0)
  else if (dir > 0) { put(a, -shift); put(b, rows + gap - shift) }
  else { put(a, shift); put(b, shift - rows - gap) }
  return sites
}

export interface PanelView {
  /** Rolls and scrolls (off under reduced motion). */
  motion: boolean
  /** The visitor is picking a floor for the car: the strip lights up. */
  picking: boolean
  /** Blink phase for the pick. */
  blink: boolean
}

export function panelLayers(s: Lift, v: PanelView): Layer[] {
  const out: Layer[] = [layer(T.rrect(PANEL.x0, PANEL.y0, PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0, 6, { spacing: 3, size: 1.4 }), 'mid')]
  // the arrow: scrolls in the travel direction while the car moves; held still otherwise; both dim when the car is free
  const sites: [number, number][] = [], aw = (ARROW[0].length - 1) * AK, ax = cx - aw / 2
  const moving = s.v > 0 || s.phase === 1
  if (s.dir !== 0) {
    const period = (ARROW.length + 3) * AK, off = v.motion && moving ? Math.floor(s.arrow) % period : 0
    for (let k = -1; k <= 2; k++) ARROW.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit !== '#') return
      const rr = s.dir > 0 ? r : ARROW.length - 1 - r
      const y = WY0 + k * period + rr * AK + (s.dir > 0 ? -off : off)
      if (y >= WY0 - .01 && y <= WY1 + .01) sites.push([ax + c * AK, y])
    }))
    out.push(layer(T.dots(sites, 2.5, s.dir > 0 ? 'going up' : 'going down', 0), 'value'))
  } else {
    const k = 2, w = (ARROW[0].length - 1) * k
    for (const [dx, up] of [[-w - 3, true], [3, false]] as const) ARROW.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '#') sites.push([cx + dx + c * k, WY0 + 4 + (up ? r : ARROW.length - 1 - r) * k])
    }))
    out.push(layer(T.dots(sites, 1.7, undefined, 0), 'mid'))
  }
  // the floor number
  const u = v.motion ? Math.min(1, s.roll / .28) : 1
  out.push(layer(T.dots(numeral(s.prev, s.shown, u, s.dir), DIGIT * .85, `floor ${s.shown}`, 0), 'value'))
  // the strip: chosen floors white, your call red, the rest dim (lit while the visitor picks)
  // one layer per tone (the sampler pays per layer)
  const byTone = new Map<Tone, { sites: [number, number][]; words: string[] }>()
  for (let f = 0; f < FLOORS; f++) {
    const [x, y] = stripAt(f), chosen = s.riders.includes(f) || s.calls.includes(f)
    const tone: Tone = s.you === f ? 'active' : chosen ? 'value' : v.picking ? (v.blink ? 'idle' : 'mid') : 'faint'
    const g = byTone.get(tone) ?? { sites: [], words: [] }
    g.sites.push(...(dotText(String(f), x, y, { px: 1, size: 1, gap: 1 }).sites ?? [])); g.words.push(String(f))
    byTone.set(tone, g)
  }
  for (const [tone, g] of byTone) out.push(layer(T.dots(g.sites, 1, tone === 'faint' ? undefined : g.words.join(' '), 0), tone))
  return out
}
