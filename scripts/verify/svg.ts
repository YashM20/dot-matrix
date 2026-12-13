/**
 * The SVG renderer's two formats (src/engine/renderer/svgRenderer.ts and svgPortable.ts, #582), decoded back:
 * - size: markers about 7 B per dot and one element per paint and outline; portable `<use>` under 60 B per dot;
 * - round trip: every placement path's vertices (`m x y` then relative steps) are the dots' centres rounded to 2 dp,
 *   in dot order, on the marker of their paint and outline, and they match the portable `<use x y>` positions, for
 *   circles, squares and both squircle branches (cubics up to n = 8, rounded squares above);
 * - paint order: paths come in the order of their paint's first dot, as the `<g>` groups did;
 * - each outline is one closed subpath of its own, so no two outlines share a path and winding can't cut a hole.
 *
 *   pnpm exec tsx scripts/verify.ts core   (runs with the core group)
 */
import type { Assert } from '../lib/check'
import { renderSVG } from '../../src/engine/renderer/svgRenderer'
import { renderPortableSVG } from '../../src/engine/renderer/svgPortable'
import { circlePath, squarePath, squircleExponent, squirclePath } from '../../src/engine/renderer/shapePath'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { DotInstance } from '../../src/engine/types'

const round = (n: number) => Math.round(n * 100) / 100
const roundPath = (d: string) => d.replace(/-?\d+\.\d+/g, n => String(round(+n) || 0))
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

/** Vertices of a placement path: the first pair absolute, every later pair relative to the one before. */
function vertices(d: string): [number, number][] {
  const n = (d.replace(/^m/, '').match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number), out: [number, number][] = []
  for (let i = 0; i + 1 < n.length; i += 2) out.push(out.length ? [out[out.length - 1][0] + n[i], out[out.length - 1][1] + n[i + 1]] : [n[i], n[i + 1]])
  return out
}

