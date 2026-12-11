import type { DotInstance } from '../types'
import { fillOf, outlineOf, paintOf, r2, radiusOf, renderSVG, shapeKeyOf } from './svgRenderer'

/**
 * Dots → an SVG for files that leave the site: `<defs>` + one `<use x y>` per dot in a `<g>` per colour and opacity,
 * about 38 B per dot (the format before #582). Design tools such as Figma drop the markers `renderSVG` writes, so
 * downloads and copied cards use this. Same outlines and 2 dp centres as `renderSVG`.
 */
export const renderPortableSVG = (dots: DotInstance[], width: number, height: number): string => renderSVG(dots, width, height, portable)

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
