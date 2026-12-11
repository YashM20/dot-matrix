import type { DotInstance } from '../types'
import { circlePath, squarePath, squirclePath } from './shapePath'
import { shapeExt } from './ext'
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
/** Two decimals is sub-pixel at any pitch we render; trailing zeros dropped ("12.50" → "12.5"). */
const r2 = (n: number) => { const r = Math.round(n * 100) / 100; return String(r === 0 ? 0 : r) }
const round2 = (d: string) => d.replace(/-?\d+\.\d+/g, n => r2(+n))
/** Compact 2-dp number without leading zero ("0.5" → ".5", "-0.05" → "-.05"): zero-regex hot path for SVG paths. */
function c2(n: number): string {
  const i = Math.round(n * 100), a = i < 0 ? -i : i, w = (a / 100) | 0, f = a - w * 100, s = i < 0 ? '-' : ''
  return !i ? '0' : !f ? s + w : `${s}${w || ''}.${f % 10 ? (f < 10 ? '0' + f : f) : f / 10}`
}
/** Two packed path numbers: no leading zero and a minus sign separates itself ("1 -2" → "1-2"). */
const pair2 = (a: number, b: number) => { const sa = c2(a), sb = c2(b); return sb.charCodeAt(0) === 45 ? sa + sb : sa + ' ' + sb }
/** Ids are document-global and several SVGs share a page, so every render gets its own prefix. */
let renderSeq = 0

export interface SvgOptions {
  /**
   * One `<use>` per dot (the format before #582) instead of markers, for files that leave the site: design tools
   * such as Figma drop markers. Downloads and copied cards pass it; the site's own cards don't.
   */
  portable?: boolean
}

/** A dot's outline at the origin, radius rounded to 0.05px and coordinates to 2 dp: the same in both formats. */
function outlineOf(d: DotInstance, r: number): string {
  return round2(d.shape === 'square' ? squarePath(0, 0, r) : d.shape === 'squircle' ? squirclePath(0, 0, r, d.roundness) : circlePath(0, 0, r))
}

/**
 * Dots → one compact SVG string. Each dot outline (shape × radius) is written once at the origin and placed at the
 * dot's centre rounded to 2 dp.
 *
 * On the site, a `<marker>` per colour × opacity × outline holds the outline in that paint, and one `<path>` per
 * marker puts it on every vertex. The path is the dots' centres: `m x y`, then one relative step per dot (the
 * implicit lineto pairs after a first `m`), each step the difference of two centres already rounded to 2 dp, so the
 * vertices land exactly where `<use x y>` put the dots. A marker paints once per vertex, as a `<use>` did, so
 * translucent dots that overlap still stack, and paths come in the order of their colour and opacity's first dot,
 * as the `<g>` groups did (paths of one paint commute, so their order inside a colour doesn't show). About 7 B and
 * no element per dot: a theme change restyles three elements per paint and size, not a `<use>` and its shadow copy
 * per dot (#578, #582).
 *
 * `portable`: `<defs>` + `<use x y>` per dot in a `<g>` per colour and opacity, about 38 B per dot.
 */
export function renderSVG(dots: DotInstance[], width: number, height: number, o: SvgOptions = {}): string {
  // joined squares and rect cells (src/engine/squares): their own renderer (defs per mask / aspect, seam bleed, group opacity)
  if (shapeExt.svg && dots.some(d => d.join !== undefined || d.aspect)) return shapeExt.svg(dots, width, height)
  const prefix = `d${(renderSeq++).toString(36)}-`
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
  return o.portable ? portable(dots, prefix, head) : markers(dots, prefix, head)
}

const paintOf = (d: DotInstance) => `${d.color}|${Math.round(Math.min(1, d.opacity) * 1000) / 1000}`
const fillOf = (paint: string) => {
  const cut = paint.lastIndexOf('|'), opacity = paint.slice(cut + 1)
  return `fill="${escape(paint.slice(0, cut))}"${opacity === '1' ? '' : ` fill-opacity="${opacity}"`}`
}
const radiusOf = (d: DotInstance) => Math.round(d.r * 20) / 20
const shapeKeyOf = (d: DotInstance, r: number) => `${d.shape}|${d.shape === 'squircle' ? d.roundness ?? 0 : ''}|${r}`

/** One placement path: its outline, the first centre and the relative steps so far. */
interface Placed { outline: string; d: string; n: number; x: number; y: number }

function markers(dots: DotInstance[], prefix: string, head: string): string {
  // paint → (outline key → placement path), both in first-dot order
  const paints = new Map<string, Map<string, Placed>>()
  for (const d of dots) {
    if (!(d.r > 0) || !(d.opacity > 0)) continue
    const paint = paintOf(d), r = radiusOf(d), key = shapeKeyOf(d, r)
    const x = Math.round(d.x * 100) / 100, y = Math.round(d.y * 100) / 100
    let byShape = paints.get(paint)
    if (!byShape) paints.set(paint, (byShape = new Map()))
    const p = byShape.get(key)
    if (!p) { byShape.set(key, { outline: outlineOf(d, r), d: `m${pair2(x, y)}`, n: 1, x, y }); continue }
    const step = pair2(x - p.x, y - p.y)
    p.d += step.charCodeAt(0) === 45 ? step : ' ' + step
    p.n++; p.x = x; p.y = y
  }
  let defs = '', body = '', seq = 0
  for (const [paint, byShape] of paints) for (const p of byShape.values()) {
    const id = prefix + (seq++).toString(36), url = `url(#${id})`
    defs += `<marker id="${id}" markerUnits="userSpaceOnUse" overflow="visible"><path ${fillOf(paint)} d="${p.outline}"/></marker>`
    // one dot: a zero step gives the path a second vertex, and only the first carries the marker
    body += p.n === 1 ? `<path fill="none" marker-start="${url}" d="${p.d} 0 0"/>` : `<path fill="none" marker-start="${url}" marker-mid="${url}" marker-end="${url}" d="${p.d}"/>`
  }
  return `${head}${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`
}

function portable(dots: DotInstance[], prefix: string, head: string): string {
  const shapes = new Map<string, string>(), groups = new Map<string, string[]>()
  let defs = ''
  for (const d of dots) {
    if (!(d.r > 0) || !(d.opacity > 0)) continue
    const r = radiusOf(d), key = shapeKeyOf(d, r)
    let id = shapes.get(key)
    if (!id) {
      id = prefix + shapes.size.toString(36)
      shapes.set(key, id)
      defs += `<path id="${id}" d="${outlineOf(d, r)}"/>`
    }
    const paint = paintOf(d)
    let list = groups.get(paint)
    if (!list) groups.set(paint, (list = []))
    list.push(`<use href="#${id}" x="${r2(d.x)}" y="${r2(d.y)}"/>`)
  }
  let body = ''
  for (const [paint, list] of groups) body += `<g ${fillOf(paint)}>${list.join('')}</g>`
  return `${head}${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`
}