interface Placed { id: string; fill: string; opacity: string; outline: string; at: [number, number][]; markers: string[] }
function decodeMarkers(svg: string): Placed[] {
  const markers = new Map([...svg.matchAll(/<marker id="([^"]+)"[^>]*><path ([^>]*)\/><\/marker>/g)].map(m => [m[1], { fill: attr(` ${m[2]}`, 'fill')!, opacity: attr(` ${m[2]}`, 'fill-opacity') ?? '1', outline: attr(` ${m[2]}`, 'd')! }]))
  return [...svg.matchAll(/<path fill="none"([^>]*)\/>/g)].map(m => {
    const id = attr(m[1], 'marker-start')!.slice(5, -1), mk = markers.get(id)!
    const at = vertices(attr(m[1], 'd')!), single = attr(m[1], 'marker-end') === undefined
    return { id, ...mk, at: single ? at.slice(0, 1) : at, markers: ['marker-start', 'marker-mid', 'marker-end'].filter(a => attr(m[1], a)) }
  })
}

export function svgChecks(assert: Assert) {
  // size and element count, on a plain card-like grid (one paint, one size)
  const grid = sampleLayers([{ field: () => .75 }], { cols: 20, rows: 20, pitch: 2.25 }, { shape: 'squircle', sizeMin: .2, sizeMax: .95, cornerRoundness: .1, quantizeSteps: 5 }, dot480)
  const m = renderSVG(grid, 45, 45), p = renderPortableSVG(grid, 45, 45)
  assert('SVG: one marker and one placement path for 400 dots of one paint and size, no <use>', !m.includes('<use') && (m.match(/<marker /g) ?? []).length === 1 && (m.match(/<path /g) ?? []).length === 2 && decodeMarkers(m)[0]?.at.length === 400)
  assert('SVG: markers cost under 9 B per dot, 2 dp', !/\d\.\d{3,}/.test(m) && m.length / 400 < 9, `${(m.length / 400).toFixed(1)} B/dot`)
  assert('SVG portable: one <use> per dot from one <defs> outline, under 60 B per dot, 2 dp', (p.match(/<use /g) ?? []).length === 400 && (p.match(/<path /g) ?? []).length === 1 && !/\d\.\d{3,}/.test(p) && p.length / 400 < 60, `${(p.length / 400).toFixed(1)} B/dot`)

  // round trip: off-grid centres, three radii, two colours, two opacities, a paint with a single dot, every outline kind
  const kinds = [['circle', 0], ['square', 0], ['squircle', .1], ['squircle', .8]] as const
  assert('SVG round trip covers both squircle branches', squircleExponent(.1) <= 8 && squircleExponent(.8) > 8)
  for (const [shape, roundness] of kinds) {
    const dots: DotInstance[] = []
    for (let i = 0; i < 90; i++) dots.push({ x: 3.14159 * i % 97 + .004, y: 2.71828 * i % 61 - .006 * i, r: [.73, 1.31, 2.05][i % 3], opacity: i % 4 === 0 ? .5 : 1, color: i % 5 ? '#FF3B30' : '#8A8F98', shape, roundness })
    dots.push({ x: 50.555, y: 20.125, r: 1, opacity: .25, color: '#2E3033', shape, roundness })
    const svg = renderSVG(dots, 100, 64), placed = decodeMarkers(svg)
    const paintOf = (d: DotInstance) => `${d.color}|${d.opacity}`, rOf = (d: DotInstance) => Math.round(d.r * 20) / 20
    const outline = (d: DotInstance) => { const r = rOf(d); return roundPath(shape === 'square' ? squarePath(0, 0, r) : shape === 'squircle' ? squirclePath(0, 0, r, roundness) : circlePath(0, 0, r)) }
    // expected: per paint and outline, the rounded centres in dot order
    const want = new Map<string, [number, number][]>()
    for (const d of dots) { const k = `${paintOf(d)}|${outline(d)}`; want.set(k, [...want.get(k) ?? [], [round(d.x), round(d.y)]]) }
    const got = new Map(placed.map(q => [`${q.fill}|${q.opacity}|${q.outline}`, q.at]))
    const exact = [...want].every(([k, w]) => { const g = got.get(k); return !!g && g.length === w.length && g.every(([x, y], i) => Math.abs(x - w[i][0]) < 1e-9 && Math.abs(y - w[i][1]) < 1e-9 && round(x) === w[i][0] && round(y) === w[i][1]) })
    assert(`SVG round trip (${shape}${shape === 'squircle' ? ` ${roundness}` : ''}): every vertex is its dot's centre rounded to 2 dp, in dot order, on its paint's and outline's marker`, exact && got.size === want.size, `${placed.length} paths, ${want.size} expected`)
    // the same positions as the portable <use x y>, per paint and outline
    const port = renderPortableSVG(dots, 100, 64), defs = new Map([...port.matchAll(/<path id="([^"]+)" d="([^"]+)"\/>/g)].map(x => [x[1], x[2]]))
    const uses = new Map<string, string[]>()
    for (const g of port.matchAll(/<g fill="([^"]+)"(?: fill-opacity="([^"]+)")?>(.*?)<\/g>/g)) for (const u of g[3].matchAll(/<use href="#([^"]+)" x="([^"]+)" y="([^"]+)"\/>/g)) { const k = `${g[1]}|${g[2] ?? '1'}|${defs.get(u[1])}`; uses.set(k, [...uses.get(k) ?? [], `${u[2]},${u[3]}`]) }
    const same = [...uses].every(([k, list]) => JSON.stringify(list) === JSON.stringify((got.get(k) ?? []).map(([x, y]) => `${round(x)},${round(y)}`)))
    assert(`SVG round trip (${shape}${shape === 'squircle' ? ` ${roundness}` : ''}): the markers' vertices are the portable <use x y> positions`, same && uses.size === got.size)
    // paint order and marker attributes: paths in the order of their paint's first dot; a lone dot marks its first vertex only
    const order = [...new Set(dots.map(paintOf))], seen = [...new Set(placed.map(q => `${q.fill}|${q.opacity}`))]
    assert(`SVG paint order (${shape}): paths follow each paint's first dot, a one-dot path marks one vertex`, JSON.stringify(order) === JSON.stringify(seen)
      && placed.every(q => q.at.length === 1 ? q.markers.join() === 'marker-start' : q.markers.length === 3))
    // winding can't matter: every outline is one subpath of its own (one absolute M, no relative m)
    const outlines = [...placed.map(q => q.outline), ...defs.values()]
    assert(`SVG outlines (${shape}): one subpath each, in a marker or a <defs> path of its own`, outlines.length > 0 && outlines.every(o => (o.match(/M/g) ?? []).length === 1 && !/m/.test(o)))
  }
}
